import { App as CapApp } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import type { PageId } from '../types/navigation';
import { isAndroidNative, isNativeApp } from './runtime';

/**
 * Syncs Android status bar appearance cleanly with Light/Dark/System theme.
 * Safe no-op on Desktop Web and Node tests.
 */
export async function syncNativeStatusBar(isDark: boolean): Promise<void> {
  if (!isNativeApp()) {
    return;
  }
  try {
    await StatusBar.setOverlaysWebView({ overlay: false });
    await StatusBar.setBackgroundColor({
      color: isDark ? '#0f1424' : '#4f6bff',
    });
    await StatusBar.setStyle({
      style: isDark ? Style.Dark : Style.Dark,
    });
  } catch {
    // Non-fatal on older WebViews or unsupported emulators.
  }
}

export async function hideNativeSplashScreen(): Promise<void> {
  if (!isNativeApp()) {
    return;
  }
  try {
    await SplashScreen.hide({ fadeOutDuration: 200 });
  } catch {
    // Ignore if splash screen was already hidden.
  }
}

export interface BackButtonDecisionInput {
  hasOpenDialog: boolean;
  activePage: PageId;
}

export type BackButtonAction =
  | 'close_dialog'
  | 'navigate_dashboard'
  | 'minimize_app';

/**
 * Pure decision rule for Android hardware Back button:
 * 1. If a dialog/modal is open, dismiss it via Escape/close button instead of leaving the app.
 * 2. If on Attendance, Calendar, or Settings, return to Dashboard.
 * 3. If already on Dashboard with no modal open, minimize the app rather than losing active state.
 */
export function resolveAndroidBackAction(
  input: BackButtonDecisionInput,
): BackButtonAction {
  if (input.hasOpenDialog) {
    return 'close_dialog';
  }
  if (input.activePage !== 'dashboard') {
    return 'navigate_dashboard';
  }
  return 'minimize_app';
}

export function registerAndroidBackButtonHandler(opts: {
  getActivePage: () => PageId;
  onNavigateDashboard: () => void;
}): () => void {
  if (!isAndroidNative()) {
    return () => undefined;
  }

  let disposed = false;
  let removeFn: (() => Promise<void>) | null = null;

  void CapApp.addListener('backButton', () => {
    const openDialog =
      typeof document !== 'undefined'
        ? document.querySelector('[role="dialog"]')
        : null;
    const action = resolveAndroidBackAction({
      hasOpenDialog: Boolean(openDialog),
      activePage: opts.getActivePage(),
    });

    if (action === 'close_dialog') {
      // Dispatch Escape so existing modals close through their own accessible handlers.
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return;
    }
    if (action === 'navigate_dashboard') {
      opts.onNavigateDashboard();
      return;
    }
    void CapApp.minimizeApp();
  }).then((listener) => {
    if (disposed) {
      void listener.remove();
      return;
    }
    removeFn = () => listener.remove();
  }).catch(() => {
    // Non-fatal if listener registration fails in an unsupported runtime.
  });

  return () => {
    disposed = true;
    if (removeFn) {
      void removeFn();
    }
  };
}
