'use client';

import { useT } from '@/shared/hooks/useT';

export function ShowMore({ hidden, onClick }: { hidden: number; onClick: () => void }) {
  const t = useT();
  if (hidden <= 0) return null;
  return (
    <button onClick={onClick} className="mx-4 my-3 min-h-11 rounded-xl bg-muted text-sm font-bold lg:mx-0">
      {t('search.showMore', { n: hidden })}
    </button>
  );
}
