import type { Object3D } from 'three';
import type { Paint } from '../../kit';
import { bandana, bowTie, scarf, silkTie } from './cloth';
import { beadCollar, dogTags, locket, pendant } from './jewelry';

type Build = (chest: Object3D, color: Paint) => void;

const BUILDERS = new Map<string, Build>([
  ['bandana', bandana],
  ['scarf', scarf],
  ['bow-tie', bowTie],
  ['tie', silkTie],
  ['tags', dogTags],
  ['crystal', pendant],
  ['beads', beadCollar],
  ['compass', locket],
]);

export function drawNeckwear(chest: Object3D, id: string, color: Paint): void {
  BUILDERS.get(id)?.(chest, color);
}
