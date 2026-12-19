import { z } from 'zod';
import type { NmpzTilePlan } from './nmpz-tiles.ts';

// Street View Static API caps each dimension at 640 pixels. The room uses a widescreen frame.
export const NMPZ_MAX_WIDTH = 640;
export const NMPZ_MAX_HEIGHT = 360;
export const NMPZ_VIEWPORT_LIMIT = 8192;
export const NMPZ_FOV = 90;
export const NMPZ_PITCH = 0;
// Maps JS Street View uses zoom 1 for a 90° horizontal field of view.
export const NMPZ_STREET_VIEW_ZOOM = 1;

export interface FrameSize {
  width: number;
  height: number;
}

export interface NmpzFrameView extends FrameSize {
  url: string;
  heading: number;
  /** Opaque panorama ID for the high-resolution human view; absent for synthetic frames. */
  panoramaId?: string;
  /** Shared physical-pixel bounds for the human view, frozen for this round. */
  displaySize?: FrameSize;
  hdUnavailable?: boolean;
  /** The same source geometry and render buffer for all human players. */
  tilePlan?: NmpzTilePlan;
}

export const nmpzViewportSchema = z.object({
  width: z.number().int().min(1).max(NMPZ_VIEWPORT_LIMIT),
  height: z.number().int().min(1).max(NMPZ_VIEWPORT_LIMIT),
});

/** Bound both dimensions by every connected player's report, even if one window is tiny. */
export function chooseNmpzDisplaySize(viewports: readonly (FrameSize | undefined)[]): FrameSize {
  const reports = (viewports.length ? viewports : [undefined]).map(
    (v) => v ?? { width: 320, height: 180 },
  );
  return {
    width: Math.min(...reports.map((v) => v.width)),
    height: Math.min(...reports.map((v) => v.height)),
  };
}

/** Fit the Static API image to usable viewport reports. Kept separate from the human display cap. */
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
