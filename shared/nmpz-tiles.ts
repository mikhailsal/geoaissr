import { NMPZ_FOV, type FrameSize } from './nmpz.ts';

/** Level, equirectangular test panorama. Heading is the bearing of its centre column. */
export interface LevelPanorama {
  imageWidth: number;
  imageHeight: number;
  heading: number;
}

export interface TileAddress {
  x: number;
  y: number;
}

export interface NmpzTilePlan extends FrameSize {
  zoom: number;
  imageWidth: number;
  imageHeight: number;
  /** Unwrapped horizontal centre, in source pixels at the chosen zoom. */
  centerX: number;
  tiles: TileAddress[];
}

export const TILE_SIDE = 512;
const MAX_ZOOM = 5;
const TAU = 2 * Math.PI;
const HALF_FOV = (NMPZ_FOV / 360) * Math.PI;

/** Inverse perspective projection for pitch zero. Pixel centres, not edges, sample the source. */
export function projectColumn(plan: NmpzTilePlan, x: number) {
  const focal = plan.width / (2 * Math.tan(HALF_FOV));
  const side = x + 0.5 - plan.width / 2;
  const distance = Math.hypot(focal, side);
  return {
    u: plan.centerX + (Math.atan2(side, focal) / TAU) * plan.imageWidth - 0.5,
    v: (y: number) =>
      (0.5 + Math.atan2(y + 0.5 - plan.height / 2, distance) / Math.PI) * plan.imageHeight - 0.5,
  };
}

/** Each column spans a continuous latitude range. Include bilinear neighbours across the seam
 * and wrap at the last real pixel, not the padded edge of the last tile. */
function visibleTiles(plan: NmpzTilePlan): TileAddress[] {
  const addresses = new Map<number, TileAddress>();
  const stride = Math.ceil(plan.imageWidth / TILE_SIDE);
  for (let column = 0; column < plan.width; column++) {
    const { u, v } = projectColumn(plan, column);
    const top = Math.floor(v(0) / TILE_SIDE);
    const bottom = Math.floor((Math.floor(v(plan.height - 1)) + 1) / TILE_SIDE);
    for (const pixel of [Math.floor(u), Math.floor(u) + 1]) {
      const x = Math.floor(((pixel + plan.imageWidth) % plan.imageWidth) / TILE_SIDE);
      for (let y = top; y <= bottom; y++) addresses.set(y * stride + x, { x, y });
    }
  }
  return [...addresses.values()];
}

/** Called once during round preparation. Never choose a level from the local CSS size or DPR. */
export function planNmpzTiles(
  bounds: FrameSize,
  heading: number,
  source: LevelPanorama,
): NmpzTilePlan | undefined {
  const nativeSpan = (source.imageWidth * NMPZ_FOV) / 360;
  const units = Math.floor(Math.min(bounds.width / 16, bounds.height / 9, nativeSpan / 16));
  if (units < 1) return undefined;
  const width = units * 16;
  // Use the coarsest level providing at least one source column per output column on average.
  // Zoom zero is a padded thumbnail, not a full tiled level.
  let zoom = MAX_ZOOM;
  while (zoom > 1 && nativeSpan / 2 ** (MAX_ZOOM - zoom + 1) >= width) zoom--;
  const scale = 2 ** (MAX_ZOOM - zoom);
  const imageWidth = Math.ceil(source.imageWidth / scale);
  const turn = (heading - source.heading + 180) / 360;
  const plan: NmpzTilePlan = {
    width,
    height: units * 9,
    zoom,
    imageWidth,
    imageHeight: Math.ceil(source.imageHeight / scale),
    centerX: (turn - Math.floor(turn)) * imageWidth,
    tiles: [],
  };
  plan.tiles = visibleTiles(plan);
  return plan;
}
