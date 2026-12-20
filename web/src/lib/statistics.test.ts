import { expect, test } from 'bun:test';
import type { ArchivedAnswer } from '../../../shared/storage-schemas';
import { archivedCountryBonusPoints } from './statistics';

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
