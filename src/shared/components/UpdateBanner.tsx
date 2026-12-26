'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/shared/hooks/useT';

export function UpdateBanner() {
  const [show, setShow] = useState(false);
  const t = useT();

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    // The very first install also takes control of the page; that is not an update
    let hadController = !!navigator.serviceWorker.controller;
    const handleControllerChange = () => {
      if (hadController) setShow(true);
      hadController = true;
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

    // Also check if there's already a waiting SW
    navigator.serviceWorker.ready.then((reg) => {
      if (reg.waiting) setShow(true);

      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            setShow(true);
          }
        });
      });
    });

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
    };
  }, []);

  if (!show) return null;

  // In the page's flow: as an overlay it covered the header, bell and settings included
  return (
    <div className="flex shrink-0 items-center justify-between gap-3 bg-primary px-4 py-3 text-primary-foreground">
      <p className="text-sm font-medium">{t('common.updateAvailable')}</p>
      <button
        onClick={() => window.location.reload()}
        className="shrink-0 rounded-lg bg-primary-foreground/20 px-3 py-1.5 text-xs font-semibold hover:bg-primary-foreground/30 transition-colors"
      >
        {t('common.update')}
      </button>
    </div>
  );
}
