import { accountText, shellText } from '../i18n/shell';
import { api, RequestError, withSessionLock, type Account } from './api';

export type EndSession = (
  profileId: string,
  action: 'logout' | 'logout-all' | 'password',
  body?: Record<string, unknown>,
) => Promise<void>;

// A new ticket, an expired session or a logout invalidates both queued input and
// in-flight Set-Cookie headers. A burst gets one trailing request, never a timer.
export function createSessionActivity(expired: () => void) {
  let current: AbortController | undefined;
  let sending = false;
  let pending = false;
  let ending = false;

  function stop() {
    current?.abort();
    current = undefined;
    sending = false;
    pending = false;
    ending = false;
  }
  function start() {
    stop();
    current = new AbortController();
  }
  async function renew() {
    if (!current || ending) return;
    if (sending) {
      pending = true;
      return;
    }
    sending = true;
    const { signal } = current;
    try {
      await withSessionLock(signal, () => api('account/activity', {}, signal));
    } catch (error) {
      if (!signal.aborted && error instanceof RequestError && error.status === 401) expired();
      // A transient failure is not a logout. Retry only on qualifying input.
    } finally {
      if (!signal.aborted) drain();
    }
  }
  function drain() {
    sending = false;
    if (!pending) return;
    pending = false;
    void renew();
  }
  const endSession: EndSession = async (profileId, action, body = {}) => {
    if (!current || ending) return;
    start();
    ending = true;
    const { signal } = current;
    try {
      await withSessionLock(signal, async () => {
        // Another tab may have switched the shared cookie since the last poll.
        const { account } = await api<{ account: Account | null }>('account/me', undefined, signal);
        if (account?.profileId !== profileId) {
          throw new RequestError(409, accountText.changed);
        }
        const result = await api<{ ok: boolean }>(`account/${action}`, body, signal);
        if (!result.ok) throw new RequestError(500, shellText.sessionFailed);
      });
      if (!signal.aborted) location.replace('/');
    } catch (error) {
      if (!signal.aborted) ending = false;
      throw error;
    }
  };
  return { start, stop, renew, endSession };
}

/** Capture before game controls stop propagation or cancel the click following a tap. */
export function listenForInput(renew: () => Promise<void>) {
  let touch: Touch | undefined;
  function input(event: MouseEvent | KeyboardEvent | TouchEvent) {
    if (!event.isTrusted || document.hidden) return;
    if (event instanceof KeyboardEvent && event.repeat) return;
    // Keyboard activation already counted at keydown; avoid counting held Enter again.
    if (event instanceof MouseEvent && event.detail === 0) return;
    if (event instanceof PointerEvent && event.pointerType === 'touch') return;
    void renew();
  }
  function begin(event: TouchEvent) {
    touch = event.touches.length === 1 ? event.touches[0] : undefined;
  }
  function tap(event: TouchEvent) {
    const start = touch;
    touch = undefined;
    const end = event.changedTouches[0];
    if (!start || !end || start.identifier !== end.identifier) return;
    if (Math.hypot(start.clientX - end.clientX, start.clientY - end.clientY) <= 10) input(event);
  }
  window.addEventListener('click', input, true);
  window.addEventListener('keydown', input, true);
  window.addEventListener('touchstart', begin, { capture: true, passive: true });
  window.addEventListener('touchend', tap, { capture: true, passive: true });
  return () => {
    window.removeEventListener('click', input, true);
    window.removeEventListener('keydown', input, true);
    window.removeEventListener('touchstart', begin, true);
    window.removeEventListener('touchend', tap, true);
  };
}
