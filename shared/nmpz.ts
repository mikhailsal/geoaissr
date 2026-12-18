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

/** Fit the frame to usable viewport reports; smaller windows can downscale it locally. */
export function chooseNmpzFrameSize(viewports: readonly (FrameSize | undefined)[]): FrameSize {
  let units = NMPZ_MAX_WIDTH / 16;
  for (const viewport of viewports) {
    // A tab that has not reported yet gets a conservative default.
    const { width, height } =
      viewport && viewport.width >= 160 && viewport.height >= 90
        ? viewport
        : { width: 320, height: 180 };
    units = Math.min(units, width / 16, height / 9);
  }
  return { width: Math.floor(units) * 16, height: Math.floor(units) * 9 };
}
