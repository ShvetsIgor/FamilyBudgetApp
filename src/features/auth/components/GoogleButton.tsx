'use client';

import { useEffect, useRef, useState } from 'react';
import { signInWithGoogle } from '@/features/auth/services/authService';
import { useT } from '@/shared/hooks/useT';
import { isIosHomeScreenApp } from '@/shared/utils/homeScreenApp';
import { cn } from '@/shared/utils/cn';

/** Long enough for the Google page to come up over the app */
const REOPEN_MS = 4_000;

interface Props {
  label?: string;
}

export function GoogleButton({ label }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const attempt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const t = useT();
  const buttonLabel = label ?? t('auth.withGoogle');

  async function handleClick() {
    const mine = ++attempt.current;
    setLoading(true);
    setError('');
    clearTimeout(timer.current);
    // There nobody says that the Google page was closed, and the button would stay
    // locked for good. A new attempt cancels the one before it.
    if (isIosHomeScreenApp()) timer.current = setTimeout(() => setLoading(false), REOPEN_MS);
    try {
      await signInWithGoogle();
    } catch (e: unknown) {
      if (mine !== attempt.current || (e instanceof Error && /popup-closed|cancelled-popup/.test(e.message))) return;
      setError(t('auth.googleFailed'));
    } finally {
      if (mine === attempt.current) { clearTimeout(timer.current); setLoading(false); }
    }
  }

  return (
    <div className="w-full">
      <button
        onClick={handleClick}
        disabled={loading}
        className={cn(
          'flex w-full items-center justify-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm font-medium transition-colors hover:bg-muted active:scale-[0.98]',
          loading && 'opacity-60 cursor-not-allowed'
        )}
      >
        {/* Google G icon */}
        <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24">
          <path
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            fill="#4285F4"
          />
          <path
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            fill="#34A853"
          />
          <path
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
            fill="#FBBC05"
          />
          <path
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            fill="#EA4335"
          />
        </svg>
        {loading ? t('auth.signingIn') : buttonLabel}
      </button>
      {error && <p role="alert" aria-live="assertive" className="mt-2 text-center text-sm text-destructive">{error}</p>}
    </div>
  );
}
