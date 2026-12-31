import { Capacitor } from '@capacitor/core';

export type AppPlatform = 'android' | 'ios' | 'web';

export function getAppPlatform(): AppPlatform {
  try {
    const plat = Capacitor.getPlatform();
    if (plat === 'android') return 'android';
    if (plat === 'ios') return 'ios';
    return 'web';
  } catch {
    return 'web';
  }
}

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isAndroidNative(): boolean {
  return isNativeApp() && getAppPlatform() === 'android';
}
