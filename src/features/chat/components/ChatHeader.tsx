'use client';

import Link from 'next/link';
import { Bell, ChevronLeft, Settings } from 'lucide-react';
import { useChatTokens } from '@/features/chat/styles/useChatTokens';
import { useT } from '@/shared/hooks/useT';
import { useAppSelector } from '@/store/store';
import { usePathname } from 'next/navigation';

const MOBILE_PAGE_TITLES: Array<[string, string]> = [
  ['/home', 'nav.home'],
  ['/account/history', 'home.history'],
  ['/expenses', 'nav.expenses'],
  ['/income', 'nav.income'],
  ['/budget', 'nav.budget'],
  ['/analytics', 'nav.reports'],
  ['/savings', 'nav.savings'],
  ['/recurring', 'nav.recurring'],
  ['/categories', 'nav.categories'],
  ['/account', 'nav.settings'],
];

interface ChatHeaderProps {
  onBell?: () => void;
}

export function ChatHeader({ onBell }: ChatHeaderProps) {
  const C = useChatTokens();
  const t = useT();
  const pathname = usePathname();
  const unread = useAppSelector((s) => s.notifications.items.filter((n) => !n.read).length);
  const pageTitleKey = MOBILE_PAGE_TITLES.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`))?.[1] ?? 'nav.overview';

  return (
    <div
      className="sticky top-0 z-10 flex items-center gap-2.5 border-b px-3 pb-2.5 pt-2.5"
      style={{ background: C.bg, borderColor: C.hairline }}
    >
      {/* These live inside Settings on a phone; the tab bar has no way back there */}
      {(pathname === '/categories' || pathname === '/account/history') && (
        <Link
          href="/account"
          className="fb-touch-target -ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
          style={{ color: C.fg }}
          aria-label={t('nav.backToSettings')}
        >
          <ChevronLeft size={22} strokeWidth={2} />
        </Link>
      )}

      <div className="flex-1 min-w-0">
        {/* One line, no engineering status text — iOS nav bars carry a title,
            not a running commentary on where the parser executes */}
        <p className="m-0 text-[17px] font-extrabold leading-tight" style={{ letterSpacing: -0.25, color: C.fg }}>
          {t(pageTitleKey)}
        </p>
      </div>

      <button
        onClick={onBell}
        className="fb-touch-target relative flex h-11 w-11 items-center justify-center rounded-xl transition-colors"
        style={{ color: C.fg }}
        aria-label={t('notifications.title')}
      >
        <Bell size={18} strokeWidth={2} />
        {unread > 0 && (
          <span
            className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-black text-white"
            style={{ background: C.rose, lineHeight: 1 }}
          >
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      <Link
        href="/account"
        className="fb-touch-target flex h-11 w-11 items-center justify-center rounded-xl transition-colors"
        style={{ color: pathname === '/account' ? C.primary : C.fg }}
        aria-label={t('nav.settings')}
        aria-current={pathname === '/account' ? 'page' : undefined}
      >
        <Settings size={18} strokeWidth={2} />
      </Link>
    </div>
  );
}
