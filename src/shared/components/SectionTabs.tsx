'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useT } from '@/shared/hooks/useT';
import { cn } from '@/shared/utils/cn';

/** Routes grouped under the bottom nav's «Plan» tab. */
export const PLAN_ROUTES = ['/budget', '/savings', '/recurring'] as const;
/** Routes grouped under the bottom nav's «Transactions» tab. */
export const TRANSACTION_ROUTES = ['/expenses', '/income'] as const;

const PLAN = {
  labelKey: 'nav.plan',
  tabs: [
    { href: '/budget', labelKey: 'nav.budget' },
    { href: '/savings', labelKey: 'nav.savings' },
    { href: '/recurring', labelKey: 'nav.recurring' },
  ],
};
const TRANSACTIONS = {
  labelKey: 'nav.transactions',
  tabs: [
    { href: '/expenses', labelKey: 'nav.expenses' },
    { href: '/income', labelKey: 'nav.income' },
  ],
};

/** `/income` owns `/income/x` but not `/incomes`. */
export function inRoutes(pathname: string, routes: readonly string[]): boolean {
  return routes.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

function groupFor(pathname: string) {
  if (inRoutes(pathname, PLAN_ROUTES)) return PLAN;
  // The lists only: a single entry or its form is not a place to switch lists
  if ((TRANSACTION_ROUTES as readonly string[]).includes(pathname)) return TRANSACTIONS;
  return null;
}

/**
 * Mobile sub-navigation for a bottom-nav tab that holds several screens: the
 * tab can only point at one route, so the rest are switched to here.
 */
export function SectionTabs() {
  const pathname = usePathname();
  const t = useT();
  const group = groupFor(pathname);
  if (!group) return null;

  return (
    <nav
      aria-label={t(group.labelKey)}
      className="flex gap-1.5 overflow-x-auto px-4 py-2 scrollbar-none [&::-webkit-scrollbar]:hidden"
    >
      {group.tabs.map((tab) => {
        const active = inRoutes(pathname, [tab.href]);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex min-h-11 shrink-0 items-center rounded-full px-4 text-[13px] font-bold transition-colors',
              active
                ? 'bg-primary text-primary-foreground'
                : 'bg-muted text-muted-foreground hover:text-foreground',
            )}
          >
            {t(tab.labelKey)}
          </Link>
        );
      })}
    </nav>
  );
}
