const REFRESH_PARAM = '_clientRefresh';
const RETRY_COOLDOWN_MS = 60_000;

/** Fetch a fresh document while preserving the player's current route. */
export function refreshClientOnce(): boolean {
  const url = new URL(window.location.href);
  const now = Date.now();
  const lastRefresh = Number(url.searchParams.get(REFRESH_PARAM));
  if (lastRefresh > 0 && now - lastRefresh < RETRY_COOLDOWN_MS) return false;
  url.searchParams.set(REFRESH_PARAM, String(now));
  window.location.replace(url.href);
  return true;
}
