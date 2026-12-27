/// <reference lib="webworker" />

interface ReminderPayload { title?: string; body?: string; url?: string; tag?: string }

const isReminderUrl = (url: unknown): url is string => typeof url === 'string' && url.startsWith('/recurring');

/**
 * Always shows something: iOS takes the permission away from a site whose push
 * arrives silently.
 */
export function showReminder(sw: ServiceWorkerGlobalScope, event: PushEvent): void {
  let data: ReminderPayload = {};
  try { data = (event.data?.json() as ReminderPayload | null) ?? {}; } catch { /* unreadable: the name of the app is shown */ }
  event.waitUntil(sw.registration.showNotification(data.title || 'Family Budget', {
    body: data.body ?? '', tag: data.tag ?? 'bills', icon: '/icons/icon-192x192.png', badge: '/icons/icon-192x192.png',
    data: { url: isReminderUrl(data.url) ? data.url : '/recurring' },
    // Replaces the reminder still lying there, but with a sound again: «today» must not slip in silently
    renotify: true,
  } as NotificationOptions));
}

/** An open app is moved by its own router (`useReminders`); only a closed one is opened anew. */
export function openReminder(sw: ServiceWorkerGlobalScope, event: NotificationEvent): void {
  event.notification.close();
  const url = (event.notification.data as { url?: string } | null)?.url ?? '/recurring';
  event.waitUntil((async () => {
    const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((client) => client.focused) ?? windows[0];
    if (!open) return void await sw.clients.openWindow(url);
    await open.focus().catch(() => {});
    open.postMessage({ type: 'open-reminder', url });
  })());
}
