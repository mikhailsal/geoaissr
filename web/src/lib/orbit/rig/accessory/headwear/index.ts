import type { Object3D } from 'three';
import { group, type Paint } from '../../kit';
import { baseball, flight, visor } from './caps';
import { bucket, beret, sorcerer, trail } from './hats';
import { mushroom } from './mushroom';
import { crown, ears, halo, horns, ribbon, wreath } from './ornaments';

type Build = (parent: Object3D, color: Paint) => void;
type Fit = readonly [rise: number, width: number, depth: number];
type Volume = 'short' | 'medium' | 'full' | 'afro';

const BUILDERS = new Map<string, Build>([
  ['club-cap', baseball],
  ['bucket', bucket],
  ['trail-hat', trail],
  ['beret', beret],
  ['spellhat', sorcerer],
  ['toadstool', mushroom],
  ['crown', crown],
  ['cat-ears', ears],
  ['sun-visor', visor],
  ['flowers', wreath],
  ['halo', halo],
  ['aviator-cap', flight],
  ['silk-bow', ribbon],
  ['horns', horns],
]);

const SHORT_HAIR = new Set(['bald', 'buzz', 'cornrows', 'chignon']);
const FULL_HAIR = new Set(['curls', 'coils', 'quiff', 'victory', 'puffs', 'buns']);
/** Pieces that sit on a band across the head, not on the hair. */
const BANDS = new Set(['cat-ears', 'silk-bow', 'horns']);

const CROWN_FITS: Readonly<Record<Volume, Fit>> = {
  short: [-0.012, 0.96, 0.95],
  medium: [0.15, 1.025, 1.083],
  full: [0.209, 1.041, 1.095],
  afro: [0.375, 1.12, 1.138],
};
const FLOWER_FITS: Readonly<Record<Volume, Fit>> = {
  short: [0, 0.94, 0.93],
  medium: [0.033, 1.043, 1.111],
  full: [0.063, 1.086, 1.168],
  afro: [0.095, 1.224, 1.225],
};

function hairVolume(hair: string): Volume {
  if (hair === 'afro') return 'afro';
  if (SHORT_HAIR.has(hair)) return 'short';
  if (FULL_HAIR.has(hair)) return 'full';
  return 'medium';
}

/** How far a halo floats above the hair. */
function haloRise(hair: string): number {
  if (hair === 'mohawk' || hair === 'topknot') return 0.31;
  if (hair === 'afro' || FULL_HAIR.has(hair)) return 0.16;
  return 0;
}

/** The group a piece is built in, moved and scaled to sit over the wearer's hair. */
function supportFor(head: Object3D, id: string, hair: string): Object3D {
  if (id === 'crown' || id === 'flowers') {
    const [rise, width, depth] = (id === 'crown' ? CROWN_FITS : FLOWER_FITS)[hairVolume(hair)];
    const support = group(head, 0, rise, 0);
    support.scale.set(width, 1, depth);
    return support;
  }
  if (id === 'halo') return group(head, 0, haloRise(hair), 0);
  if (BANDS.has(id)) {
    if (hair === 'afro') {
      const support = group(head, 0, 0.19, 0.014);
      support.scale.set(1.1, 1, 1.06);
      return support;
    }
    if (SHORT_HAIR.has(hair)) {
      const support = group(head, 0, hair === 'bald' ? -0.088 : -0.06, 0);
      support.scale.x = 0.975;
      return support;
    }
  }
  return head;
}

export function drawHeadwear(head: Object3D, id: string, color: Paint, hair = 'swoop'): void {
  const build = BUILDERS.get(id);
  if (!build) return;
  build(supportFor(head, id, hair), color);
}
