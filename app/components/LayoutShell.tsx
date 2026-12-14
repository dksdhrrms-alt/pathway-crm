'use client';

import { usePathname } from 'next/navigation';
import Sidebar from './Sidebar';
import QuickLogFAB from './QuickLogFAB';
import GlobalSearch from './GlobalSearch';
import CRMErrorToast from './CRMErrorToast';
import AICopilotPanel from './AICopilotPanel';
import HolidayDecor from './HolidayDecor';
import HolidayFavicon from './HolidayFavicon';

export default function LayoutShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const noSidebarPages = ['/login', '/signup'];
  if (noSidebarPages.includes(pathname)) {
    return <>{children}</>;
  }

  return (
    <>
      <Sidebar />
      <div className="md:ml-60 min-h-screen flex flex-col">
        {children}
      </div>
      <QuickLogFAB />
      <GlobalSearch />
      <AICopilotPanel />
      <CRMErrorToast />
      {/* HolidayDecor / HolidayFavicon are self-gated — render
          nothing outside the Dec 1 → Jan 7 window, nothing on
          opted-out devices, and nothing when prefers-reduced-motion
          is set (decor only). Safe to leave mounted year-round. */}
      <HolidayDecor />
      <HolidayFavicon />
    </>
  );
}
