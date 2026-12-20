/** Only server-marked room pages use cookie-based authentication. */
export function accountRoomId(): string | null {
  return typeof document !== 'undefined' &&
    document.documentElement.hasAttribute('data-account-rooms')
    ? new URLSearchParams(window.location.search).get('room')
    : null;
}

// A socket close, a directory poll and the Leave response can all finish the same exit.
let returning = false;
export function returnToDirectory() {
  if (returning) return;
  window.location.replace('/');
  returning = true;
}

/** Background ticks share the current request; login and room changes need fresh data. */
export function createDirectoryRefresh(load: () => Promise<void>) {
  let pending: Promise<void> | undefined;
  function refresh() {
    const request = load().finally(() => {
      if (pending === request) pending = undefined;
    });
    pending = request;
    return request;
  }
  return { refresh, poll: () => pending ?? refresh() };
}
