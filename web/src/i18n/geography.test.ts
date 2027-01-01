import { expect, test } from 'bun:test';
import { filterRegionOptions, listRegionOptions } from '../lib/region-options';
import { countryLabel, geographyLabels, mapLabel, regionLabel } from './geography';

const russian = geographyLabels('ru');

// Value: protects=the same region in the lobby and results, including places without polygons;
// fails_when=ISO names replace historical labels or unknown archives get guessed translations;
// seam=geographyLabels; no_claim=browser persistence or asset loading.
test('English is canonical and Russian reuses historical polygons and territory names', () => {
  expect(countryLabel('United States of America')).toBe('United States of America');
  expect(regionLabel('country:USA')).toBe('United States of America');
  expect(regionLabel('world')).toBe('World');
  expect(mapLabel('dejavu')).toBe('Déjà Vu');
  expect(russian.mapLabel('dejavu')).toBe('Дежавю');
  expect(russian.regionLabel('world')).toBe('Весь мир');
  expect(russian.countryLabel('North America')).toBe('Северная Америка');
  expect(russian.regionLabel('country:USA')).toBe('США');
  expect(russian.countryLabel('Turkish Republic of Northern Cyprus')).toBe(
    'Турецкая Республика Северного Кипра',
  );
  expect(russian.countryLabel('Guam')).toBe('Гуам');
  expect(russian.countryLabel('Unresolved archive entry')).toBe('Unresolved archive entry');
  expect(countryLabel('Старое название')).toBe('Старое название');
  expect(russian.regionLabel('country:UNKNOWN')).toBe('country:UNKNOWN');
});

// Value: protects=search by displayed name without translating IDs; fails_when=search expects
// canonical names or literal accents; seam=the options passed to RegionPicker; no_claim=focus.
test('search matches accented country and area labels in the selected language', () => {
  const options = listRegionOptions('standard', 'country:ARE');
  const translated = options.map((option) => ({
    ...option,
    label: russian.regionLabel(option.region),
  }));
  expect(filterRegionOptions(options, 'ÉMIRATES')[0]?.region).toBe('country:ARE');
  expect(filterRegionOptions(translated, '  ОБЪЕДИНЕННЫЕ ')[0]?.region).toBe('country:ARE');
  expect(filterRegionOptions(translated, 'эмира́ты')[0]?.region).toBe('country:ARE');
  expect(filterRegionOptions(translated, 'ЕВРО')[0]?.region).toBe('europe');
  expect(filterRegionOptions(translated, 'Emirates')).toEqual([]);
});
