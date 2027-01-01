import { expect, test } from 'bun:test';
import { REGION_COUNTRIES } from '../../../shared/regions.ts';
import { AIRPORTS_BY_ISO } from '../../maps/airports.ts';
import { URBAN_CENTRES } from '../../maps/cities.ts';
import { ALL_PLACES } from '../../maps/places.ts';
import { createPlaceGuard, maskPlaceWords } from './guard.ts';

const guard = createPlaceGuard();

test('the guard covers English names across the regions dataset, including compound names', () => {
  const regions = new Intl.DisplayNames('en', { type: 'region' });
  for (const { iso } of REGION_COUNTRIES) {
    if (!/^[A-Z]{2}$/u.test(iso)) continue;
    const name = regions.of(iso);
    expect(guard.findPlaceWord(`flag of ${name ?? iso}`)).not.toBeNull();
  }
  for (const name of [
    'Northern Cyprus',
    'Somaliland',
    'United Kingdom',
    'Costa Rica',
    'Hong Kong',
    'Christmas Island',
  ]) {
    expect(guard.findPlaceWord(name)).not.toBeNull();
  }
});

test('the guard recognizes every named territory reached by the point maps', () => {
  const codes = new Set(Object.keys(AIRPORTS_BY_ISO));
  for (const place of ALL_PLACES) codes.add(place.iso);
  for (const centre of URBAN_CENTRES) codes.add(centre.iso);
  const regions = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });
  for (const iso of codes) {
    if (!/^[A-Z]{2}$/u.test(iso)) continue;
    const name = regions.of(iso);
    if (!name) continue;
    expect(guard.findPlaceWord(`flag of ${name}`)).not.toBeNull();
    expect(maskPlaceWords(guard, name).text).not.toBe(name);
  }
});

test('the guard normalizes US without masking the pronoun us', () => {
  for (const name of ['US', 'ＵＳ', 'U\u200bS']) {
    const text = `${name} highway behind us`;
    expect(guard.findPlaceWord(text)).toBe('us');
    expect(maskPlaceWords(guard, text)).toEqual({ text: '[…] highway behind us', masked: ['us'] });
  }
  for (const text of ['behind us', 'behind ｕｓ', 'behind u\u200bs']) {
    expect(guard.findPlaceWord(text)).toBeNull();
    expect(maskPlaceWords(guard, text)).toEqual({ text, masked: [] });
  }
});

test('masking keeps copied text byte-for-byte and catches accents, plurals, and invisible letters', () => {
  const result = maskPlaceWords(
    guard,
    'Brazilians in São Paulo, «JAPAN 東京都» and a Po\u200blish sign',
  );
  expect(result).toEqual({
    masked: ['brazilians', 'paulo', 'polish'],
    text: '[…] in São […], «JAPAN 東京都» and a […] sign',
  });
  expect(guard.findPlaceWord('taxi in Sao Paulo')).toBe('paulo');
  expect(guard.findPlaceWord('US highway')).toBe('us');
});

test('script exemptions are local and never apply to a country or city', () => {
  const text = 'Latin script, Cyrillic script, Arabic script and Japanese kana';
  expect(guard.findPlaceWord(text)).toBeNull();
  expect(maskPlaceWords(guard, text)).toEqual({ text, masked: [] });
  expect(guard.findPlaceWord('script Arabic')).toBeNull();
  expect(guard.findPlaceWord('Arabic script on an Arabic sign')).toBe('arabic');
  expect(guard.findPlaceWord('script: Japanese taxis')).toBe('japanese');
  expect(guard.findPlaceWord('Japan script')).toBe('japan');
  expect(guard.findPlaceWord('London letters')).toBe('london');
  expect(guard.findPlaceWord('script in Paris', { scriptContext: true })).toBe('paris');
});

test('one script noun cannot exempt demonyms on both sides', () => {
  for (const phrase of ['Arabic script', 'Arabic-script']) {
    const text = `${phrase} Japanese taxis`;
    expect(guard.findPlaceWord(text)).toBe('japanese');
    expect(maskPlaceWords(guard, text)).toEqual({
      text: `${phrase} […] taxis`,
      masked: ['japanese'],
    });
  }
});

test('adjacent script names can each claim a separate noun', () => {
  for (const text of ['Arabic script Japanese kana', 'script Arabic letters Japanese']) {
    expect(guard.findPlaceWord(text)).toBeNull();
    expect(maskPlaceWords(guard, text)).toEqual({ text, masked: [] });
  }
});

test('ordinary scene words and parts of place names do not suggest places', () => {
  for (const text of [
    'camera by a canal',
    'new sign behind us',
    'white van at the junction',
    'a man cooking',
    'road to the north and south',
    'houses along the coast',
    'united by a single line',
    'island, bridge and cape',
    'concrete pavement beside the car park',
    'the car in front of us',
    'telephone poles and a delivery truck',
    'signs on the left and lettering on the right',
  ]) {
    expect(guard.findPlaceWord(text)).toBeNull();
    expect(maskPlaceWords(guard, text)).toEqual({ text, masked: [] });
  }
});
