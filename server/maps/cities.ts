import type { LatLng } from '../../shared/score.ts';
import rawData from './cities.data.json' with { type: 'json' };
import {
  decodeRing,
  ringsBbox,
  type CitiesDataset,
  type CityCentreRecord,
} from './cities-format.ts';

type LngLat = [number, number];

/** A dense urban area of 500 thousand people or more (GHSL Urban Centre Database). */
export interface UrbanCentre {
  name: string;
  iso: string;
  population: number;
  /** The core city: the largest known place inside the outline. */
  core: LatLng;
  /** Outer rings of the dense area as `[lng, lat]` degrees. */
  rings: LngLat[][];
  bbox: [number, number, number, number];
}

export function decodeCityCentre(record: CityCentreRecord): UrbanCentre {
  const rings = record.rings.map((flat) => decodeRing(flat));
  return {
    name: record.name,
    iso: record.iso,
    population: record.pop,
    core: { lat: record.core[0], lng: record.core[1] },
    rings,
    bbox: ringsBbox(rings),
  };
}

export const URBAN_CENTRES: readonly UrbanCentre[] = (rawData as CitiesDataset).centres.map(
  decodeCityCentre,
);
