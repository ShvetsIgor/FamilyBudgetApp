'use client';

import Link from 'next/link';
import { Plus } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useT } from '@/shared/hooks/useT';

export function hasAddFab(pathname: string): boolean {
  return pathname === '/expenses' || pathname === '/income';
}

/** Adds what the open list holds. Only on the two lists: elsewhere there is nothing to add to. */
export function AddFab() {
  const pathname = usePathname();
  const t = useT();
  if (!hasAddFab(pathname)) return null;
  const income = pathname === '/income';
  return (
    <Link
      href={income ? '/income/new' : '/expenses/new'}
      aria-label={t(income ? 'income.add' : 'topbar.addTransaction')}
      className="fixed right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg active:scale-95"
      style={{ bottom: 'calc(max(env(safe-area-inset-bottom, 0px), 6px) + 66px)' }}
    >
      <Plus size={26} strokeWidth={2.3} />
    </Link>
  );
}
