'use client';
import { useT } from '@/shared/hooks/useT';
import { useState, useEffect, useRef } from 'react';
import { Search, X } from 'lucide-react';
import { useChatTokens } from '@/features/chat/styles/useChatTokens';
import { useAppDispatch, useAppSelector } from '@/store/store';
import { useRouter } from 'next/navigation';
import { useDateFnsLocale } from '@/shared/hooks/useDateFnsLocale';
import { formatAmount } from '@/shared/utils/currency';
import { formatDayMonth } from '@/shared/utils/yearlessDate';
import { setEntrySearch } from '@/features/ui/store/uiSlice';
import { useEntrySearch } from '@/features/search/useEntrySearch';

/** The rest is one click away, in the list itself. */
const SHOWN = 8;

interface Props { onClose: () => void; }

export function CommandPalette({ onClose }: Props) {
  const t = useT();
  const C = useChatTokens();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const language = useAppSelector((s) => s.ui.language);
  const categories = useAppSelector((s) => s.categories);
  const dispatch = useAppDispatch();
  const router = useRouter();
  const locale = useDateFnsLocale();

  useEffect(() => {
    inputRef.current?.focus();
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  // Global Cmd+K closes this when already open
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  const found = useEntrySearch(query);
  const total = found.expenses.length + found.incomes.length;
  const results = [
    ...found.expenses.slice(0, SHOWN).map((entry) => ({
      entry, href: `/expenses/${entry.id}`, sign: '-', name: entry.comment || entry.store,
      cat: categories.expense.find((c) => c.id === entry.categoryId),
    })),
    ...found.incomes.slice(0, SHOWN).map((entry) => ({
      entry, href: `/income/${entry.id}`, sign: '+', name: entry.comment,
      cat: categories.income.find((c) => c.id === entry.categoryId),
    })),
  ].sort((a, b) => b.entry.date.localeCompare(a.entry.date)).slice(0, SHOWN);

  function open(href: string) {
    onClose();
    router.push(href);
  }

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs" onClick={onClose} />
      <div
        className="fixed top-1/4 left-1/2 -translate-x-1/2 z-50 w-full max-w-[560px] rounded-2xl overflow-hidden"
        style={{ background: C.card, boxShadow: '0 20px 60px rgba(61,44,31,.2)', border: `1px solid ${C.hairline}` }}
      >
        {/* Input */}
        <div className="flex items-center gap-3 px-4 py-4" style={{ borderBottom: `1px solid ${C.hairline}` }}>
          <Search className="h-5 w-5 shrink-0" style={{ color: C.sub }} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) open(results[0].href); }}
            placeholder={t('chat.desktop.searchPlaceholder')}
            className="flex-1 text-[15px] font-bold bg-transparent outline-hidden"
            style={{ color: C.fg }}
          />
          <button onClick={onClose} className="shrink-0" style={{ color: C.sub }}>
            <X size={16} />
          </button>
        </div>

        {/* Results */}
        <div style={{ maxHeight: 360, overflowY: 'auto' }}>
          {found.active && (found.loading || found.failed || total === 0) && (
            <p role="status" className="px-5 py-3 text-center text-sm font-semibold" style={{ color: C.sub }}>
              {found.loading ? t('search.loading') : found.failed ? t('search.partial') : t('categories.nothingFound')}
            </p>
          )}
          {results.map(({ entry, href, sign, name, cat }) => (
            <button
              key={href}
              type="button"
              onClick={() => open(href)}
              className="flex w-full items-center justify-between px-5 py-3 text-left hover:bg-black/3"
              style={{ borderBottom: `1px solid ${C.hairline}80` }}
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-bold" style={{ color: C.fg }}>
                  {name || (cat ? t.cat(cat.name) : t(sign === '-' ? 'quickadd.tabExpense' : 'income.title'))}
                </span>
                <span className="block text-xs font-semibold" style={{ color: C.sub }}>
                  {[cat && t.cat(cat.name), formatDayMonth(new Date(entry.date), locale)].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="shrink-0 text-sm font-bold" style={{ color: C.fg }}>{sign}{formatAmount(entry.amount, entry.currency)}</span>
            </button>
          ))}
          {total > results.length && (
            <button
              type="button"
              onClick={() => { dispatch(setEntrySearch(query)); open(found.expenses.length ? '/expenses' : '/income'); }}
              className="w-full px-5 py-3 text-sm font-bold"
              style={{ color: C.primary }}
            >
              {t('search.all', { n: total })}
            </button>
          )}
          {!found.active && (
            <div className="px-5 py-4">
              <p className="text-xs font-bold uppercase tracking-wide mb-3" style={{ color: C.sub }}>{t('chat.desktop.commands')}</p>
              {(language === 'ru' ? ['/баланс', '/неделя', '/конверты'] : ['/balance', '/week', '/help']).map((cmd) => (
                <div key={cmd} className="flex items-center gap-3 py-2 cursor-pointer">
                  <code className="text-sm font-bold" style={{ color: C.primary }}>{cmd}</code>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-4 px-5 py-2.5" style={{ borderTop: `1px solid ${C.hairline}`, background: C.bgSoft }}>
          <span className="text-[10px] font-semibold" style={{ color: C.sub }}>{t('chat.desktop.paletteHint')}</span>
        </div>
      </div>
    </>
  );
}
