import { expect, test } from 'bun:test';
import { countryForIso } from './countries.ts';
import { PLACE_COVERAGE, isPlaceCovered } from './place-coverage.ts';

// Value: protects=a place the place scan never measured (an airport added by a later dataset
// build) goes by its country instead of vanishing or slipping into a bare country;
// fails_when=a rebuilt airports dataset empties the airports map until the next live scan, or
// brings back the airports of mainland China; why_new=the place rule is new; seam=none;
// no_claim=the measured places (dataset test below).
test('a place the scan did not measure goes by its country', () => {
  expect(isPlaceCovered('airport:0.001,0.001', 'FRA')).toBe(true);
  expect(isPlaceCovered('airport:0.001,0.001', 'CHN')).toBe(false);
});

function covered(placeKey: string, iso: string): boolean {
  return isPlaceCovered(placeKey, countryForIso(iso).id);
}

// Value: protects=the measured dataset keeps a place by its own official outdoor panoramas;
// fails_when=a rescan goes back to source=outdoor (the Vatican, behind user uploads, is dropped),
// takes a user upload signed "Consultant Google Maps" for an official one (Papeete is kept), or
// counts the blue lines of user uploads as coverage (Karachi is kept); why_new=the dataset is new;
// seam=none; no_claim=places near the bar of one find in forty lookups, which can flip between
// scans.
test('the dataset keeps a place by its own official outdoor panoramas', () => {
  expect(Object.keys(PLACE_COVERAGE.places).length).toBeGreaterThan(4000);
  expect(covered('capital:48.853,2.349', 'FR')).toBe(true);
  expect(covered('capital:35.69,139.692', 'JP')).toBe(true);
  expect(covered('capital:41.903,12.454', 'VA')).toBe(true);
  expect(covered('capital:-17.535,-149.568', 'PF')).toBe(false);
  expect(covered('capital:39.908,116.397', 'CN')).toBe(false);
  expect(PLACE_COVERAGE.places['city:24.861,67.01']?.[2]).toBeGreaterThan(1000);
  expect(covered('city:24.861,67.01', 'PK')).toBe(false);
});
