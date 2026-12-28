'use client';

import { format, parseISO, subMonths } from 'date-fns';
import { getDateFnsLocale } from '@/shared/utils/dateLocale';
import { X, Bell, Sunrise, BarChart2, Users, AlertTriangle, CalendarCheck, CalendarClock, Gauge, Tv } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useAppSelector, useAppDispatch } from '@/store/store';
import { markRead, markAllRead, clearNotifications, type AppNotification } from '../store/notificationsSlice';
import { C, SHADOW, RAD } from '@/features/chat/styles/tokens';
import { toLocalMonthKey } from '@/shared/utils/dateKey';
import { useT } from '@/shared/hooks/useT';

interface Props {
  onClose: () => void;
}

const KIND_ICONS: Record<string, typeof Bell> = {
  morning: Sunrise,
  weekly: BarChart2,
  monthly: CalendarCheck,
  limit: Gauge,
  family: Users,
  family_invite: Users,
  alert: AlertTriangle,
  subscriptions: Tv,
  bills: CalendarClock,
};

export function NotificationsPanel({ onClose }: Props) {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const items = useAppSelector((s) => s.notifications.items);
  const t = useT();
  const language = useAppSelector((s) => s.ui.language);

  const ROUTES: Record<string, string> = {
    family_invite: '/account',
    family: '/expenses',
    weekly: '/analytics',
    alert: '/budget',
  limit: '/budget',
    morning: '/home',
    subscriptions: '/recurring',
    bills: '/recurring',
  };

  function routeOf({ kind, data }: AppNotification): string | undefined {
    if (kind !== 'monthly') return ROUTES[kind];
    // The report knows «last month» only: an older summary opens the reports as they are
    const isLast = (data as { month?: string } | undefined)?.month === toLocalMonthKey(subMonths(new Date(), 1));
    return isLast ? '/analytics?range=last' : '/analytics';
  }

  function handleOpen() {
    dispatch(markAllRead());
  }

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40"
        style={{ background: 'rgba(61,44,31,.35)', backdropFilter: 'blur(2px)' }}
        onClick={() => { handleOpen(); onClose(); }}
      />

      {/* Panel */}
      <div
        className="fixed right-3 top-14 z-50 flex flex-col overflow-hidden"
        style={{
          width: 'min(360px, calc(100vw - 24px))',
          maxHeight: 'calc(100vh - 80px)',
          background: C.bg,
          borderRadius: RAD.hero,
          boxShadow: SHADOW.card,
          animation: 'fadeSlideDown 0.18s cubic-bezier(0.25,0.46,0.45,0.94)',
        }}
        onAnimationStart={handleOpen}
        role="dialog"
        aria-modal="true"
        aria-label={t('notifications.title')}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 py-3.5"
          style={{ borderBottom: `1px solid ${C.hairline}` }}
        >
          <span className="text-[15px] font-extrabold" style={{ color: C.fg }}>
            {t('notifications.title')}
          </span>
          <div className="flex items-center gap-2">
            {items.length > 0 && (
              <button
                onClick={() => dispatch(clearNotifications())}
                className="min-h-11 text-xs font-bold px-3 py-1 rounded-lg"
                style={{ color: C.sub, background: C.card }}
              >
                {t('notifications.clear')}
              </button>
            )}
            <button
              onClick={() => { handleOpen(); onClose(); }}
              className="flex h-11 w-11 items-center justify-center rounded-full"
              style={{ background: C.card, color: C.sub }}
              aria-label={t('common.close')}
            >
              <X size={14} strokeWidth={2.5} />
            </button>
          </div>
        </div>

        {/* List */}
        <div className="overflow-y-auto flex-1">
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 gap-2">
              <Bell className="h-7 w-7" strokeWidth={1.8} style={{ color: C.sub }} />
              <p className="text-[13px] font-bold" style={{ color: C.sub }}>
                {t('notifications.empty')}
              </p>
            </div>
          ) : (
            items.map((n) => {
              const dateLabel = (() => {
                try {
                  return format(parseISO(n.createdAt), 'd MMM, HH:mm', { locale: getDateFnsLocale(language) });
                } catch { return ''; }
              })();

              return (
                <button
                  key={n.id}
                  onClick={() => {
                    dispatch(markRead(n.id));
                    onClose();
                    const route = routeOf(n);
                    if (route) router.push(route);
                  }}
                  className="flex w-full gap-3 px-4 py-3.5 text-left cursor-pointer border-0"
                  style={{
                    borderBottom: `1px solid ${C.hairline}`,
                    background: n.read ? 'transparent' : C.primaryTint + '22',
                  }}
                >
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px]"
                    style={{ background: C.primaryTint + '44', color: C.primary }}
                  >
                    {(() => {
                      const KindIcon = KIND_ICONS[n.kind] ?? Bell;
                      return <KindIcon className="h-[18px] w-[18px]" strokeWidth={2} />;
                    })()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="m-0 text-[13.5px] font-extrabold leading-tight" style={{ color: C.fg }}>
                      {n.title}
                    </p>
                    <p className="m-0 mt-0.5 whitespace-pre-line text-[12px] font-semibold leading-snug" style={{ color: C.sub }}>
                      {n.text}
                    </p>
                    {dateLabel && (
                      <p className="m-0 mt-1 text-[11px] font-bold" style={{ color: C.sub + '99' }}>
                        {dateLabel}
                      </p>
                    )}
                  </div>
                  {!n.read && (
                    <div className="shrink-0 mt-1.5 h-2 w-2 rounded-full" style={{ background: C.primary }} />
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      <style>{`
        @keyframes fadeSlideDown {
          from { opacity: 0; transform: translateY(-8px); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </>
  );
}
