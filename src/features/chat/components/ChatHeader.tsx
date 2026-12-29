'use client';

import Link from 'next/link';
import { Bell, ChevronLeft, Plus, Settings } from 'lucide-react';
import { useChatTokens } from '@/features/chat/styles/useChatTokens';
import { useT } from '@/shared/hooks/useT';
import { canGoBack } from '@/shared/utils/canGoBack';
import { useAppSelector } from '@/store/store';
import { usePathname, useRouter } from 'next/navigation';
import { Brand } from '@/shared/components/Brand';

const MOBILE_PAGE_TITLES: Array<[string, string]> = [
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

/**
 * Where the plus records an expense (an income on its own list). Savings and
 * recurring payments have a labelled button for what they hold, and a second
 * plus next to it would leave people guessing which one adds what.
 */
const ADD_ROUTES = ['/home', '/expenses', '/income', '/analytics'];

interface ChatHeaderProps {
  onBell?: () => void;
}

export function ChatHeader({ onBell }: ChatHeaderProps) {
  const C = useChatTokens();
  const t = useT();
  const pathname = usePathname();
  const router = useRouter();
  const income = pathname === '/income';
  const unread = useAppSelector((s) => s.notifications.items.filter((n) => !n.read).length);
  const pageTitleKey = MOBILE_PAGE_TITLES.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`))?.[1] ?? 'nav.overview';

  return (
    <div
      className="sticky top-0 z-10 flex items-center gap-1 border-b px-3 pb-2 pt-2"
      style={{ background: C.bg, borderColor: C.hairline }}
    >
      {/* Opened from several screens, and the tab bar leads to none of these two */}
      {(pathname === '/budget' || pathname === '/categories') && (
        <button
          type="button"
          onClick={() => (canGoBack() ? router.back() : router.replace(pathname === '/budget' ? '/home' : '/account'))}
          className="fb-touch-target -ml-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
          style={{ color: C.fg }}
          aria-label={t('nav.back')}
        >
          <ChevronLeft size={22} strokeWidth={2} />
        </button>
      )}
      {pathname === '/account/history' && (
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
        {pathname === '/home' ? <Brand className="text-[16px] min-[360px]:text-[19px]" /> : (
          <p className="m-0 text-[17px] font-extrabold leading-tight" style={{ letterSpacing: -0.25, color: C.fg }}>
            {t(pageTitleKey)}
          </p>
        )}
      </div>

      {/* First of the three, so the other two keep their place where there is no plus */}
      {ADD_ROUTES.includes(pathname) && (
        <Link
          href={income ? '/income/new' : '/expenses/new'}
          className="flex h-11 w-11 shrink-0 items-center justify-center active:opacity-70"
          aria-label={t(income ? 'income.add' : 'topbar.addTransaction')}
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Plus size={20} strokeWidth={2.6} aria-hidden />
          </span>
        </Link>
      )}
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
