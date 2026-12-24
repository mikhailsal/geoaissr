import { NMPZ_VIEWPORT_LIMIT, type FrameSize, type NmpzFrameView } from '$shared/nmpz';

/** Report device pixels, not CSS pixels; this limit is independent of the bot JPEG. */
export function viewportInDevicePixels(): FrameSize {
  const dpr = window.devicePixelRatio || 1;
  return {
    width: Math.max(1, Math.min(NMPZ_VIEWPORT_LIMIT, Math.floor(window.innerWidth * dpr))),
    height: Math.max(1, Math.min(NMPZ_VIEWPORT_LIMIT, Math.floor(window.innerHeight * dpr))),
  };
}

// The account-room upgrade can seat the player before the first WebSocket message.
export function socketUrl(protocol: 'ws:' | 'wss:', room: string | null): URL {
  const url = new URL(`${protocol}//${window.location.host}/ws`);
  // Standalone players send the viewport in a ping only after admission.
  if (!room) return url;
  const { width, height } = viewportInDevicePixels();
  url.searchParams.set('vw', String(width));
  url.searchParams.set('vh', String(height));
  url.searchParams.set('room', room);
  return url;
}

/** The canvas or JPEG already has a fixed resolution. Only scale the presentation. */
export function fitNmpzWidth(size: FrameSize): string {
  return `min(100%, ${(size.width / size.height) * 100}dvh)`;
}

/** Legacy SDK views, unlike fixed buffers, must not request more detail on a larger screen. */
export function nmpzDisplayWidth(
  frame: Pick<NmpzFrameView, 'width' | 'height' | 'displaySize'>,
  dpr: number,
): string {
  const { displaySize = frame } = frame;
  const ratio = frame.width / frame.height;
  const maxPhysicalWidth = Math.min(displaySize.width, displaySize.height * ratio);
  return `min(100%, ${ratio * 100}dvh, ${maxPhysicalWidth / dpr}px)`;
}
