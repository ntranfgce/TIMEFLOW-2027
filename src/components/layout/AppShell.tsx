import type { ReactNode } from 'react';
import type { PageId } from '../../types/navigation';
import { MobileNav } from './MobileNav';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';

interface AppShellProps {
  activePage: PageId;
  displayName: string;
  onNavigate: (page: PageId) => void;
  children: ReactNode;
}

export function AppShell({
  activePage,
  displayName,
  onNavigate,
  children,
}: AppShellProps) {
  return (
    <div className="min-h-screen flex text-[#131830] dark:text-slate-100">
      <Sidebar activePage={activePage} onNavigate={onNavigate} />
      <div className="flex-1 flex flex-col min-w-0">
        <TopBar
          activePage={activePage}
          displayName={displayName}
          onNavigate={onNavigate}
        />
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 tf-main-bottom-pad tf-safe-x">
          {children}
        </main>
      </div>
      <MobileNav activePage={activePage} onNavigate={onNavigate} />
    </div>
  );
}
