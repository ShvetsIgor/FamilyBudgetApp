'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { format } from 'date-fns';
import { useAppSelector } from '@/store/store';
import { useT } from '@/shared/hooks/useT';
import { useDateFnsLocale } from '@/shared/hooks/useDateFnsLocale';
import { isConnectionError } from '@/shared/utils/connection';
import { applyRestore, NotABackupError, prepareRestore, RESTORE_KINDS, type PreparedRestore } from './restoreBackup';

const DONE_KEY = 'restored_from_copy';

/** Set just before the reload that shows the restored data. */
function wasRestored(): boolean {
  try { return sessionStorage.getItem(DONE_KEY) !== null; } catch { return false; }
}

export function RestoreCard({ disabled }: { disabled?: boolean }) {
  const t = useT();
  const locale = useDateFnsLocale();
  const uid = useAppSelector((s) => s.auth.user?.id);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [prepared, setPrepared] = useState<PreparedRestore | null>(null);
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(wasRestored);

  const explain = (cause: unknown) => cause instanceof NotABackupError ? t('account.restore.notCopy')
    : isConnectionError(cause) ? t('account.restore.offline') : t('account.restore.failed');

  // Said once: after a later «delete all» or another visit it would be untrue
  useEffect(() => {
    try { sessionStorage.removeItem(DONE_KEY); } catch { /* shown once more at worst */ }
  }, []);

  async function read(file: File | undefined) {
    if (!file || !uid) return;
    setDone(false);
    setError(null);
    setPrepared(null);
    setReading(true);
    try {
      const content = await file.text();
      setPrepared(await prepareRestore(content, uid));
      setText(content);
    }
    catch (cause) { setError(explain(cause)); }
    finally { setReading(false); }
  }

  async function restore() {
    if (!prepared || !uid || progress !== null) return;
    setError(null);
    setProgress(0);
    try {
      // Compared again: another device may have changed something while this was on screen
      await applyRestore(await prepareRestore(text, uid), (part, total) => setProgress(Math.round((part / total) * 100)));
    } catch (cause) {
      setProgress(null);
      // What did get through is no longer missing: the file has to be compared again
      setPrepared(null);
      setError(`${explain(cause)} ${t('account.restore.repeat')}`);
      return;
    }
    try { sessionStorage.setItem(DONE_KEY, '1'); } catch { /* the data itself is the proof */ }
    // Every list on every screen was read before this
    window.location.reload();
  }

  return (
    <div className="flex flex-col gap-3">
      <input ref={input} type="file" accept=".json,application/json" className="hidden" data-testid="restore-file"
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; void read(file); }} />
      <button type="button" onClick={() => input.current?.click()} disabled={disabled || reading} aria-busy={reading}
        className="min-h-11 rounded-xl border border-border text-sm font-semibold text-foreground transition-colors hover:bg-muted/50 disabled:opacity-50">
        {t(reading ? 'account.restore.reading' : 'account.restore.choose')}
      </button>

      {prepared && (
        <div className="flex flex-col gap-3 rounded-xl border border-border p-3 text-sm" data-testid="restore-preview">
          {prepared.exportedAt && (
            <p className="font-bold">{t('account.restore.from', { date: format(new Date(prepared.exportedAt), 'd MMMM yyyy, HH:mm', { locale }) })}</p>
          )}
          {prepared.otherOwner !== undefined && <p className="font-semibold text-destructive">{t('account.restore.other', { name: prepared.otherOwner })}</p>}
          {prepared.steps.length === 0 ? <p>{t('account.restore.nothing')}</p> : (
            <>
              <div>
                <p>{t('account.restore.willReturn')}</p>
                <ul className="mt-1 font-semibold tabular-nums">
                  {RESTORE_KINDS.filter((kind) => prepared.counts[kind] > 0).map((kind) => (
                    <li key={kind}>{t(`account.restore.kinds.${kind}`, { n: prepared.counts[kind] })}</li>
                  ))}
                  {RESTORE_KINDS.every((kind) => prepared.counts[kind] === 0) && <li>{t('account.restore.settings')}</li>}
                </ul>
              </div>
              <p className="text-muted-foreground">{t('account.restore.rule')}</p>
            </>
          )}
          {prepared.damaged > 0 && <p className="text-muted-foreground">{t('account.restore.damaged', { n: prepared.damaged })}</p>}
          <div className="flex gap-2">
            {prepared.steps.length > 0 && (
              <button type="button" onClick={() => void restore()} disabled={disabled}
                className="min-h-11 flex-1 rounded-xl bg-primary text-sm font-bold text-primary-foreground disabled:opacity-50">{t('account.restore.submit')}</button>
            )}
            <button type="button" onClick={() => setPrepared(null)}
              className="min-h-11 rounded-xl border border-border px-4 text-sm text-muted-foreground">
              {t(prepared.steps.length > 0 ? 'common.cancel' : 'common.close')}
            </button>
          </div>
        </div>
      )}

      {error && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
      {done && !prepared && !error && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-400">{t('account.restore.done')}</p>}

      {/* Nothing may be entered or left halfway: the screen reloads at the end */}
      {progress !== null && createPortal(
        <div role="status" className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-2 bg-background px-6 text-center">
          <p className="text-lg font-bold">{t('account.restore.running', { n: progress })}</p>
          <p className="text-sm text-muted-foreground">{t('account.restore.stay')}</p>
        </div>, document.body)}
    </div>
  );
}
