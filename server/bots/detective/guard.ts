import { REGION_COUNTRIES } from '../../../shared/regions.ts';
import { AIRPORTS_BY_ISO } from '../../maps/airports.ts';
import { URBAN_CENTRES } from '../../maps/cities.ts';
import { placeIsoCodes } from '../../maps/places.ts';

/**
 * The brain must not suggest a place to the eyes. Match whole English words and phrases,
 * not prefixes: a camera is not Cameroon and a canal is not Canada. The same vocabulary
 * masks the eyes' own words on their way back to the brain.
 */
const DEMONYMS = new Set(
  `afghan albanian algerian american andorran angolan antiguan arab arabic argentine argentinian
   armenian australian austrian aruban azerbaijani azeri bahamian bahraini bangladeshi barbadian belarusian
   belgian belizean bengali beninese bhutanese bolivian bosnian botswanan brazilian british bruneian
   bulgarian burkinabe burmese burundian cambodian cameroonian canadian chadian chilean chinese
   colombian comorian congolese croat croatian cuban cypriot czech danish dominican dutch
   ecuadorian egyptian emirati english eritrean estonian ethiopian faroese fijian filipino finnish
   french gabonese gambian georgian german ghanaian greek greenlandic guatemalan guinean guyanese
   haitian hindi honduran hungarian icelandic indian indonesian iranian iraqi irish israeli italian
   ivorian jamaican japanese jordanian kazakh kazakhstani kenyan khmer korean kosovar kuwaiti kyrgyz
   lao laotian latvian lebanese liberian libyan lithuanian luxembourgish macedonian malagasy malawian
   malay malaysian maldivian malian maltese mauritanian mauritian mexican moldovan monegasque
   mongolian montenegrin moroccan mozambican namibian nepali nepalese nicaraguan nigerien nigerian
   norwegian omani pakistani palestinian panamanian paraguayan persian peruvian philippine polish
   portuguese qatari romanian russian rwandan salvadoran samoan saudi scottish senegalese serb
   serbian singaporean sinhala sinhalese slovak slovakian slovene slovenian somali spanish sudanese
   swedish swiss syrian taiwanese tajik tamil tanzanian thai togolese tongan tunisian turkish turkmen
   ugandan ukrainian uruguayan uzbek venezuelan vietnamese welsh yemeni zambian zimbabwean
   african asian european scandinavian balkan baltic caribbean`.split(/\s+/u),
);

const SCRIPT_NOUNS = new Set(
  `script scripts alphabet alphabets lettering letter letters character characters writing
   glyph glyphs digits numerals syllabary kana hangul kanji`.split(/\s+/u),
);

const CITIES =
  `tokyo osaka kyoto petersburg paris london berlin madrid barcelona milan rome moscow beijing
  shanghai seoul bangkok taipei mumbai delhi kathmandu colombo tbilisi sydney melbourne hobart
  auckland wellington mendoza johannesburg washington istanbul cairo toronto chicago dubai rio
  jakarta karachi lahore chennai kolkata hyderabad bengaluru bangalore dhaka manila lagos kinshasa lisbon brussels dublin amsterdam stockholm oslo
  helsinki copenhagen warsaw budapest prague vienna athens zurich munich hamburg kyiv kiev
  medellin caracas quito montreal vancouver boston seattle miami houston atlanta denver birmingham manchester edinburgh
  bogota lima santiago nairobi singapore`.split(/\s+/u);

/** Common English alternatives, abbreviations and distinctive parts of compound names. */
const ALIASES = `america asia europe africa oceania antarctica scandinavia balkans britain england
  scotland wales holland korea zealand lanka sahara turkey palestine congo czechia macau kosovo
  china cyprus somaliland cayman falklands emirates swaziland burma usa uk uae ussr nyc`.split(
  /\s+/u,
);

const PHRASES = [
  'New York',
  'Los Angeles',
  'San Francisco',
  'San Diego',
  'Las Vegas',
  'Buenos Aires',
  'São Paulo',
  'Cape Town',
  'St Petersburg',
  'Ho Chi Minh City',
  'Kuala Lumpur',
  'Hong Kong',
  'San Marino',
  'St Martin',
  'Sint Maarten',
  'Christmas Island',
  'Cook Islands',
  'Isle of Man',
  'Cocos Islands',
  'St Helena',
  'St Lucia',
  'Ivory Coast',
  'Cape Verde',
  'United States',
  'United Kingdom',
  'Costa Rican',
  'Puerto Rican',
  'New Zealander',
  'Middle East',
  'U.S.A.',
  'U.S.',
  'U.K.',
];

interface Token {
  word: string;
  normalized: string;
  start: number;
  end: number;
}

/** Fold accents and compatibility forms for matching only. Keep original offsets for masking. */
function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const match of text.matchAll(/\p{L}[\p{L}\p{M}\p{Cf}]*/gu)) {
    const raw = match[0];
    const normalized = raw.normalize('NFKD').replace(/[\p{M}\p{Cf}]/gu, '');
    const word = normalized.toLowerCase();
    tokens.push({ word, normalized, start: match.index, end: match.index + raw.length });
  }
  return tokens;
}

/** During the country data migration, derive English names from the same
 * ISO codes, including territories reached only by airports, capitals and other point maps. */
function englishCountryNames(): string[] {
  const codes = new Set([
    ...REGION_COUNTRIES.map(({ iso }) => iso),
    ...Object.keys(AIRPORTS_BY_ISO),
    ...placeIsoCodes(),
    ...URBAN_CENTRES.map(({ iso }) => iso),
  ]);
  const regions = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });
  const names: string[] = [];
  for (const iso of codes) {
    // The dataset also has non-ISO identifiers CYN and SOL (Cyprus and Somaliland).
    if (!/^[A-Z]{2}$/u.test(iso)) continue;
    const name = regions.of(iso);
    if (name) names.push(name);
  }
  return names;
}

interface Phrase {
  words: string[];
  /** Keep the existing diagnostic word even when the mask covers multiple words. */
  key: number;
  mask: number[];
}

function phraseWord(word: string): string {
  if (word === 'saint') return 'st';
  if (word === 'isles') return 'islands';
  return word;
}

// Preserve generic qualifiers and connectors unless they are the diagnostic word.
// New in New York is masked too: these exceptions only apply inside a matched name.
const GENERIC_PARTS = new Set([
  'and',
  'of',
  'the',
  'isle',
  'island',
  'islands',
  'city',
  'north',
  'south',
  'east',
  'west',
  'northern',
  'southern',
  'eastern',
  'western',
  'san',
  'sao',
  'st',
  'sint',
]);

function makePhrase(words: string[], key: number): Phrase {
  const mask: number[] = [];
  words.forEach((word, index) => {
    if (index === key || !GENERIC_PARTS.has(word)) mask.push(index);
  });
  return { words, key, mask };
}

function buildVocabulary() {
  const places = new Set([...CITIES, ...ALIASES]);
  const phrases = new Map<string, Phrase[]>();
  for (const name of [...englishCountryNames(), ...PHRASES]) {
    const words = tokenize(name.replaceAll('&', ' and ')).map(({ word }) => phraseWord(word));
    const first = words[0];
    if (!first) continue;
    if (words.length === 1) {
      places.add(first);
      continue;
    }
    const list = phrases.get(first) ?? [];
    const key = words.findLastIndex((word) => !['island', 'islands', 'city', 'of'].includes(word));
    list.push(makePhrase(words, Math.max(0, key)));
    if (name.includes('&')) {
      list.push(
        makePhrase(
          words.filter((part) => part !== 'and'),
          0,
        ),
      );
    }
    phrases.set(first, list);
  }
  return { places, phrases };
}

const vocabulary = buildVocabulary();

function isDemonym(word: string): boolean {
  return DEMONYMS.has(word) || (word.endsWith('s') && DEMONYMS.has(word.slice(0, -1)));
}

// Pair left to right, using a preceding noun first so a following noun stays available.
function scriptNeighbor(
  tokens: Token[],
  index: number,
  text: string,
  lastClaimed: Token | undefined,
): Token | undefined {
  const current = tokens[index];
  if (!current) return undefined;
  const before = tokens[index - 1];
  const after = tokens[index + 1];
  if (
    before &&
    before !== lastClaimed &&
    SCRIPT_NOUNS.has(before.word) &&
    /^[\s-]+$/u.test(text.slice(before.end, current.start))
  ) {
    return before;
  }
  if (
    after &&
    SCRIPT_NOUNS.has(after.word) &&
    /^[\s-]+$/u.test(text.slice(current.end, after.start))
  ) {
    return after;
  }
  return undefined;
}

function* placeTokens(
  text: string,
  mode: 'mask' | 'detect' = 'mask',
  scriptContext = false,
): Generator<Token> {
  const tokens = tokenize(text);
  let lastClaimed: Token | undefined;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (!token) continue;
    const { word, normalized } = token;
    const phrases = vocabulary.phrases.get(phraseWord(word));
    const phrase = phrases?.find(({ words }) =>
      words.every((part, k) => phraseWord(tokens[i + k]?.word ?? '') === part),
    );
    const key = phrase && tokens[i + phrase.key];
    if (phrase && key) {
      if (mode === 'detect') {
        yield key;
      } else {
        for (const offset of phrase.mask) {
          const part = tokens[i + offset];
          if (part) yield part;
        }
      }
      i += phrase.words.length - 1;
    } else if (vocabulary.places.has(word) || normalized === 'US') {
      yield token;
    } else if (isDemonym(word) && !scriptContext) {
      lastClaimed = scriptNeighbor(tokens, i, text, lastClaimed);
      if (!lastClaimed) yield token;
    }
  }
}

export interface PlaceGuard {
  /** First place or demonym. In a script choice, a bare demonym can name a script. */
  findPlaceWord: (text: string, opts?: { scriptContext?: boolean }) => string | null;
  matches: (text: string) => Iterable<Token>;
}

export function createPlaceGuard(): PlaceGuard {
  return {
    findPlaceWord(text, opts) {
      for (const token of placeTokens(text, 'detect', opts?.scriptContext)) return token.word;
      return null;
    },
    matches: placeTokens,
  };
}

export const PLACE_MASK = '[…]';

function maskSegment(guard: PlaceGuard, text: string, masked: string[]): string {
  let out = '';
  let last = 0;
  for (const token of guard.matches(text)) {
    out += text.slice(last, token.start) + PLACE_MASK;
    masked.push(token.word);
    last = token.end;
  }
  return out + text.slice(last);
}

/** Only mask the eyes' own words. Text inside «…» is copied verbatim from the scene. */
export function maskPlaceWords(
  guard: PlaceGuard,
  text: string,
): { text: string; masked: string[] } {
  const masked: string[] = [];
  let out = '';
  let last = 0;
  for (const match of text.matchAll(/«[^»]*»/gu)) {
    out += maskSegment(guard, text.slice(last, match.index), masked) + match[0];
    last = match.index + match[0].length;
  }
  out += maskSegment(guard, text.slice(last), masked);
  return { text: out, masked };
}
