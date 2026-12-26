'use client';
import { ChevronRight } from 'lucide-react';
import { useT } from '@/shared/hooks/useT';

import { StickerIcon } from '@/features/categories/components/CategoryIcon';
import { useChatTokens } from '@/features/chat/styles/useChatTokens';

interface SavedCardProps {
  icon: string;
  color: string;
  title: string;
  hint?: string;
  amount: number;
  currency: string;
  isIncome?: boolean;
  /** The entry was changed after this card was written. */
  edited?: boolean;
  alert?: string;
  onUndo?: () => void;
  /** Opens the entry, where it can be changed or deleted. */
  onOpen?: () => void;
}

export function SavedCard({ icon, color, title, hint, amount, currency, isIncome, edited, alert, onUndo, onOpen }: SavedCardProps) {
  const t = useT();
  const C = useChatTokens();
  const subtitle = [hint, edited ? t('chat.edited') : undefined].filter(Boolean).join(' · ');
  const badgeColor = isIncome ? '#10b981' : C.sage;
  const amountColor = isIncome ? '#10b981' : C.fg;

  // A button only when there is an entry to open; the markup inside is phrasing-only for that
  const Row = onOpen ? 'button' : 'div';

  return (
    <div>
      {/* Main row */}
      <Row
        {...(onOpen ? { type: 'button' as const, onClick: onOpen } : {})}
        className={`flex w-full items-center gap-3 text-left ${onOpen ? 'cursor-pointer transition-opacity active:opacity-60' : ''}`}
        style={{ padding: '12px 14px 12px 12px', borderLeft: `4px solid ${color}` }}
      >
        <span
          className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px]"
          style={{ background: color + '20' }}
        >
          <StickerIcon icon={icon} color={color} className="h-7 w-7" />
          {/* Badge: check for expense, "+" for income */}
          <span
            className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border-2 text-[9px] font-black text-white"
            style={{ background: badgeColor, borderColor: C.card }}
          >
            {isIncome ? '+' : (
              <svg width="8" height="6" viewBox="0 0 8 6" fill="none">
                <path d="M1 3l2 2 4-4" stroke="white" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </span>
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[14.5px] font-extrabold leading-tight" style={{ color: C.fg, letterSpacing: -0.2 }}>
            {title}
          </span>
          {subtitle && (
            <span className="mt-0.5 block text-[11.5px] font-bold" style={{ color: C.sub }}>
              {subtitle}
            </span>
          )}
        </span>
        <span className="text-[17px] font-black tabular-nums" style={{ color: amountColor, letterSpacing: -0.3 }}>
          {isIncome ? '+' : ''}{currency}{'\u202F'}{amount.toLocaleString()}
        </span>
        {onOpen && <ChevronRight aria-hidden className="-ml-1 h-4 w-4 shrink-0" style={{ color: C.sub }} />}
      </Row>

      {/* Alert row */}
      {alert && (
        <div
          className="flex items-center gap-1.5 px-3.5 py-2 text-[12px] font-bold"
          style={{ color: C.rose, borderTop: `1px solid ${C.hairline}` }}
        >
          ⚠️ {alert}
        </div>
      )}

      {/* Undo row */}
      {onUndo && !isIncome && (
        <div style={{ borderTop: `1px solid ${C.hairline}` }}>
          <button
            onClick={onUndo}
            className="w-full px-3.5 py-2 text-left text-[12px] font-bold transition-colors hover:bg-black/5"
            style={{ color: C.sub }}
          >
            {t('common.undo')}
          </button>
        </div>
      )}
    </div>
  );
}
