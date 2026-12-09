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
