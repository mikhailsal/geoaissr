import { expect, test } from 'bun:test';
import { PLACE_MASK, createPlaceGuard, maskPlaceWords } from './guard.ts';

const guard = createPlaceGuard();

test('the guard blocks country names, possessive forms, demonyms and language names', () => {
  expect(guard.findPlaceWord('flag of Russia')).toBe('russia');
  expect(guard.findPlaceWord('Indian sign')).toBe('indian');
  expect(guard.findPlaceWord('Russian text on a board')).toBe('russian');
  expect(guard.findPlaceWord('Japanese sign')).toBe('japanese');
  expect(guard.findPlaceWord('Georgian inscription')).toBe('georgian');
  expect(guard.findPlaceWord('Thai sign')).toBe('thai');
  expect(guard.findPlaceWord('Tamil inscription')).toBe('tamil');
});

test('the guard lets ordinary sign requests through', () => {
  for (const text of [
    'largest sign',
    'plate of the car on the left',
    'traffic sign ahead',
    'inscription on the building to the right',
    'text on the bus',
    'house number plate',
    'truck plate',
    'small plate by the door',
    'after that sign',
    'Cyrillic on the billboard',
    'text on the new sign',
    'signposts and nameplates',
    'soil and shoulders: colour',
    'road markings: centre and edge line colours',
  ]) {
    expect(guard.findPlaceWord(text)).toBeNull();
  }
});

test('the guard blocks large cities and English names, and lets script names through', () => {
  expect(guard.findPlaceWord('looks like Paris')).toBe('paris');
  expect(guard.findPlaceWord('taxis like those in New-York')).toBe('york');
  expect(guard.findPlaceWord('Japanese sign')).toBe('japanese');
  expect(guard.findPlaceWord('English text')).toBe('english');
  for (const text of [
    'Georgian writing',
    'Arabic script',
    'Japanese kana',
    'Korean hangul',
    'Thai script',
    'ditch along the road',
    'indicators on traffic lights',
    'motorcycles in use',
  ]) {
    expect(guard.findPlaceWord(text)).toBeNull();
  }
});

test('a place word in the eyes own words is masked; copied text in «…» is kept', () => {
  const res = maskPlaceWords(
    guard,
    'Japanese houses and a sign «Tokyo bank», nearby a flag of Japan',
  );
  expect(res.text).toBe('[…] houses and a sign «Tokyo bank», nearby a flag of […]');
  expect(res.masked).toEqual(['japanese', 'japan']);
  expect(maskPlaceWords(guard, '«Welcome to Tbilisi»').masked).toEqual([]);
});

test('script names and ordinary scene words are not masked', () => {
  for (const text of [
    'sign: Arabic script and Latin script',
    'north frame: a strip of forest and a scattering of rocks',
    'reflectors on posts, shadow of the camera on the asphalt',
    'sugar cane plantation and several car brands',
    'cable car on the western slope',
    'katakana sign, sloping canopy and church with a whitewashed wall',
    'boats by the pier and ashes from a fire on the shore',
    'Driving side: right — cars parked along the right edge',
    'Sun: high in the south',
    'Road runs: north and south; houses visible to the north',
  ]) {
    expect(maskPlaceWords(guard, text)).toEqual({ text, masked: [] });
  }
  expect(maskPlaceWords(guard, 'sign like those in Cameroon').masked).toEqual(['cameroon']);
  expect(maskPlaceWords(guard, 'North Korea').text).toBe('North […]');
});

// Value: protects=a long report cannot carry place names past the mask; fails_when=the mask stops after a fixed number of words and returns the rest in clear; why_new=the loop gave up after twenty passes; seam=none; no_claim=names the word list does not know.
test('every place word of a long text is masked, however many there are', () => {
  const names = [
    'Japan, Russia, India, France, Germany, Italy, Spain, Poland, Sweden, Norway',
    'Finland, Greece, Turkey, Egypt, Kenya, Brazil, Argentina, Chile, Peru, Mexico',
    'Canada, Australia, Thailand, Vietnam, Mongolia, China',
  ]
    .join(', ')
    .split(', ');
  expect(names.length).toBeGreaterThan(20);
  const res = maskPlaceWords(guard, `houses like those in: ${names.join(', ')}.`);
  expect(res.text).toBe(`houses like those in: ${names.map(() => '[…]').join(', ')}.`);
  expect(res.masked).toHaveLength(names.length);
});

// Value: protects=a place name written with invisible or fullwidth characters is still caught; fails_when=a zero-width space, a soft hyphen or fullwidth letters carry a name to the brain; why_new=the guard matched plain letters only; seam=none; no_claim=lookalike letters of another alphabet and scripts other than Latin (TODOS.md).
test('invisible characters and fullwidth letters do not hide a place name', () => {
  expect(guard.findPlaceWord('flag of Ja\u200bpan')).toBe('japan');
  expect(guard.findPlaceWord('sign Ｊａｐａｎ')).toBe('japan');
  expect(maskPlaceWords(guard, 'flag of Ja\u200bpan on the house').text).toBe(
    'flag of […] on the house',
  );
  expect(maskPlaceWords(guard, 'flag of Ja\u00adpan, sign Ｒｕｓｓｉａ').text).toBe(
    'flag of […], sign […]',
  );
  // Copied text keeps its place: only the eyes' own words are masked.
  expect(maskPlaceWords(guard, 'houses like those in Ja\u200bpan, sign «Tokyo bank»').text).toBe(
    'houses like those in […], sign «Tokyo bank»',
  );
  expect(guard.findPlaceWord('like in China')).toBe('china');
});

// Value: protects=the guard catches the island and city states the point maps reach, as used in sentences; fails_when=the names of countries without a polygon stop feeding the guard;
// why_new=the guard only knew the countries of the regions dataset, and the airports and capitals maps go beyond it; seam=none; no_claim=names of cities and airports themselves
test('the guard blocks the small states and territories of the point maps', () => {
  expect(guard.findPlaceWord('looks like Singapore')).toBe('singapore');
  expect(guard.findPlaceWord('sign like those in Malta')).toBe('malta');
  expect(guard.findPlaceWord('taxis like those in Hong Kong')).toBe('kong');
  expect(guard.findPlaceWord('beach like the Maldives')).toBe('maldives');
  expect(guard.findPlaceWord('this is Monaco')).toBe('monaco');
  expect(guard.findPlaceWord('the island of Mauritius')).toBe('mauritius');
  expect(guard.findPlaceWord('plates like those in Bahrain')).toBe('bahrain');
  expect(guard.findPlaceWord('Andorran flag')).toBe('andorran');
  expect(guard.findPlaceWord('flag of Samoa')).toBe('samoa');
  expect(guard.findPlaceWord('Cayman Islands')).toBe('cayman');
});

// Value: protects=a territory whose every word is too ordinary to block alone is still blocked when written whole, and masked in what the eyes write; fails_when=the brain can name San Marino or Christmas Island to its partner word for word;
// why_new=the territory names were matched word by word only, and these names have no word of their own; seam=none; no_claim=every spelling of a name (common forms)
test('the guard blocks a territory name made of ordinary words when it is written whole', () => {
  expect(guard.findPlaceWord('flag of San Marino')).toBe('marino');
  expect(guard.findPlaceWord('looks like Saint Martin')).toBe('martin');
  expect(guard.findPlaceWord('Sint Maarten airport')).toBe('maarten');
  expect(guard.findPlaceWord('this is Christmas Island')).toBe('christmas');
  expect(guard.findPlaceWord('beach in the Cook Islands')).toBe('cook');
  expect(guard.findPlaceWord('Saint Helena')).toBe('helena');
  expect(guard.findPlaceWord('plates like those on the Isle of Man')).toBe('man');
  expect(guard.findPlaceWord('Cocos Islands')).toBe('cocos');
  expect(maskPlaceWords(guard, 'sign like in San Marino').text).toBe(
    `sign like in San ${PLACE_MASK}`,
  );
  for (const text of [
    'island on the river',
    'Christmas holiday',
    'a saint in the painting',
    'man in a hat',
  ]) {
    expect(guard.findPlaceWord(text)).toBeNull();
  }
});

// Value: protects=a territory name is caught in short and alternative spellings; fails_when=only the full words are matched, so “Isle of Man” reaches the eyes and comes back unmasked;
// why_new=the whole-name match expanded the dictionary side only; seam=none; no_claim=other ways to shorten a name (the dataset's own spelling)
test('the guard blocks a territory name in short and alternative spellings', () => {
  expect(guard.findPlaceWord('plates like on the Isle of Man')).toBe('man');
  expect(guard.findPlaceWord('Cocos Isles')).toBe('cocos');
  expect(guard.findPlaceWord('flag of the Cook Isles')).toBe('cook');
  expect(maskPlaceWords(guard, 'ferry to the Isle of Man').text).toBe(
    `ferry to the Isle of ${PLACE_MASK}`,
  );
  for (const text of ['isle on the river', 'view of the isles', 'man in a hat']) {
    expect(guard.findPlaceWord(text)).toBeNull();
  }
});

// Value: protects=a short territory name is caught in the possessive; fails_when=a five-letter name is matched letter for letter, so “Aruba’s flag” and “Tonga’s beach” pass while “Aruba” is blocked;
// why_new=short names kept every letter, to spare “samoan” lookalikes next to “Samoa”; seam=none; no_claim=names of four letters or fewer (“Saba”) and every ordinary word (the listed ones)
test('the guard blocks a short territory name in the possessive', () => {
  expect(guard.findPlaceWord('Aruba’s flag')).toBe('aruba');
  expect(guard.findPlaceWord('Tonga’s beach')).toBe('tonga');
  expect(guard.findPlaceWord('St Lucia’s port')).toBe('lucia');
  expect(guard.findPlaceWord('this is Aruba')).toBe('aruba');
  expect(guard.findPlaceWord('islands of Samoa')).toBe('samoa');
  for (const text of [
    'plane over a field',
    'samovar on a table',
    'thin line',
    'arch beside the road',
  ]) {
    expect(guard.findPlaceWord(text)).toBeNull();
  }
});

// Value: protects=ordinary words that start like a small territory's name still pass; fails_when=the territory words are matched as prefixes and mask scene words;
// why_new=the territory names are new to the guard; seam=none; no_claim=every word of the language (the listed ones)
test('ordinary words that look like a small territory pass the guard', () => {
  for (const text of [
    'plane over the field',
    'monastery on a hill',
    'boy by the road',
    'in September and March',
    'coconut palms',
    'red border on a sign',
    'signs with white borders',
    'pier and marina',
    'chest of drawers, cabinet and chair',
    'outer walls and small windows',
    'southern and northern slopes',
  ]) {
    expect(guard.findPlaceWord(text)).toBeNull();
  }
});
