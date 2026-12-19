import { NMPZ_FOV, type FrameSize } from './nmpz.ts';

/** Equirectangular Street View metadata. Heading is the bearing of its centre column. */
export interface LevelPanorama {
  imageWidth: number;
  imageHeight: number;
  heading: number;
  tilt?: number;
  roll?: number;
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
  crop: FrameSize & { left: number; top: number };
  tilt: number;
  roll: number;
  ticket?: string;
  credits?: { copyright: string; reportProblemLink: string };
}

export const TILE_SIDE = 512;
const MAX_ZOOM = 5;
const TAU = 2 * Math.PI;
const HALF_FOV = (NMPZ_FOV / 360) * Math.PI;

/** Inverse perspective projection for pitch zero. Pixel centres, not edges, sample the source. */
export function projectColumn(plan: NmpzTilePlan, x: number) {
  const focal = plan.width / (2 * Math.tan(HALF_FOV));
  const side = x + 0.5 - plan.width / 2;
  const middle = (plan.height - 1) / 2;
  const distance = Math.hypot(focal, side);
  const px = plan.imageWidth / TAU;
  if (plan.tilt === 90 && plan.roll === 0) {
    const u = plan.centerX + Math.atan2(side, focal) * px - 0.5;
    return {
      u,
      longitude: (_y: number) => u,
      v: (y: number) => (0.5 + Math.atan2(y - middle, distance) / Math.PI) * plan.imageHeight - 0.5,
    };
  }
  // A ray in camera space points right, down, forward. Rotate into the panorama's
  // compass frame, then undo the levelling rotation (tilt measured from the south pole).
  const theta = (plan.centerX / plan.imageWidth - 0.5) * TAU;
  const c = Math.cos(theta),
    s = Math.sin(theta);
  const tilt = ((90 - plan.tilt) * TAU) / 360;
  const roll = (plan.roll * TAU) / 360;
  const ct = Math.cos(tilt),
    st = Math.sin(tilt),
    cr = Math.cos(roll),
    sr = Math.sin(roll);
  const right = side * c + focal * s,
    forward = focal * c - side * s;
  function longitude(y: number) {
    const down = y - middle;
    const rx = right * cr + (down * ct + forward * st) * sr;
    const rz = forward * ct - down * st;
    // Keep longitudes continuous about the camera even across the panorama seam.
    return plan.centerX + Math.atan2(rx * c - rz * s, rz * c + rx * s) * px - 0.5;
  }
  function v(y: number) {
    const down = y - middle;
    const ry = (down * ct + forward * st) * cr - right * sr;
    return (
      (0.5 + Math.asin(ry / Math.sqrt(distance * distance + down * down)) / Math.PI) *
        plan.imageHeight -
      0.5
    );
  }
  return { u: longitude(middle), longitude, v };
}

/** A rotated column can cross multiple tile boundaries. Split at changes of both
 * tile axes to avoid requesting the empty corners of its bounding rectangle. */
function visibleTiles(plan: NmpzTilePlan): TileAddress[] {
  const addresses = new Map<number, TileAddress>();
  const stride = Math.ceil(plan.imageWidth / TILE_SIDE);
  let left = Infinity,
    right = -Infinity,
    top = Infinity,
    bottom = -Infinity;
  const wrap = (x: number) => (x + plan.imageWidth) % plan.imageWidth;
  for (let column = 0; column < plan.width; column++) {
    const { longitude, v } = projectColumn(plan, column);
    // For the supported camera inclinations, longitude is monotone and v increases.
    function span(first: number, last: number) {
      const a = longitude(first),
        b = longitude(last);
      const x0 = Math.floor(Math.min(a, b)),
        x1 = Math.floor(Math.max(a, b)) + 1;
      const y0 = Math.floor(v(first)),
        y1 = Math.floor(v(last)) + 1;
      const start = Math.floor(y0 / TILE_SIDE),
        end = Math.floor(y1 / TILE_SIDE);
      if (
        first < last &&
        start !== end &&
        Math.floor(wrap(x0) / TILE_SIDE) !== Math.floor(wrap(x1) / TILE_SIDE)
      ) {
        const mid = Math.floor((first + last) / 2);
        span(first, mid);
        span(mid + 1, last);
        return;
      }
      left = Math.min(left, x0);
      right = Math.max(right, x1);
      top = Math.min(top, y0);
      bottom = Math.max(bottom, y1);
      for (let pixel = x0; pixel <= x1;) {
        const local = wrap(pixel);
        const x = Math.floor(local / TILE_SIDE);
        for (let y = start; y <= end; y++) addresses.set(y * stride + x, { x, y });
        pixel += Math.min((x + 1) * TILE_SIDE, plan.imageWidth) - local;
      }
    }
    span(0, plan.height - 1);
  }
  plan.crop = { left, top, width: right - left + 1, height: bottom - top + 1 };
  return [...addresses.values()];
}

/** Called once during round preparation. Never choose a level from the local CSS size or DPR. */
export function planNmpzTiles(
  bounds: FrameSize,
  heading: number,
  source: LevelPanorama,
): NmpzTilePlan | undefined {
  const tilt = source.tilt ?? 90;
  const roll = (((source.roll ?? 0) + 540) % 360) - 180;
  // Extreme inclinations can bring a pole into view. Fall back rather than wrap in latitude.
  if (Math.abs(tilt - 90) > 30 || Math.abs(roll) > 30) return undefined;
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
    crop: { left: 0, top: 0, width: 0, height: 0 },
    tilt,
    roll,
  };
  plan.tiles = visibleTiles(plan);
  return plan;
}
