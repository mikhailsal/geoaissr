/** Only server-marked room pages use cookie-based authentication. */
export function accountRoomId(): string | null {
  return typeof document !== 'undefined' &&
    document.documentElement.hasAttribute('data-account-rooms')
    ? new URLSearchParams(window.location.search).get('room')
    : null;
}

// Bind this history entry to the identity shown in the tab, not a possibly
// replaced shared cookie. Fresh room links have their own unbound entries.
export function bindRoomProfile(profileId: string) {
  if (!accountRoomId()) return;
  history.replaceState({ ...(history.state as object | null), pendingRoomProfile: profileId }, '');
}

export function clearRoomProfile(url: URL | string) {
  const state = { ...(history.state as { pendingRoomProfile?: string } | null) };
  delete state.pendingRoomProfile;
  history.replaceState(Object.keys(state).length ? state : null, '', url);
}

// A socket close, a directory poll and the Leave response can all finish the same exit.
let returning = false;
export function returnToDirectory() {
  if (returning) return;
  // Session revocation can interrupt a language reload. Keep unrelated history
  // keys, but remove the profile binding and the entire room URL before reloading.
  clearRoomProfile('/');
  window.location.reload();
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
