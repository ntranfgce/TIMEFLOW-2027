import {
  CalendarDays,
  Clock,
  LayoutDashboard,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import { useI18n } from '../../i18n';
import type { PageId } from '../../types/navigation';

interface NavItem {
  id: PageId;
  icon: LucideIcon;
}

const NAV_ITEMS: readonly NavItem[] = [
  { id: 'dashboard', icon: LayoutDashboard },
  { id: 'attendance', icon: Clock },
  { id: 'calendar', icon: CalendarDays },
  { id: 'settings', icon: Settings },
];

interface SidebarProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
}

export function Sidebar({ activePage, onNavigate }: SidebarProps) {
  const { t } = useI18n();

  return (
    <aside
      aria-label="Primary navigation"
      className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 sticky top-0 h-screen bg-white/85 dark:bg-[#101526]/90 backdrop-blur-md border-r border-slate-200/70 dark:border-white/10 px-5 py-6"
    >
      <button
        type="button"
        onClick={() => onNavigate('dashboard')}
        className="flex items-center gap-3 text-left rounded-xl p-1 -m-1 mb-9 focus-visible:outline-offset-4"
      >
        <div className="w-10 h-10 rounded-xl tf-gradient-bg flex items-center justify-center shadow-[0_8px_20px_-8px_rgba(79,107,255,0.55)] shrink-0">
          <Clock className="w-5 h-5 text-white" strokeWidth={2.2} />
        </div>
        <div className="min-w-0">
          <div className="font-display text-base font-bold tracking-tight text-[#131830] dark:text-white whitespace-nowrap truncate">
            {t.meta.appName}
          </div>
          <div className="text-xs text-[#5D6687] dark:text-slate-400 whitespace-nowrap truncate">
            {t.meta.appTagline}
          </div>
        </div>
      </button>

      <nav className="flex flex-col gap-1.5 flex-1">
        {NAV_ITEMS.map(({ id, icon: Icon }) => {
          const isActive = activePage === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onNavigate(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`group flex items-center gap-3 w-full px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 whitespace-nowrap shrink-0 min-h-[44px] ${
                isActive
                  ? 'tf-gradient-bg text-white shadow-[0_10px_22px_-10px_rgba(79,107,255,0.65)]'
                  : 'text-[#5D6687] dark:text-slate-300 hover:bg-[#F1F3FB] dark:hover:bg-white/5 hover:text-[#131830] dark:hover:text-white'
              }`}
            >
              <Icon
                className={`w-[18px] h-[18px] shrink-0 ${
                  isActive
                    ? 'text-white'
                    : 'text-[#737CA0] dark:text-slate-400 group-hover:text-[#4F6BFF] dark:group-hover:text-[#8195FF]'
                }`}
                strokeWidth={isActive ? 2.2 : 1.9}
              />
              <span className="truncate">{t.nav[id]}</span>
            </button>
          );
        })}
      </nav>

      <div className="pt-5 mt-5 border-t border-slate-200/70 dark:border-white/10">
        <div className="text-xs text-[#7B8498] dark:text-slate-400 leading-relaxed">
          <div className="font-semibold text-[#172033] dark:text-slate-200">
            {t.meta.milestoneBadge}
          </div>
          <div className="mt-0.5 font-mono text-[11px]">Asia/Ho_Chi_Minh</div>
        </div>
      </div>
    </aside>
  );
}
