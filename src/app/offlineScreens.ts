/**
 * Keeps every screen of the app in the service worker, so the app starts and
 * its screens open without a connection.
 *
 * The precache holds the scripts and styles, but not the pages that name them:
 * offline, a reload or the first visit to «new expense» ended on the browser's
 * error page. The pages are the same for everyone (all data is read on the
 * client, after sign-in), so a copy holds nothing personal.
 *
 * The network still goes first: a copy is used only when it does not answer.
 * Not a route, like `sw.ts` itself.
 */
declare const self: ServiceWorkerGlobalScope;

const STATIC_SCREENS = [
  '/home', '/expenses', '/expenses/new', '/income', '/income/new', '/budget', '/analytics', '/categories',
  '/savings', '/savings/new', '/savings/contribute', '/recurring', '/account', '/account/history',
  '/auth/login', '/auth/register', '/privacy',
];
/** Stands for the id in the stored copy of a page about one entry, and is replaced by the real one. */
const ANY_ID = 'offline-any-id';
const ENTRY_SCREENS = [
  '/expenses/[id]', '/expenses/[id]/edit', '/income/[id]', '/income/[id]/edit',
  '/recurring/[id]', '/savings/[id]', '/savings/[id]/edit',
];
const REDIRECTS: Record<string, string> = { '/': '/home', '/statistics': '/analytics' };

const PREFIX = 'screens-';
/** A phone that shows a network but gets nothing through it must not wait longer. */
const PATIENCE_MS = 4_000;
/** One hanging request must not hold back the whole installation. */
const LOAD_LIMIT_MS = 30_000;

/** FNV-1a: only has to differ between builds. */
function cacheName(version: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < version.length; i += 1) hash = Math.imul(hash ^ version.charCodeAt(i), 0x01000193);
  return PREFIX + (hash >>> 0).toString(36);
}

type Form = 'html' | 'rsc';
const copyKey = (path: string, form: Form) => `/__screens/${form}${path}`;

/** Pages at a time: all at once they would queue behind each other and run out of their time. */
const AT_ONCE = 6;

/** The scripts a page names must be the ones this worker keeps, or the copy would not start offline. */
function isOfThisBuild(body: string, version: string): boolean {
  const known = decodeURIComponent(version);
  return [...body.matchAll(/static\/chunks\/[^"'\\\s?]+\.js/g)].every(([name]) => known.includes(decodeURIComponent(name)));
}

/**
 * Both forms: the page itself, and what the router asks for when moving
 * between screens. Only the missing ones, so it can be called again to fill
 * the gaps; by then (`later`) the server may already have the next release.
 */
export async function cacheScreens(version: string, later = false): Promise<void> {
  const cache = await caches.open(cacheName(version));
  const paths = [...STATIC_SCREENS, ...ENTRY_SCREENS.map((path) => path.replace('[id]', ANY_ID))];
  const keep = async (path: string, form: Form) => {
    if (await cache.match(copyKey(path, form))) return;
    const response = await fetch(path, {
      cache: 'no-store', signal: AbortSignal.timeout(LOAD_LIMIT_MS), headers: form === 'rsc' ? { RSC: '1' } : {},
    });
    // Read to the end even when it is of no use: an unread body holds its connection, and a few of those stop the installation
    const body = await response.text();
    // The router's form comes through a redirect to the same page with a `_rsc` mark
    if (!response.ok || new URL(response.url).pathname !== path) return;
    if (later && !isOfThisBuild(body, version)) return;
    const headers = new Headers(response.headers);
    // The body is unpacked by now; and a redirected response may not answer a navigation, so a clean one is stored
    for (const name of ['content-encoding', 'content-length']) headers.delete(name);
    await cache.put(copyKey(path, form), new Response(body, { headers }));
  };
  const queue = paths.flatMap((path) => [[path, 'html'], [path, 'rsc']] as [string, Form][]);
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    // One missing screen is no reason to keep the whole update from installing
    for (let next = queue.shift(); next; next = queue.shift()) await keep(...next).catch(() => {});
  }));
}

export async function dropOldScreens(version: string): Promise<void> {
  const current = cacheName(version);
  const names = await caches.keys();
  await Promise.all(names.filter((name) => name.startsWith(PREFIX) && name !== current).map((name) => caches.delete(name)));
}

/** Which stored copy answers this path, and the id to put into it. */
export function screenFor(pathname: string): { path: string; id?: string } | null {
  const path = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
  if (STATIC_SCREENS.includes(path)) return { path };
  for (const screen of ENTRY_SCREENS) {
    const [before, after] = screen.split('[id]');
    if (!path.startsWith(before) || !path.endsWith(after)) continue;
    const id = path.slice(before.length, path.length - after.length);
    // It goes into the page's script as it is, so nothing but a plain id may pass
    if (/^[\w-]+$/.test(id)) return { path: before + ANY_ID + after, id };
  }
  return null;
}

async function storedScreen(pathname: string, form: Form): Promise<Response | null> {
  if (form === 'html' && REDIRECTS[pathname]) return Response.redirect(new URL(REDIRECTS[pathname], self.location.origin), 302);
  const screen = screenFor(pathname);
  const copy = screen && await caches.match(copyKey(screen.path, form));
  if (!copy) return null;
  if (!screen.id) return copy;
  return new Response((await copy.text()).replaceAll(ANY_ID, screen.id), { headers: copy.headers });
}

const isRouterRequest = (request: Request) =>
  request.headers.get('RSC') === '1' && !request.headers.has('Next-Router-Prefetch');

export const screenMatcher = ({ request, url, sameOrigin }: { request: Request; url: URL; sameOrigin: boolean }) =>
  sameOrigin && !url.pathname.startsWith('/api/') && (request.mode === 'navigate' || isRouterRequest(request))
  && (url.pathname in REDIRECTS || screenFor(url.pathname) !== null);

/** `version` as in `cacheScreens`. */
export function createScreenHandler(version: string) {
  let gapsFilled = false;
  return async ({ request, event }: { request: Request; event: ExtendableEvent }): Promise<Response> => {
    const form: Form = request.mode === 'navigate' ? 'html' : 'rsc';
    // The app starts at «/», which only leads on: waiting for a silent network there and again at /home took twice as long
    const onward = form === 'html' && REDIRECTS[new URL(request.url).pathname];
    if (onward) {
      event.waitUntil(Promise.resolve((event as FetchEvent).preloadResponse).catch(() => {}));
      return Response.redirect(new URL(onward, self.location.origin), 302);
    }
    const stored = () => storedScreen(new URL(request.url).pathname, form);
    const network = (async () => {
      const preloaded = await (event as FetchEvent).preloadResponse as Response | undefined;
      return preloaded ?? fetch(request);
    })();
    const patience = new Promise<null>((resolve) => { setTimeout(() => resolve(null), PATIENCE_MS); });
    try {
      const response = await Promise.race([network, patience]);
      if (response && response.status < 500) {
        // Installed over a weak connection some screens may be missing; once per start of the worker is enough
        if (!gapsFilled) {
          gapsFilled = true;
          event.waitUntil(cacheScreens(version, true).catch(() => {}));
        }
        return response;
      }
    } catch { /* no connection */ }
    return await stored() ?? network;
  };
}
