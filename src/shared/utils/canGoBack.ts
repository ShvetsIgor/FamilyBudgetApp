/**
 * Whether «back» stays inside the app. `history.length` also counts what lies
 * ahead and pages of other sites, so it is only the answer of older browsers.
 */
export function canGoBack(): boolean {
  const { navigation } = window as Window & { navigation?: { canGoBack: boolean } };
  return navigation ? navigation.canGoBack : window.history.length > 1;
}
