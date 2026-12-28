'use client';

import { createPortal } from 'react-dom';
import { FileCheck2 } from 'lucide-react';
import { useT } from '@/shared/hooks/useT';
import { downloadFiles } from '@/shared/utils/saveFiles';

/** The tap that opens the iPhone's «share» sheet once the files are ready. */
export function SaveFilesPrompt({ files, onClose }: { files: File[]; onClose: () => void }) {
  const t = useT();
  async function save() {
    try {
      await navigator.share({ files });
    } catch (error) {
      // Closed without saving, or tapped twice: the files are still here for another try
      if (['AbortError', 'InvalidStateError', 'NotAllowedError'].includes((error as Error).name)) return;
      downloadFiles(files);
    }
    onClose();
  }
  return createPortal(
    <div className="fixed inset-0 z-60 flex items-end justify-center bg-black/40">
      <div role="dialog" aria-modal="true" aria-label={t('export.ready')}
        className="fb-sheet-enter flex w-full max-w-[440px] flex-col gap-3 rounded-t-3xl bg-background p-5"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 20px)' }}>
        <p className="flex items-center gap-2 text-[17px] font-extrabold"><FileCheck2 className="h-5 w-5 shrink-0 text-primary" />{t('export.ready')}</p>
        <p className="text-sm text-muted-foreground">{t('export.readyHint')}</p>
        <button type="button" onClick={() => void save()} className="min-h-11 rounded-2xl bg-primary text-sm font-bold text-primary-foreground">
          {t('export.saveFile')}
        </button>
        <button type="button" onClick={onClose} className="min-h-11 text-sm font-semibold text-muted-foreground">{t('common.close')}</button>
      </div>
    </div>,
    document.body,
  );
}
