import { readFileSync } from 'node:fs';
import { pointInRing } from '../../shared/regions.ts';
import type { LatLng } from '../../shared/score.ts';

type Point = [number, number];
type Ring = Point[];
type Vector = [number, number, number];
export type CountryPolygon = {
  bbox: [west: number, south: number, east: number, north: number];
  rings: [outer: Ring, ...holes: Ring[]];
};
export type CountryBoundaries = Partial<Record<string, CountryPolygon[]>>;

const TO_RAD = Math.PI / 180;
const WATER_LIMIT_RAD = (12 * 1.852) / 6371;
const WATER_LIMIT_DEG = WATER_LIMIT_RAD / TO_RAD;

let boundaries: CountryBoundaries | undefined;

function readBoundaries(): CountryBoundaries {
  const data = readFileSync(new URL('./country-boundaries.data.json.gz', import.meta.url));
  return JSON.parse(new TextDecoder().decode(Bun.gunzipSync(data))) as CountryBoundaries;
}

function containsPin(pin: LatLng, { bbox, rings: [outer, ...holes] }: CountryPolygon): boolean {
  const [west, south, east, north] = bbox;
  const { lng, lat } = pin;
  return (
    lng >= west &&
    lng <= east &&
    lat >= south &&
    lat <= north &&
    pointInRing(lng, lat, outer) &&
    !holes.some((hole) => pointInRing(lng, lat, hole))
  );
}

function toVector(lng: number, lat: number): Vector {
  const phi = lat * TO_RAD;
  const lambda = lng * TO_RAD;
  return [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)];
}

function dot(a: Vector, b: Vector): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vector, b: Vector): Vector {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** Angular distance to the minor great-circle arc between two boundary vertices. */
function distanceToEdge(pin: Vector, a: Vector, b: Vector): number {
  const normal = cross(a, b);
  const length = Math.hypot(...normal);
  if (length > 1e-12 && dot(cross(a, pin), normal) >= 0 && dot(cross(pin, b), normal) >= 0) {
    return Math.asin(Math.min(1, Math.abs(dot(pin, normal)) / length));
  }
  return Math.acos(Math.max(-1, Math.min(1, Math.max(dot(pin, a), dot(pin, b)))));
}

function distanceToRing(pin: Vector, ring: Ring): number {
  const last = ring.at(-1);
  if (!last) return Infinity;
  let previous = toVector(...last);
  let nearest = Infinity;
  for (const point of ring) {
    const next = toVector(...point);
    nearest = Math.min(nearest, distanceToEdge(pin, previous, next));
    previous = next;
  }
  return nearest;
}

/** Reject polygons that cannot meet the water limit, even across the antimeridian. */
export function mayBeWithinWaterLimit(pin: LatLng, bbox: CountryPolygon['bbox']): boolean {
  const [west, south, east, north] = bbox;
  // Minor great-circle arcs within one hemisphere cannot bow toward the equator.
  // Reject distant latitudes even for polygons spanning 180 degrees or more.
  if (
    (north <= 0 && pin.lat > north + WATER_LIMIT_DEG) ||
    (south >= 0 && pin.lat < south - WATER_LIMIT_DEG)
  ) {
    return false;
  }
  const width = east - west;
  if (width >= 180) return true;
  // Great-circle edges can bow poleward outside their vertices' bounding box.
  const cosHalfWidth = Math.cos((width * TO_RAD) / 2);
  const minLat = south < 0 ? Math.atan(Math.tan(south * TO_RAD) / cosHalfWidth) / TO_RAD : south;
  const maxLat = north > 0 ? Math.atan(Math.tan(north * TO_RAD) / cosHalfWidth) / TO_RAD : north;
  if (pin.lat < minLat - WATER_LIMIT_DEG || pin.lat > maxLat + WATER_LIMIT_DEG) return false;
  if (Math.abs(pin.lat) + WATER_LIMIT_DEG >= 90) return true;

  const lngPadding = Math.asin(Math.sin(WATER_LIMIT_RAD) / Math.cos(pin.lat * TO_RAD)) / TO_RAD;
  return [pin.lng, pin.lng - 360, pin.lng + 360].some(
    (lng) => lng >= west - lngPadding && lng <= east + lngPadding,
  );
}

function distanceToBoundaries(pin: LatLng, vector: Vector, polygons: CountryPolygon[]): number {
  let nearest = Infinity;
  for (const polygon of polygons) {
    if (!mayBeWithinWaterLimit(pin, polygon.bbox)) continue;
    for (const ring of polygon.rings) {
      nearest = Math.min(nearest, distanceToRing(vector, ring));
    }
  }
  return nearest;
}

export function isPinInBoundaries(
  pin: LatLng,
  countryId: string,
  data: CountryBoundaries,
): boolean {
  const polygons = data[countryId];
  if (!polygons) return false;
  if (polygons.some((polygon) => containsPin(pin, polygon))) return true;

  const vector = toVector(pin.lng, pin.lat);
  const distance = distanceToBoundaries(pin, vector, polygons);
  if (distance > WATER_LIMIT_RAD) return false;

  // Land claims take precedence over water. Identical boundaries can belong to both a territory
  // and its parent country, so only strictly closer boundaries disqualify the target.
  return !Object.entries(data).some(
    ([id, other]) =>
      id !== countryId &&
      other !== undefined &&
      (other.some((polygon) => containsPin(pin, polygon)) ||
        distanceToBoundaries(pin, vector, other) < distance),
  );
}

export function isPinInCountry(pin: LatLng, countryId: string): boolean {
  boundaries ??= readBoundaries();
  return isPinInBoundaries(pin, countryId, boundaries);
}

type LandClaim = { id: string; polygon: CountryPolygon };
let landIndex: Map<string, LandClaim[]> | undefined;

// Index whole polygons by bounding box, not by vertices: a cell can be entirely inland.
function cell(degrees: number): number {
  return Math.floor(degrees / 2);
}

function indexLand(data: CountryBoundaries): Map<string, LandClaim[]> {
  const index = new Map<string, LandClaim[]>();
  for (const [id, polygons] of Object.entries(data)) {
    for (const polygon of polygons ?? []) {
      const [west, south, east, north] = polygon.bbox;
      const claim = { id, polygon };
      for (let x = cell(west); x <= cell(east); x += 1) {
        for (let y = cell(south); y <= cell(north); y += 1) {
          const key = `${x}:${y}`;
          const bucket = index.get(key);
          if (bucket) bucket.push(claim);
          else index.set(key, [claim]);
        }
      }
    }
  }
  return index;
}

/** Detailed land only. A territory and its parent can both own the same polygon. */
export function landCountryIds(pin: LatLng): ReadonlySet<string> {
  boundaries ??= readBoundaries();
  landIndex ??= indexLand(boundaries);
  const ids = new Set<string>();
  const candidates = landIndex.get(`${cell(pin.lng)}:${cell(pin.lat)}`);
  for (const { id, polygon } of candidates ?? []) {
    if (!ids.has(id) && containsPin(pin, polygon)) ids.add(id);
  }
  return ids;
}

/** Attribute only unambiguous land pins. The stored hit flag, not a new water ruling,
 * determines whether a historic guess was right. Parent/territory overlaps are skipped. */
export function uniquePinCountryId(pin: LatLng): string | null {
  const ids = landCountryIds(pin);
  return ids.size === 1 ? ([...ids][0] ?? null) : null;
}
