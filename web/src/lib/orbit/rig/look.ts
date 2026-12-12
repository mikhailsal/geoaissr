import { avatarChoices, type AvatarSlot } from '../../../../../shared/avatar-catalog';
import { defaultAvatar, type AvatarAppearance } from '../../../../../shared/avatar';

/** What the rig builds a figure from: an appearance whose every field is known to be drawable. */
export type Look = Omit<AvatarAppearance, 'base'>;

type ColorField = {
  [K in keyof Look]: K extends `${string}Color` | 'color' ? K : never;
}[keyof Look];
/** A colour that may follow the hair colour instead of having a value of its own. */
type LinkedField = 'browColor' | 'mustacheColor' | 'beardColor';

/** The colour that goes with each slot; `linked` ones accept `match`. */
const SLOT_COLORS: readonly (readonly [AvatarSlot, ColorField, linked?: boolean])[] = [
  ['outfit', 'color'],
  ['bottom', 'bottomColor'],
  ['shoe', 'shoeColor'],
  ['hair', 'hairColor'],
  ['dye', 'dyeColor'],
  ['eyeStyle', 'eyeColor'],
  ['brow', 'browColor', true],
  ['mustache', 'mustacheColor', true],
  ['beard', 'beardColor', true],
  ['gear', 'gearColor'],
  ['eyewear', 'eyewearColor'],
  ['earrings', 'earringColor'],
  ['neckwear', 'neckColor'],
];

/** An appearance arrives as data, so a field may hold something that is not text. */
const isColor = (v: unknown): v is string => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v);
const SLOTS = Object.keys(avatarChoices) as AvatarSlot[];

/**
 * The look for an appearance. A choice the catalog does not list and a value that is not a
 * colour fall back to the default figure, and colours are lower-cased.
 */
export function validLook(value: Readonly<Record<keyof Look, string>>): Look {
  const { base: _base, ...standard } = defaultAvatar(false);
  const result: Record<keyof Look, string> = standard;
  for (const slot of SLOTS) {
    if ((avatarChoices[slot] as readonly string[]).includes(value[slot]))
      result[slot] = value[slot];
  }
  for (const [, field, linked] of SLOT_COLORS) {
    const color = value[field];
    if (isColor(color)) result[field] = color.toLowerCase();
    else if (linked && color === 'match') result[field] = 'match';
  }
  if (isColor(value.skin)) result.skin = value.skin.toLowerCase();
  return result;
}

/** The colour of facial hair or brows: their own, or the hair colour they follow. */
export function pigment(look: Look, key: LinkedField): string {
  return look[key] === 'match' ? look.hairColor : look[key];
}
