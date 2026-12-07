import { expect, test } from 'bun:test';
import type { MetadataClient } from '../server/location/metadata.ts';
import { seededRng } from '../server/maps/rng.ts';
import type { RoundSource } from '../server/maps/sources.ts';
import { haversineDistanceKm, type LatLng } from '../shared/score.ts';
import { TILE_SIZE, pixelCentre, tileOf, type TileId } from './lib/coverage-tiles.ts';
import {
  BARE_CHECK_LOOKUPS,
  FIRST_LOOKUPS,
  MAX_LOOKUPS,
  collectPlaces,
  countLinePixels,
  measurePlace,
  pickScanPlaces,
  scanPlaces,
} from './scan-places.ts';

/** A place of 5 km around a centre, like an airport; its probe is the centre itself. */
function place(key: string, centre: LatLng): RoundSource {
  return {
    placeKey: key,
    iso: 'EE',
    centre,
    reachKm: 5,
    weight: 1,
    snapRadiusM: 600,
    probe: () => centre,
    accepts: (pano) => haversineDistanceKm(centre, pano) <= 5,
  };
}

/** A metadata double that finds a panorama at the probe when `hit(n)` says so for lookup n. */
function findWhen(hit: (n: number) => boolean): MetadataClient['find'] {
  let n = 0;
  return (pos) => {
    n += 1;
    return Promise.resolve(
      hit(n) ? { panoId: `p${n}`, lat: pos.lat, lng: pos.lng, year: 2020 } : null,
    );
  };
}

const TALLINN = { lat: 59.437, lng: 24.745 };
const TARTU = { lat: 58.378, lng: 26.729 };

// Value: protects=a place gets as many lookups as its answer needs: a short check without lines,
// 24 lookups for lines without a panorama, one batch for a covered place, 96 near the bar;
// fails_when=places with user photos only stay on the map after a lucky lookup, or every place
// costs 96 lookups and the scan runs for hours; why_new=the scan is new; seam=none;
// no_claim=what Google answers (metadata double).
test('a place is measured until its answer is clear', async () => {
  const airport = place('airport:a', TALLINN);
  const rng = seededRng(1);
  expect(
    await measurePlace(
      airport,
      false,
      findWhen(() => false),
      rng,
    ),
  ).toEqual({
    lookups: BARE_CHECK_LOOKUPS,
    found: 0,
  });
  expect(
    await measurePlace(
      airport,
      true,
      findWhen(() => false),
      rng,
    ),
  ).toEqual({
    lookups: FIRST_LOOKUPS,
    found: 0,
  });
  expect(
    await measurePlace(
      airport,
      true,
      findWhen(() => true),
      rng,
    ),
  ).toEqual({
    lookups: 12,
    found: 12,
  });
  expect(
    await measurePlace(
      airport,
      true,
      findWhen((n) => n % 40 === 5),
      rng,
    ),
  ).toEqual({
    lookups: MAX_LOOKUPS,
    found: 3,
  });
  // A place the tiles showed bare that still found a panorama gets the full measure.
  expect(
    await measurePlace(
      airport,
      false,
      findWhen((n) => n === 1),
      rng,
    ),
  ).toEqual({
    lookups: MAX_LOOKUPS,
    found: 1,
  });
});

/** Tiles where the pixel nearest to each listed point is a street line. */
function tilesWithLinesAt(points: readonly LatLng[]): (tile: TileId) => Promise<{
  lines: number[];
  others: number;
}> {
  return (tile) => {
    const lines = points
      .filter((p) => {
        const t = tileOf(p, tile.z);
        return t.x === tile.x && t.y === tile.y;
      })
      .map((p) => {
        let best = 0;
        let bestKm = Infinity;
        for (let i = 0; i < TILE_SIZE * TILE_SIZE; i += 1) {
          const km = haversineDistanceKm(pixelCentre(tile, i), p);
          if (km < bestKm) [best, bestKm] = [i, km];
        }
        return best;
      });
    return Promise.resolve({ lines, others: 3 });
  };
}

// Value: protects=a line pixel counts for the place it falls in and for no other, and a place
// without lines gets only the short check; fails_when=the lines of a city are credited to an
// airport 150 km away, or the line count never reaches the lookups; why_new=the scan is new;
// seam=none; no_claim=Google's tiles (tile double).
test('line pixels count for the place they fall in', async () => {
  const places = [place('airport:tallinn', TALLINN), place('airport:tartu', TARTU)];
  const readTile = tilesWithLinesAt([TALLINN, { lat: 59.45, lng: 24.76 }]);
  const { pixels, totals } = await countLinePixels({ places, zoom: 10, readTile });
  expect(pixels.get('airport:tallinn')).toBe(2);
  expect(pixels.get('airport:tartu')).toBe(0);
  expect(totals.linePixels).toBe(2);
  const { stats } = await scanPlaces({
    places,
    zoom: 10,
    readTile,
    find: findWhen(() => true),
    rng: seededRng(2),
  });
  // Tartu has no lines: its short check found panoramas, so it got a batch more.
  expect(stats).toEqual({ 'airport:tallinn': [12, 12, 2], 'airport:tartu': [14, 14, 0] });
});

// Value: protects=a restyled coverage layer stops the scan instead of writing every place as
// bare; fails_when=Google changes the line colour and the next scan empties the point maps;
// why_new=the scan is new; seam=none; no_claim=the colours Google uses (tile double).
test('the scan stops when the tiles draw no line of the expected colour', async () => {
  const err = await scanPlaces({
    places: [place('airport:tallinn', TALLINN)],
    zoom: 10,
    readTile: () => Promise.resolve({ lines: [], others: 500 }),
    find: findWhen(() => true),
    rng: seededRng(3),
  }).then(
    () => null,
    (e: unknown) => e,
  );
  expect(String(err)).toContain('changed its style');
});

// Value: protects=a scan of some places cannot replace the tracked dataset, and the megacities
// are measured once with the cities; fails_when=`--iso PK` without its own --out empties every
// other country of the point maps; why_new=the scan is new; seam=none; no_claim=the file write.
test('a partial place scan needs its own output file', () => {
  expect(pickScanPlaces({}).maps).toContain('airports');
  expect(() => pickScanPlaces({ iso: 'PK' })).toThrow('--out');
  expect(() =>
    pickScanPlaces({ map: 'capitals', out: 'server/maps/place-coverage.data.json' }),
  ).toThrow('--out');
  expect(() => pickScanPlaces({ map: 'moon', out: '/tmp/x.json' })).toThrow('no such map');
  const cities = collectPlaces(['cities']).length;
  expect(collectPlaces(['cities', 'megacities']).length).toBe(cities);
  expect(collectPlaces(['capitals'], new Set(['EE'])).map((s) => s.iso)).toEqual(['EE']);
});
