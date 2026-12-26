'use client';

import { House, ReceiptText, WalletCards, BarChart2 } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useT } from '@/shared/hooks/useT';
import { useOpenQuestionCount } from '@/features/home/hooks/useOpenQuestionCount';
import { cn } from '@/shared/utils/cn';
import { PLAN_ROUTES, TRANSACTION_ROUTES, inRoutes } from './SectionTabs';

/**
 * iOS-style tab bar: four equal, flat places. Adding is not a place: it lives
 * on Home (the line to type in) and on the lists (`AddFab`).
 * Translucent surface + hairline top border, 44pt targets, safe-area inset.
 */
export function MobileBottomNav() {
  const pathname = usePathname();
  const t = useT();

  const isAdding = pathname === '/expenses/new' || pathname === '/income/new';
  const isTransactions = inRoutes(pathname, TRANSACTION_ROUTES) && !isAdding;
  const isPlan = inRoutes(pathname, PLAN_ROUTES);
  const waiting = useOpenQuestionCount() > 0 && pathname !== '/home';

  const items = [
    { key: 'home', icon: House, label: t('nav.home'), href: '/home', active: pathname === '/home' },
    { key: 'expenses', icon: ReceiptText, label: t('nav.transactions'), href: '/expenses', active: isTransactions },
    { key: 'plan', icon: WalletCards, label: t('nav.plan'), href: '/budget', active: isPlan },
    { key: 'reports', icon: BarChart2, label: t('nav.reports'), href: '/analytics', active: inRoutes(pathname, ['/analytics']) },
  ];

  const itemClass = (active: boolean) => cn(
    'flex min-w-0 flex-1 flex-col items-center justify-center gap-[3px] rounded-xl pb-1 pt-1.5',
    'text-[10px] font-semibold leading-none tracking-[-0.01em] transition-colors duration-150',
    'active:opacity-60',
    active ? 'text-primary' : 'text-muted-foreground',
  );

  return (
    <nav
      aria-label={t('nav.mobileNavigation')}
      className="relative z-40 flex shrink-0 items-stretch gap-0.5 px-1 backdrop-blur-xl"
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
          </span>
          <span className="truncate">{label}</span>
        </Link>
      ))}
    </nav>
  );
}
