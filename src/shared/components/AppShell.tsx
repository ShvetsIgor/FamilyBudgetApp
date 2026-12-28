'use client';
import { useIsDesktop } from '@/shared/hooks/useIsDesktop';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { MobileBottomNav } from './MobileBottomNav';
import { inRoutes, SectionTabs, TRANSACTION_ROUTES } from './SectionTabs';
import { useAppDispatch } from '@/store/store';
import { setEntrySearch } from '@/features/ui/store/uiSlice';
import { UpdateBanner } from './UpdateBanner';
import { AddFab, hasAddFab } from './AddFab';
import { cn } from '@/shared/utils/cn';
import { ReminderBar } from '@/features/reminders/ReminderBar';
import { ConnectionNotice } from '@/features/outbox/ConnectionNotice';
import { LimitNotice } from '@/features/budget/components/LimitNotice';
import { useLimitAlerts } from '@/features/budget/hooks/useLimitAlerts';
import { useOutbox } from '@/features/outbox/useOutbox';
import { useMonthRefresh } from '@/shared/hooks/useMonthRefresh';
import { useIncomeRenames } from '@/features/income/hooks/useIncomeRenames';
import { useMonthSummary } from '@/features/chat/hooks/useMonthSummary';
import { useChatMessages } from '@/features/chat/hooks/useChatMessages';
import { AddDrawer } from '@/features/quickadd/components/AddDrawer';
import { ChatHeader } from '@/features/chat/components/ChatHeader';
import { NotificationsPanel } from '@/features/notifications/components/NotificationsPanel';
import { DesktopChatLayout } from '@/features/chat/desktop/DesktopChatLayout';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isChat = pathname === '/home';
  const [bellOpen, setBellOpen] = useState(false);
  // Here, not on Home: the tab bar shows that a question waits on any screen,
  // and one subscription replaces re-reading the messages on every visit
  useChatMessages();
  useMonthRefresh();
  useOutbox();
  useLimitAlerts();
  useMonthSummary();
  useIncomeRenames();
  const dispatch = useAppDispatch();
  // A search outlives a look at what it found, nothing else: returning to the
  // list later, or having added an entry, must show the month
  const keepsSearch = inRoutes(pathname, TRANSACTION_ROUTES) && !pathname.endsWith('/new');
  useEffect(() => { if (!keepsSearch) dispatch(setEntrySearch('')); }, [keepsSearch, dispatch]);

  // One tree, not two hidden by CSS. `display: none` stops painting, not React:
  // the hidden copy of every page still mounted and ran its effects, so each
  // Firestore read and subscription, each background migration and the chat's
  // save recovery all happened twice on every device.
  const isDesktop = useIsDesktop();
  const bell = bellOpen && <NotificationsPanel onClose={() => setBellOpen(false)} />;

  if (!isDesktop) {
    return (
      <>
        {/* Mobile/tablet — contextual header + persistent primary navigation. */}
        <div className="flex flex-col overflow-hidden" style={{ height: '100dvh' }}>
          <UpdateBanner />
          <ChatHeader onBell={() => setBellOpen((v) => !v)} />
          <ConnectionNotice />
          <ReminderBar />
          {/* Home says it next to the line it was typed in */}
          {!isChat && <LimitNotice className="border-b border-border" />}
          <SectionTabs />
          <main className={isChat
            ? 'flex-1 flex flex-col overflow-hidden'
            : cn('flex-1 overflow-y-auto md:px-6 md:*:mx-auto md:*:w-full md:*:max-w-[760px]', hasAddFab(pathname) && 'pb-20')}>
            {/* No transition on tab switches — on iOS a tab bar swaps screens
                instantly; motion belongs to modal presentation (see the
                .fb-sheet-enter overlays), not to lateral navigation. An animated
                wrapper here also became a stacking/containing block and pushed
                the full-screen entry sheets under the header. */}
            {children}
          </main>
          <AddFab />
          <MobileBottomNav />
        </div>
        {bell}
      </>
    );
  }

  return (
    <>
      {/* Desktop (≥lg) */}
      <div className="flex h-screen overflow-hidden">
        <Sidebar />
        <div className="relative flex flex-1 overflow-hidden">
          {isChat ? (
            <DesktopChatLayout>{children}</DesktopChatLayout>
          ) : (
            <div className="flex flex-1 flex-col overflow-hidden">
              <UpdateBanner />
              <TopBar onBell={() => setBellOpen((v) => !v)} />
              <ConnectionNotice />
              <LimitNotice className="border-b border-border" />
              <main className="flex-1 overflow-y-auto">
                <div className="mx-auto max-w-[1280px] p-6">{children}</div>
              </main>
            </div>
          )}
        </div>
        <AddDrawer />
      </div>
      {bell}
    </>
  );
}
