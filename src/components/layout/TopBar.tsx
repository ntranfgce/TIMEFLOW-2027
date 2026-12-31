import { Clock, User } from 'lucide-react';
import { useI18n, type Language } from '../../i18n';
import type { PageId } from '../../types/navigation';

interface TopBarProps {
  activePage: PageId;
  displayName: string;
  onNavigate: (page: PageId) => void;
}

const LANG_OPTIONS: readonly Language[] = ['vi', 'en'];

export function TopBar({ activePage, displayName, onNavigate }: TopBarProps) {
  const { language, setLanguage, t } = useI18n();
  const initial = displayName.trim().charAt(0).toUpperCase();

  return (
    <header className="sticky top-0 z-30 tf-safe-top tf-safe-x bg-white/85 dark:bg-[#0f1424]/85 backdrop-blur-md border-b border-slate-200/60 dark:border-white/10">
      <div className="h-14 lg:h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          aria-label={t.meta.appName}
          className="lg:hidden w-9 h-9 rounded-xl tf-gradient-bg flex items-center justify-center shrink-0 shadow-[0_6px_16px_-6px_rgba(79,107,255,0.55)]"
        >
          <Clock className="w-4 h-4 text-white" strokeWidth={2.2} />
        </button>
        <div className="flex items-center gap-2 min-w-0 text-sm">
          <span className="hidden sm:inline font-display font-bold text-[#131830] dark:text-white whitespace-nowrap shrink-0 lg:hidden">
            {t.meta.appName}
          </span>
          <span
            aria-hidden="true"
            className="hidden sm:inline lg:hidden text-slate-300 dark:text-slate-600"
          >
            /
          </span>
          <span className="font-display font-semibold text-base sm:text-lg text-[#131830] dark:text-white whitespace-nowrap truncate">
            {t.nav[activePage]}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
        <div
          role="group"
          aria-label={t.topbar.languageSwitchLabel}
          className="flex items-center p-1 rounded-xl bg-[#ECEFFA] dark:bg-white/10"
        >
          {LANG_OPTIONS.map((lang) => {
            const active = language === lang;
            return (
              <button
                key={lang}
                type="button"
                onClick={() => setLanguage(lang)}
                aria-pressed={active}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 min-h-[30px] ${
                  active
                    ? 'bg-white dark:bg-[#1e2540] text-[#4F6BFF] dark:text-white shadow-sm'
                    : 'text-[#5D6687] dark:text-slate-300 hover:text-[#131830] dark:hover:text-white'
                }`}
              >
                {lang.toUpperCase()}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onNavigate('settings')}
          aria-label={t.topbar.profileAria}
          title={displayName || t.topbar.profileAria}
          className="w-9 h-9 rounded-full tf-gradient-bg text-white flex items-center justify-center text-xs font-bold shrink-0 shadow-[0_6px_16px_-6px_rgba(139,92,246,0.55)] hover:opacity-95 transition-opacity"
        >
          {initial ? initial : <User className="w-4 h-4" strokeWidth={2.2} />}
        </button>
      </div>
      </div>
    </header>
  );
}
