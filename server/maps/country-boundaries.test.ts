import { expect, test } from 'bun:test';
import { isPinInCountry } from './country-boundaries.ts';

test('country bonus can recognize pins in Singapore without giving points for Malaysia', () => {
  expect(isPinInCountry({ lat: 1.3521, lng: 103.8198 }, 'iso:SG')).toBe(true);
  expect(isPinInCountry({ lat: 1.4927, lng: 103.7414 }, 'iso:SG')).toBe(false);
});

test('country bonus excludes offshore guesses and enclaves of another country', () => {
  expect(isPinInCountry({ lat: 43, lng: 6 }, 'FRA')).toBe(false);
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
