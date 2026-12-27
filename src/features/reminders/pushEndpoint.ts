/**
 * The server sends requests to addresses that devices registered, so only the
 * browsers' own push services are accepted, never an arbitrary URL.
 */
export function isPushEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 1024) return false;
  let url: URL;
  try { url = new URL(endpoint); } catch { return false; }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  return url.hostname === 'fcm.googleapis.com'
    || ['.push.apple.com', '.push.services.mozilla.com', '.notify.windows.com'].some((suffix) => url.hostname.endsWith(suffix));
}
