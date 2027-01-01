import { expect, test } from 'bun:test';
import { countryForIso } from '../../server/maps/countries.ts';
import { describeRound, summarize } from './stats.ts';

// Value: protects=one canonical label across polygon and point maps; fails_when=Intl overrides
// Natural Earth for known countries or tied counts retain draw order; seam=sample report only.
test('sample reports use dataset names, English territory names and alphabetical ties', () => {
  const rounds = ['US', 'SG'].map((iso) => {
    const country = countryForIso(iso);
    return describeRound(
      {
        countryId: country.id,
        countryName: country.name,
        map: 'airports',
        region: 'world',
        panoId: iso,
        fakeSceneIndex: 0,
        lat: iso === 'US' ? 40.64 : 1.36,
        lng: iso === 'US' ? -73.78 : 103.99,
      },
      1,
      1,
    );
  });
  const report = summarize({
    map: 'airports',
    region: 'world',
    roundsAsked: 2,
    rounds,
    failures: [],
    failedSearches: [],
  });
  expect(report.countries).toEqual([
    { name: 'Singapore', rounds: 1 },
    { name: 'United States of America', rounds: 1 },
  ]);
});
