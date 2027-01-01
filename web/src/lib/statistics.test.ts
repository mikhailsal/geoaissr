import { expect, test } from 'bun:test';
import type { ArchivedAnswer } from '../../../shared/storage-schemas';
import { archivedCountryBonusPoints, formatStatsMode } from './statistics';

const answer: ArchivedAnswer = {
  id: 'player',
  lat: 48,
  lng: 2,
  distanceKm: 350,
  roundScore: 4500,
  correctCountry: true,
};

test('archived country bonuses use the awarded score and the saved region', () => {
  expect(archivedCountryBonusPoints(answer, false, 'world')).toBe(546);
  expect(archivedCountryBonusPoints({ ...answer, roundScore: 3374 }, false, 'europe')).toBe(562);
});

test('recorded bonus values take priority and insufficient evidence yields no bonus', () => {
  expect(archivedCountryBonusPoints({ ...answer, countryBonusPoints: 500 }, false, 'world')).toBe(
    500,
  );
  expect(archivedCountryBonusPoints({ ...answer, countryBonusPoints: 0 }, false, 'world')).toBe(0);
  expect(
    archivedCountryBonusPoints({ ...answer, correctCountry: false }, false, 'world'),
  ).toBeUndefined();
  expect(
    archivedCountryBonusPoints({ ...answer, correctCountry: undefined }, false, 'world'),
  ).toBeUndefined();
  expect(
    archivedCountryBonusPoints({ ...answer, distanceKm: null }, false, 'world'),
  ).toBeUndefined();
  expect(
    archivedCountryBonusPoints({ ...answer, roundScore: 3954 }, false, 'world'),
  ).toBeUndefined();
  expect(archivedCountryBonusPoints(answer, true, 'world')).toBeUndefined();
  expect(archivedCountryBonusPoints({ ...answer, countryBonusPoints: 500 }, true, 'world')).toBe(
    500,
  );
  expect(archivedCountryBonusPoints({ ...answer, countryBonusPoints: 0 }, true, 'world')).toBe(0);
  expect(archivedCountryBonusPoints(answer, false, 'country:ZZZ')).toBeUndefined();
});

test('mixed archives omit unknown Blink movement but retain known details', () => {
  const game = { map: 'cities', region: 'world', moveEnabled: false, blinkSeconds: 3 } as const;
  const cameraModes: ('nmpz' | 'blink')[] = ['nmpz', 'blink'];
  expect(formatStatsMode({ ...game, cameraModes })).toBe('Cities · In order: NMPZ, Blink · 3 s');
  expect(formatStatsMode({ ...game, cameraModes, blinkMoveEnabled: true })).toBe(
    'Cities · In order: NMPZ, Blink · 3 s · Moving',
  );
});

test('camera labels describe the selection and order, not the last round', () => {
  const game = { map: 'cities', region: 'world', moveEnabled: false } as const;
  expect(formatStatsMode(game)).toBe('Cities · No Move');
  const blink = { ...game, blinkSeconds: 5 };
  expect(formatStatsMode(blink)).toBe('Cities · Blink · 5 s · Moving');
  expect(formatStatsMode({ ...blink, blinkMoveEnabled: false })).toBe(
    'Cities · Blink · 5 s · No Move',
  );
  expect(formatStatsMode({ ...game, cameraModes: ['moving', 'nmpz'] })).toBe(
    'Cities · In order: Moving, NMPZ',
  );
  expect(
    formatStatsMode({
      ...game,
      cameraModes: ['moving', 'stationary', 'nmpz', 'blink'],
      cameraShuffle: true,
      blinkSeconds: 7,
      blinkMoveEnabled: false,
    }),
  ).toBe('Cities · Random order: Moving, No Move, NMPZ, Blink · 7 s · No Move');
});

test('Blink NMPZ labels keep the duration and distinguish standalone NMPZ in a cycle', () => {
  const blink = {
    map: 'cities',
    region: 'world',
    moveEnabled: false,
    blinkSeconds: 5,
    blinkNmpz: true,
    blinkMoveEnabled: false,
  } as const;
  expect(formatStatsMode({ ...blink, cameraModes: ['blink'], nmpz: true })).toBe(
    'Cities · Blink · 5 s · NMPZ',
  );
  expect(
    formatStatsMode({ ...blink, cameraModes: ['nmpz', 'blink'], blinkMoveEnabled: true }),
  ).toBe('Cities · In order: NMPZ, Blink · 5 s · NMPZ');
});
