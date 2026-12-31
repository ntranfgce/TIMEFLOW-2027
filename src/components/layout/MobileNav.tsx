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

interface MobileNavProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
}

export function MobileNav({ activePage, onNavigate }: MobileNavProps) {
  const { t } = useI18n();

  return (
    <nav
      aria-label="Mobile navigation"
      className="lg:hidden fixed bottom-0 inset-x-0 z-30 tf-safe-bottom tf-safe-x bg-white/95 dark:bg-[#101526]/95 backdrop-blur-md border-t border-slate-200/80 dark:border-white/10"
    >
      <div className="h-[58px] grid grid-cols-4 px-2">
      {NAV_ITEMS.map(({ id, icon: Icon }) => {
        const isActive = activePage === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onNavigate(id)}
            aria-current={isActive ? 'page' : undefined}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] rounded-xl transition-colors whitespace-nowrap ${
              isActive
                ? 'text-[#4F6BFF] dark:text-[#8195FF]'
                : 'text-[#5D6687] dark:text-slate-400'
            }`}
          >
            <Icon className="w-5 h-5" strokeWidth={isActive ? 2.3 : 1.8} />
            <span className="text-[11px] font-medium truncate max-w-full px-1">
              {t.nav[id]}
            </span>
          </button>
        );
      })}
      </div>
    </nav>
  );
}
