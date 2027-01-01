import { expect, test } from 'bun:test';
import { countryFlagIndex } from './country-flag-index';

// Value: protects=canonical flag identity in archives; fails_when=Intl replaces Natural Earth
// labels or unresolved names are guessed; why_new=Vite assets are unavailable in unit tests;
// seam=countryFlagIndex used by countryFlag; no_claim=asset loading in the browser.
test('flags use polygon names and territory names without guessing unknown archive labels', () => {
  const flags = countryFlagIndex(
    new Map([
      ['CD', 'cd.svg'],
      ['CG', 'cg.svg'],
      ['CYN', 'cyn.svg'],
      ['SOL', 'sol.svg'],
      ['GU', 'gu.svg'],
    ]),
  );
  expect(flags.get('Democratic Republic of the Congo')).toBe('cd.svg');
  expect(flags.get('Republic of the Congo')).toBe('cg.svg');
  expect(flags.get('Turkish Republic of Northern Cyprus')).toBe('cyn.svg');
  expect(flags.get('Somaliland')).toBe('sol.svg');
  expect(flags.get('Guam')).toBe('gu.svg');
  expect(flags.get('Congo')).toBeUndefined();
  expect(flags.get('Unresolved archive entry')).toBeUndefined();
});
