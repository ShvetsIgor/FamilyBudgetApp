'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PiggyBank, Repeat2, Wallet } from 'lucide-react';
import { store, useAppDispatch, useAppSelector } from '@/store/store';
import { setGoals } from '@/features/savings/store/savingsSlice';
import { loadOwnGoals } from '@/features/savings/services/loadOwnGoals';
import { recurringStatus } from '@/features/recurring/utils/status';
import { useT } from '@/shared/hooks/useT';
import { cn } from '@/shared/utils/cn';

/**
 * The three screens behind «Plan». The tab bar can only open one of them, so
 * the other two have to say what they are: an icon, and either what is inside
 * already or what the screen is for.
 */
export function PlanTabs() {
  const pathname = usePathname();
  const t = useT();
  const dispatch = useAppDispatch();
  const userId = useAppSelector((s) => s.auth.user?.id);
  const goals = useAppSelector((s) => s.savings.list);
  const goalsIdle = useAppSelector((s) => s.savings.status === 'idle');
  const recurring = useAppSelector((s) => s.recurring.list);
  const onSavings = pathname.startsWith('/savings');

  // The savings screens load goals themselves
  useEffect(() => {
    if (!userId || !goalsIdle || onSavings) return;
    // Server only: offline the cache may hold nothing, and storing that would
    // mark goals as loaded and keep the savings screen from loading them later
    loadOwnGoals(userId, { fromServer: true })
      .then((list) => { if (store.getState().auth.user?.id === userId) dispatch(setGoals(list)); })
      .catch(() => {});
  }, [userId, goalsIdle, onSavings, dispatch]);

  const active = recurring.filter((item) => item.isActive);
  const toPay = active.filter((item) => ['overdue', 'due'].includes(recurringStatus(item).tone)).length;

  const tabs = [
    { href: '/budget', icon: Wallet, label: t('nav.budget'), hint: t('nav.budgetHint'), alert: false },
    {
      href: '/savings', icon: PiggyBank, label: t('nav.savings'), alert: false,
      hint: goals.length > 0 ? t('nav.savingsCount', { n: goals.length }) : t('nav.savingsHint'),
    },
    {
      href: '/recurring', icon: Repeat2, label: t('nav.recurring'), alert: toPay > 0,
      hint: toPay > 0 ? t('recurring.toPay', { n: toPay })
        : active.length > 0 ? t('nav.recurringCount', { n: active.length })
        : t('nav.recurringHint'),
    },
  ];

  return (
    <nav aria-label={t('nav.plan')} className="grid shrink-0 grid-cols-3 gap-2 px-4 py-2">
      {tabs.map(({ href, icon: Icon, label, hint, alert }) => {
        const current = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? 'page' : undefined}
            className={cn(
              'flex min-w-0 flex-col items-center gap-0.5 rounded-2xl border px-1 py-2 text-center transition-colors',
              current ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:bg-muted',
            )}
          >
            <Icon className={cn('h-5 w-5', !current && 'text-primary')} strokeWidth={2} aria-hidden />
            <span className="max-w-full truncate text-[13px] font-bold">{label}</span>
            <span className={cn('max-w-full text-balance text-[11px] font-semibold leading-tight', !current && (alert ? 'text-destructive' : 'text-muted-foreground'))}>
              {hint}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
