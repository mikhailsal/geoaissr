import { expect, test } from 'bun:test';
import { findCountryAtPoint, getWeightedCountriesForRegion } from '../../shared/regions.ts';
import { calculateRoundScore, haversineDistanceKm, type LatLng } from '../../shared/score.ts';
import { createDefaultSettings } from '../../shared/storage-schemas.ts';
import { createPinScorer } from '../engine/pin-scoring.ts';
import type { RoundTarget } from '../engine/types.ts';
import { landCountryIds, uniquePinCountryId } from '../maps/country-boundaries.ts';
import { settlementSource, type SourceGroup } from '../maps/sources.ts';
import {
  createRecentPlaces,
  polygonRoll,
  sourceRoll,
  townRoll,
  type RollContext,
} from './rolls.ts';

const tsabong = { lat: -26.13, lng: 22.51 };
const gaborone = { lat: -24.65, lng: 25.91 };
const pretoria = { lat: -25.75, lng: 28.19 };

function context(fix: LatLng, overrides: Partial<RollContext> = {}): RollContext {
  return {
    map: 'standard',
    region: 'world',
    exclude: new Set(),
    recent: createRecentPlaces(),
    rng: () => 0,
    find: () => Promise.resolve({ ...fix, panoId: 'border', year: 2020 }),
    ...overrides,
  };
}

function land(ctx: RollContext, ...ids: string[]) {
  const all = getWeightedCountriesForRegion('world');
  // Zero RNG chooses the first country. Only the metadata response is relevant here.
  const countries = ids.flatMap((id) => all.filter((entry) => entry.country.id === id));
  return polygonRoll(ctx, countries, 5000)();
}

function place(ctx: RollContext, iso: string, centre: LatLng) {
  const source = settlementSource(
    { ...centre, iso, population: 500000, capital: false, district: false, elevation: 0 },
    'town',
  );
  const group: SourceGroup = { iso, weight: 1, sources: [source] };
  return sourceRoll(ctx, [group])();
}

function expectBonus(target: RoundTarget, inside: LatLng, outside: LatLng) {
  const settings = {
    ...createDefaultSettings(),
    countryBonusEnabled: true,
    countryMultiplier: 1.3,
    countryScoreCap: 4000,
  };
  const diagonal = 3000;
  const score = createPinScorer(target, diagonal, 1, settings);
  for (const pin of [inside, outside]) {
    const base = calculateRoundScore(haversineDistanceKm(target, pin), diagonal);
    const bonus = Math.round(base * settings.countryMultiplier) - base;
    expect(base).toBeGreaterThan(300);
    expect(base + bonus).toBeLessThan(settings.countryScoreCap - 100);
    const result = score(pin);
    expect(result.countryBonusPoints).toBe(pin === inside ? bonus : undefined);
    expect(result.roundScore).toBe(base + (pin === inside ? bonus : 0));
  }
}

function estonia(rng: () => number) {
  const probes: LatLng[] = [];
  const ctx: RollContext = {
    map: 'retro',
    region: 'country:EST',
    exclude: new Set(),
    recent: createRecentPlaces(),
    rng,
    find: (pos) => {
      probes.push(pos);
      return Promise.resolve({ ...pos, panoId: 'at-probe', year: 2009 });
    },
  };
  return { ctx, probes, countries: getWeightedCountriesForRegion(ctx.region) };
}

test('a coarse Estonia sample in Latvia is redrawn before the single land lookup', async () => {
  // Country draw, then two (longitude, latitude) pairs in the Estonian bounding box.
  const draws = [0, 0.7, 0.01, 0.5, 0.5];
  const { ctx, probes, countries } = estonia(() => draws.shift() ?? 0);
  const first = { lat: 57.49636, lng: 26.6944 };
  expect(findCountryAtPoint(first)?.id).toBe('EST');
  expect(uniquePinCountryId(first)).toBe('LVA');
  const hit = await polygonRoll(ctx, countries, 5000)();
  expect(hit?.target.countryId).toBe('EST');
  expect(probes.map(uniquePinCountryId)).toEqual(['EST']);
});

test('a border town redraws inside the same settlement before its single lookup', async () => {
  // Narva's centre is on the Russian side of the detailed outline. Redraw west of it.
  const narva = { lat: 59.377, lng: 28.19 };
  expect(uniquePinCountryId(narva)).toBe('RUS');
  const draws = [0, 0, 0, 0, 0.64, 0.75];
  const { ctx, probes, countries } = estonia(() => draws.shift() ?? 0);
  const key = `town:${narva.lat},${narva.lng}`;
  ctx.recent.has = (place) => place !== key;
  const hit = await townRoll(ctx, countries, { landRadiusM: 5000 })();
  expect(hit?.placeKey).toBe(key);
  expect(probes.map(uniquePinCountryId)).toEqual(['EST']);
});

test('repeated foreign samples still spend one lookup and reject the identical foreign fix', async () => {
  let draws = 0;
  const { ctx, probes, countries } = estonia(() => {
    if (++draws > 100) throw new Error('Unbounded redraw');
    return draws % 2 === 0 ? 0.7 : 0.01;
  });
  expect(await polygonRoll(ctx, countries, 5000)()).toBeNull();
  expect(probes.map(uniquePinCountryId)).toEqual(['LVA']);
  expect(draws).toBeGreaterThan(3);
});

test('the synthetic A20 panorama uses Botswana for both the result label and the bonus', async () => {
  expect(findCountryAtPoint(tsabong)?.id).toBe('ZAF');
  const hit = await land(context(tsabong), 'ZAF', 'BWA');
  if (!hit) throw new Error('Expected a Botswana round');
  expect(hit.target).toMatchObject({ ...tsabong, countryId: 'BWA', countryName: 'Botswana' });
  expectBonus(hit.target, gaborone, pretoria);
});

test('a land snap outside the allowed list or region cannot inherit the picked country', async () => {
  expect(await land(context(tsabong), 'ZAF')).toBeNull();
  expect(await land(context(tsabong, { region: 'country:ZAF' }), 'ZAF', 'BWA')).toBeNull();
});

test('a place probe across the A20 border follows the fix unless Botswana is excluded', async () => {
  const centre = { lat: -26.212, lng: 22.51 };
  const fix = { lat: -26.208, lng: 22.51 };
  expect(uniquePinCountryId(centre)).toBe('ZAF');
  const hit = await place(context(fix), 'ZA', centre);
  if (!hit) throw new Error('Expected a Botswana round');
  expect(hit.target).toMatchObject({ ...fix, countryId: 'BWA', countryName: 'Botswana' });
  expectBonus(hit.target, gaborone, pretoria);
  expect(await place(context(fix, { exclude: new Set(['BWA']) }), 'ZA', centre)).toBeNull();
  expect(await place(context(fix, { region: 'country:ZAF' }), 'ZA', centre)).toBeNull();
});

test('labels and bonuses follow both directions across the Alberta–Montana border', async () => {
  // The detailed archive puts this segment at 48.99262°, not exactly 49°.
  const north = { lat: 48.996, lng: -111 };
  const south = { lat: 48.99, lng: -111 };
  expect(uniquePinCountryId(north)).toBe('CAN');
  expect(uniquePinCountryId(south)).toBe('USA');
  const calgary = { lat: 51.05, lng: -114.07 };
  const greatFalls = { lat: 47.5, lng: -111.3 };
  const canada = await place(context(north), 'US', south);
  const usa = await place(context(south), 'CA', north);
  if (!canada || !usa) throw new Error('Expected both countries');
  expect(canada.target).toMatchObject({ countryId: 'CAN', countryName: 'Canada' });
  expect(usa.target).toMatchObject({ countryId: 'USA', countryName: 'United States of America' });
  expectBonus(canada.target, calgary, greatFalls);
  expectBonus(usa.target, greatFalls, calgary);
});

test('overlapping claims keep the map-specific id, not the first indexed polygon', async () => {
  const cayenne = { lat: 4.933, lng: -52.332 };
  expect(landCountryIds(cayenne)).toEqual(new Set(['FRA', 'iso:GF']));
  expect(uniquePinCountryId(cayenne)).toBeNull();
  expect((await land(context(cayenne), 'FRA'))?.target.countryId).toBe('FRA');
  expect((await place(context(cayenne), 'GF', cayenne))?.target.countryId).toBe('iso:GF');
  expect(await place(context(cayenne), 'BR', cayenne)).toBeNull();
});

test('unlisted land uses its ISO id; open water retains the prior map fallback', async () => {
  const singapore = { lat: 1.3521, lng: 103.8198 };
  expect((await place(context(singapore), 'MY', singapore))?.target.countryId).toBe('iso:SG');
  expect(await land(context(singapore), 'MYS')).toBeNull();
  const ocean = { lat: 0, lng: 0 };
  expect(landCountryIds(ocean).size).toBe(0);
  expect((await place(context(ocean), 'GH', ocean))?.target.countryId).toBe('GHA');
  expect((await land(context(ocean), 'GHA'))?.target.countryId).toBe('GHA');
});
