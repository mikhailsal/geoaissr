import { NMPZ_MAX_HEIGHT, NMPZ_MAX_WIDTH, type FrameSize } from '$shared/nmpz';

/** Only send the usable capacity; dimensions above the Static API cap do not affect the room. */
export function viewportInDevicePixels(): FrameSize {
  const dpr = window.devicePixelRatio || 1;
  return {
    width: Math.max(1, Math.min(NMPZ_MAX_WIDTH, Math.floor(window.innerWidth * dpr))),
    height: Math.max(1, Math.min(NMPZ_MAX_HEIGHT, Math.floor(window.innerHeight * dpr))),
  };
}

// The account-room upgrade can seat the player before the first WebSocket message.
export function socketUrl(protocol: 'ws:' | 'wss:', room: string | null): URL {
  const url = new URL(`${protocol}//${window.location.host}/ws`);
  const { width, height } = viewportInDevicePixels();
  url.searchParams.set('vw', String(width));
  url.searchParams.set('vh', String(height));
  if (room) url.searchParams.set('room', room);
  return url;
}
