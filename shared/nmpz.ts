import { z } from 'zod';

// Street View Static API caps each dimension at 640 pixels. The room uses a widescreen frame.
export const NMPZ_MAX_WIDTH = 640;
export const NMPZ_MAX_HEIGHT = 360;

export interface FrameSize {
  width: number;
  height: number;
}

export interface NmpzFrameView extends FrameSize {
  url: string;
  heading: number;
}

export const nmpzViewportSchema = z.object({
  width: z.number().int().min(1).max(NMPZ_MAX_WIDTH),
  height: z.number().int().min(1).max(NMPZ_MAX_HEIGHT),
});

/** Fit one frame to every participating viewport, without enforcing a floor that would exclude phones. */
export function chooseNmpzFrameSize(viewports: readonly (FrameSize | undefined)[]): FrameSize {
  let units = NMPZ_MAX_WIDTH / 16;
  for (const viewport of viewports) {
    // A tab that has not reported yet gets a conservative default.
    const { width, height } = viewport ?? { width: 320, height: 180 };
    units = Math.min(units, width / 16, height / 9);
  }
  if (units >= 1) return { width: Math.floor(units) * 16, height: Math.floor(units) * 9 };
  // A viewport narrower than 16px or shorter than 9px cannot have an exact 16:9 frame.
  return { width: Math.max(1, Math.floor(units * 16)), height: Math.max(1, Math.floor(units * 9)) };
}
