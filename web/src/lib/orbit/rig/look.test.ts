// Value: protects=validLook rejects a 3-digit or named colour and a value that is not text, keeps match off unlinked fields, lower-cases skin; fails_when=isColor loosens or match leaks to unlinked colours;
// why_new=existing cases cover only 'red' and gearColor match; seam=none; no_claim=catalog contents (uses the default figure as fallback)
import { expect, test } from 'bun:test';
import { defaultAvatar } from '../../../../../shared/avatar';
import { pigment, validLook } from './look';

const { base: _base, ...standard } = defaultAvatar(false);

test('a valid appearance becomes the look unchanged, without its base', () => {
  const robot = { ...defaultAvatar(true), outfit: 'knight', bottom: 'kilt', beardColor: '#734832' };
  const { base: _robotBase, ...expected } = robot;
  expect(validLook(robot)).toEqual(expected);
});

test('a choice the catalog does not list falls back to the default figure', () => {
  const look = validLook({ ...standard, outfit: 'tuxedo', hair: '', gear: 'constructor' });
  expect(look.outfit).toBe(standard.outfit);
  expect(look.hair).toBe(standard.hair);
  expect(look.gear).toBe(standard.gear);
});

test('colours are lower-cased and a value that is not a colour falls back', () => {
  const look = validLook({ ...standard, color: '#ABCDEF', skin: '#FBE0CF', shoeColor: 'red' });
  expect(look.color).toBe('#abcdef');
  expect(look.skin).toBe('#fbe0cf');
  expect(look.shoeColor).toBe(standard.shoeColor);
});

test('only brows and facial hair may follow the hair colour', () => {
  const look = validLook({
    ...standard,
    hairColor: '#397d84',
    browColor: 'match',
    beardColor: '#D3A467',
    gearColor: 'match',
  });
  expect(pigment(look, 'browColor')).toBe('#397d84');
  expect(pigment(look, 'beardColor')).toBe('#d3a467');
  expect(look.gearColor).toBe(standard.gearColor);
});

test('a short hex colour is not a colour, and match is refused on a field with its own colour', () => {
  const look = validLook({ ...standard, color: '#abc', hairColor: 'match', eyeColor: 'match' });
  expect(look.color).toBe(standard.color);
  expect(look.hairColor).toBe(standard.hairColor);
  expect(look.eyeColor).toBe(standard.eyeColor);
});

test('a value that is not text is not a colour', () => {
  const stray = { ...standard, gearColor: ['#112233'], skin: 7 } as unknown;
  const look = validLook(stray as Parameters<typeof validLook>[0]);
  expect(look.gearColor).toBe(standard.gearColor);
  expect(look.skin).toBe(standard.skin);
});
