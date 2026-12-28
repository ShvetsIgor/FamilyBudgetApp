/**
 * Opened from the iPhone's Home Screen. Other windows behave differently there:
 * a sign-in page or a file opens over the app, and the app is not told when it
 * is closed.
 */
export function isIosHomeScreenApp(): boolean {
  return typeof navigator !== 'undefined' && (navigator as { standalone?: boolean }).standalone === true;
}
