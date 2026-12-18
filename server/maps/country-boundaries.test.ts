import { expect, test } from 'bun:test';
import {
  isPinInBoundaries,
  isPinInCountry,
  mayBeWithinWaterLimit,
  type CountryBoundaries,
  type CountryPolygon,
} from './country-boundaries.ts';

test('country bonus can recognize pins in Singapore without giving points for Malaysia', () => {
  expect(isPinInCountry({ lat: 1.3521, lng: 103.8198 }, 'iso:SG')).toBe(true);
  expect(isPinInCountry({ lat: 1.4927, lng: 103.7414 }, 'iso:SG')).toBe(false);
});

test('country bonus excludes distant offshore guesses and enclaves of another country', () => {
  expect(isPinInCountry({ lat: 43, lng: 6 }, 'FRA')).toBe(true);
  expect(isPinInCountry({ lat: 42, lng: 6 }, 'FRA')).toBe(false);
  const maseru = { lat: -29.31, lng: 27.48 };
  expect(isPinInCountry(maseru, 'LSO')).toBe(true);
  expect(isPinInCountry(maseru, 'ZAF')).toBe(false);
});

test('country bonus preserves the country and territory ids used by different maps', () => {
  const cayenne = { lat: 4.933, lng: -52.332 };
  expect(isPinInCountry(cayenne, 'FRA')).toBe(true);
  expect(isPinInCountry(cayenne, 'iso:GF')).toBe(true);
  expect(isPinInCountry({ lat: 48.8566, lng: 2.3522 }, 'iso:GF')).toBe(false);
});

test('the airports map can award the bonus for the U.S. Minor Outlying Islands', () => {
  const wakeIslandAirport = { lat: 19.2824, lng: 166.6366 };
  expect(isPinInCountry(wakeIslandAirport, 'iso:UM')).toBe(true);
  expect(isPinInCountry(wakeIslandAirport, 'USA')).toBe(false);
});

test('a pin in Isefjord counts for Denmark', () => {
  const pin = { lat: 55.803, lng: 11.839 };
  expect(isPinInCountry(pin, 'DNK')).toBe(true);
  expect(isPinInCountry(pin, 'SWE')).toBe(false);
});

test('water in Øresund counts for its nearer country', () => {
  const swedishSide = { lat: 55.641, lng: 12.938 };
  expect(isPinInCountry(swedishSide, 'SWE')).toBe(true);
  expect(isPinInCountry(swedishSide, 'DNK')).toBe(false);
  const danishSide = { lat: 55.69, lng: 12.65 };
  expect(isPinInCountry(danishSide, 'DNK')).toBe(true);
  expect(isPinInCountry(danishSide, 'SWE')).toBe(false);
});

test('a pin in Lake Michigan or the Rio de la Plata can count for the country', () => {
  expect(isPinInCountry({ lat: 41.92, lng: -87.52 }, 'USA')).toBe(true);
  const river = { lat: -34.94, lng: -56.14 };
  expect(isPinInCountry(river, 'URY')).toBe(true);
  expect(isPinInCountry(river, 'ARG')).toBe(false);
});

test('nearest land uses whole edges and preserves shared territory outlines', () => {
  const west: CountryPolygon = {
    bbox: [-1, -1, 0, 1],
    rings: [
      [
        [-1, -1],
        [0, -1],
        [0, 1],
        [-1, 1],
        [-1, -1],
      ],
    ],
  };
  const data: CountryBoundaries = {
    west: [west],
    alias: [west],
    east: [
      {
        bbox: [0.2, -1, 1, 1],
        rings: [
          [
            [0.2, -1],
            [1, -1],
            [1, 1],
            [0.2, 1],
            [0.2, -1],
          ],
        ],
      },
    ],
  };
  expect(isPinInBoundaries({ lat: 0, lng: 0.05 }, 'west', data)).toBe(true);
  expect(isPinInBoundaries({ lat: 0, lng: 0.05 }, 'alias', data)).toBe(true);
  expect(isPinInBoundaries({ lat: 0, lng: 0.05 }, 'east', data)).toBe(false);
  expect(isPinInBoundaries({ lat: 0, lng: 0.15 }, 'west', data)).toBe(false);
  expect(isPinInBoundaries({ lat: 0, lng: 0.15 }, 'east', data)).toBe(true);
});

test('water in a polygon hole counts only within the distance limit of land', () => {
  const data: CountryBoundaries = {
    island: [
      {
        bbox: [-1, -1, 1, 1],
        rings: [
          [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
            [-1, -1],
          ],
          [
            [-0.3, -0.3],
            [0.3, -0.3],
            [0.3, 0.3],
            [-0.3, 0.3],
            [-0.3, -0.3],
          ],
        ],
      },
    ],
  };
  expect(isPinInBoundaries({ lat: 0, lng: 0.2 }, 'island', data)).toBe(true);
  expect(isPinInBoundaries({ lat: 0, lng: 0 }, 'island', data)).toBe(false);
});

test('the water limit works across the antimeridian', () => {
  const data: CountryBoundaries = {
    island: [
      {
        bbox: [179.5, -1, 179.95, 1],
        rings: [
          [
            [179.5, -1],
            [179.95, -1],
            [179.95, 1],
            [179.5, 1],
            [179.5, -1],
          ],
        ],
      },
    ],
  };
  expect(isPinInBoundaries({ lat: 0, lng: -179.9 }, 'island', data)).toBe(true);
  expect(isPinInBoundaries({ lat: 0, lng: -179.7 }, 'island', data)).toBe(false);
});

test('wide polar polygons prune distant latitudes without excluding poleward arcs', () => {
  const antarctica: CountryPolygon['bbox'] = [-180, -90, 180, -63.21478];
  const north: CountryPolygon['bbox'] = [-180, 63.21478, 180, 90];
  expect(mayBeWithinWaterLimit({ lat: 55.803, lng: 11.839 }, antarctica)).toBe(false);
  expect(mayBeWithinWaterLimit({ lat: -55.803, lng: 11.839 }, north)).toBe(false);
  expect(mayBeWithinWaterLimit({ lat: -63.1, lng: 11.839 }, antarctica)).toBe(true);
  expect(mayBeWithinWaterLimit({ lat: 63.1, lng: 11.839 }, north)).toBe(true);
  expect(mayBeWithinWaterLimit({ lat: -89, lng: 11.839 }, antarctica)).toBe(true);
  expect(mayBeWithinWaterLimit({ lat: 89, lng: 11.839 }, north)).toBe(true);
  expect(mayBeWithinWaterLimit({ lat: 73.9, lng: 0 }, [-60, 60, 60, 60])).toBe(true);
  expect(mayBeWithinWaterLimit({ lat: -73.9, lng: 0 }, [-60, -60, 60, -60])).toBe(true);
});
