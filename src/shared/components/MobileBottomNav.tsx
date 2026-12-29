'use client';

import { House, ReceiptText, PiggyBank, Repeat2, BarChart2 } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useT } from '@/shared/hooks/useT';
import { useOpenQuestionCount } from '@/features/home/hooks/useOpenQuestionCount';
import { useAppSelector } from '@/store/store';
import { recurringStatus } from '@/features/recurring/utils/status';
import { cn } from '@/shared/utils/cn';
import { TRANSACTION_ROUTES, inRoutes } from './SectionTabs';

/**
 * iOS-style tab bar: five equal, flat places, each one screen. Neither adding
 * nor the budget is a place: the plus is in the header (`ChatHeader`), and the
 * budget, set once, opens from the totals it belongs to and from Settings.
 * Translucent surface + hairline top border, 44pt targets, safe-area inset.
 */
export function MobileBottomNav() {
  const pathname = usePathname();
  const t = useT();

  const isAdding = pathname === '/expenses/new' || pathname === '/income/new';
  const isTransactions = inRoutes(pathname, TRANSACTION_ROUTES) && !isAdding;
  const waiting = useOpenQuestionCount() > 0 && pathname !== '/home';
  const recurring = useAppSelector((s) => s.recurring.list);
  const toPay = recurring.filter((item) => item.isActive && ['overdue', 'due'].includes(recurringStatus(item).tone)).length;

  const items = [
    { key: 'home', icon: House, label: t('nav.home'), href: '/home', active: pathname === '/home' },
    { key: 'expenses', icon: ReceiptText, label: t('nav.transactions'), href: '/expenses', active: isTransactions },
    { key: 'savings', icon: PiggyBank, label: t('nav.savings'), href: '/savings', active: inRoutes(pathname, ['/savings']) },
    { key: 'recurring', icon: Repeat2, label: t('nav.recurring'), href: '/recurring', active: inRoutes(pathname, ['/recurring']) },
    { key: 'reports', icon: BarChart2, label: t('nav.reports'), href: '/analytics', active: inRoutes(pathname, ['/analytics']) },
  ];

  const itemClass = (active: boolean) => cn(
    'flex min-w-0 flex-1 flex-col items-center justify-center gap-px rounded-xl pb-0.5 pt-1.5',
    'text-[10px] font-semibold leading-[1.35] tracking-[-0.01em] transition-colors duration-150',
    'active:opacity-60',
    active ? 'text-primary' : 'text-muted-foreground',
  );

  return (
    <nav
      aria-label={t('nav.mobileNavigation')}
      className="relative z-40 flex shrink-0 items-stretch px-0.5 backdrop-blur-xl"
      style={{
        background: 'hsl(var(--background) / 0.88)',
        borderTop: '0.5px solid hsl(var(--border))',
        paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 6px)',
        minHeight: 52,
      }}
    >
      {items.map(({ key, icon: Icon, label, href, active }) => (
        <Link key={key} href={href} className={itemClass(active)} aria-current={active ? 'page' : undefined}>
          <span className="relative">
            <Icon className="h-[25px] w-[25px]" strokeWidth={active ? 2.3 : 1.9} />
            {key === 'home' && waiting && (
              <span role="img" aria-label={t('home.questionWaiting')}
                className="absolute -right-1 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-destructive" />
            )}
            {key === 'recurring' && toPay > 0 && (
              <span role="img" aria-label={t('recurring.toPay', { n: toPay })}
                className="absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-black leading-none text-destructive-foreground">
                {toPay > 9 ? '9+' : toPay}
              </span>
            )}
          </span>
          <span className="max-w-full truncate">{label}</span>
        </Link>
      ))}
    </nav>
  );
}
