import { NMPZ_MAX_HEIGHT, NMPZ_MAX_WIDTH, type FrameSize } from '$shared/nmpz';

/** Only send the usable capacity; dimensions above the Static API cap do not affect the room. */
export function viewportInDevicePixels(): FrameSize {
  const dpr = window.devicePixelRatio || 1;
  return {
    width: Math.max(1, Math.min(NMPZ_MAX_WIDTH, Math.floor(window.innerWidth * dpr))),
    height: Math.max(1, Math.min(NMPZ_MAX_HEIGHT, Math.floor(window.innerHeight * dpr))),
  };
}
