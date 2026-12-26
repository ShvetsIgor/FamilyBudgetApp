'use client';

import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useT } from '@/shared/hooks/useT';
import { cn } from '@/shared/utils/cn';

interface BottomSheetProps {
  label: string;
  open: boolean;
  onClose: () => void;
  /** The screen's own notices are behind the sheet, so it repeats the latest one */
  notice?: string;
  children: React.ReactNode;
}

/**
 * Closing only puts the sheet away: the question behind it keeps waiting, and
 * the content stays mounted so that choices already made are still there.
 */
export function BottomSheet({ label, open, onClose, notice, children }: BottomSheetProps) {
  const t = useT();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <div className={cn('fixed inset-0 z-[45] items-end bg-black/45', open ? 'flex' : 'hidden')} onClick={onClose}>
      <div
        role="dialog" aria-modal="true" aria-label={label}
        className="fb-sheet-enter max-h-[88dvh] w-full overflow-y-auto rounded-t-3xl bg-background"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 12px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pl-4 pr-2 pt-2">
          <p className="text-base font-bold">{label}</p>
          <button type="button" onClick={onClose} aria-label={t('common.close')}
            className="flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground active:opacity-60">
            <X size={20} />
          </button>
        </div>
        {notice && <p role="alert" className="mx-4 mb-2 text-sm font-semibold text-destructive">{notice}</p>}
        {children}
      </div>
    </div>
  );
}
