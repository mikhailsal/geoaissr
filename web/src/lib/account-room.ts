/** Only server-marked room pages use cookie-based authentication. */
export function accountRoomId(): string | null {
  return typeof document !== 'undefined' &&
    document.documentElement?.hasAttribute('data-account-rooms')
    ? new URLSearchParams(window.location.search).get('room')
    : null;
}
