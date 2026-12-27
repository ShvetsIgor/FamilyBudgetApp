'use client';

import { useRef } from 'react';
import { Search, X } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/store/store';
import { setEntrySearch } from '@/features/ui/store/uiSlice';
import { useT } from '@/shared/hooks/useT';
import { cn } from '@/shared/utils/cn';

/** One query for expenses and incomes: switching between the two lists keeps it. */
export function SearchField({ className }: { className?: string }) {
  const t = useT();
  const dispatch = useAppDispatch();
  const value = useAppSelector((s) => s.ui.entrySearch);
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className={cn('relative', className)}>
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        value={value}
        onChange={(e) => dispatch(setEntrySearch(e.target.value))}
        // Results are already there; Enter only puts the phone's keyboard away
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        aria-label={t('search.label')}
        placeholder={t('search.placeholder')}
        className="min-h-11 w-full rounded-xl border border-border bg-card py-2 pl-9 pr-11 text-sm outline-hidden placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => { dispatch(setEntrySearch('')); inputRef.current?.focus(); }}
          aria-label={t('search.clear')}
          className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-muted-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
