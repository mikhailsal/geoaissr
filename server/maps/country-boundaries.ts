import { readFileSync } from 'node:fs';
import { pointInRing } from '../../shared/regions.ts';
import type { LatLng } from '../../shared/score.ts';

type Point = [number, number];
type Ring = Point[];
export type CountryPolygon = {
  bbox: [west: number, south: number, east: number, north: number];
  rings: [outer: Ring, ...holes: Ring[]];
};
export type CountryBoundaries = Partial<Record<string, CountryPolygon[]>>;

let boundaries: CountryBoundaries | undefined;

function readBoundaries(): CountryBoundaries {
  const data = readFileSync(new URL('./country-boundaries.data.json.gz', import.meta.url));
  return JSON.parse(new TextDecoder().decode(Bun.gunzipSync(data))) as CountryBoundaries;
}

export function isPinInCountry(pin: LatLng, countryId: string): boolean {
  boundaries ??= readBoundaries();
  const polygons = boundaries[countryId];
  return (
    polygons?.some(({ bbox: [west, south, east, north], rings: [outer, ...holes] }) => {
      const { lng, lat } = pin;
      return (
        lng >= west &&
        lng <= east &&
        lat >= south &&
        lat <= north &&
        pointInRing(lng, lat, outer) &&
        !holes.some((hole) => pointInRing(lng, lat, hole))
      );
    }) ?? false
  );
}
