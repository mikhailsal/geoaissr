import type { Object3D } from 'three';
import type { Paint } from '../kit';
import { buzz, french, hawk, pixie, quiff } from './cropped';
import { curtains, hime, mullet, shag, waves } from './long';
import { cloud, cornrows, curlsRing, locs, puffs } from './textured';
import { bubble, chignon, circlet, knot, pigtails, pony, twinBraids, victory } from './tied';

export { applyHairDye } from './dye';

type DrawHair = (parent: Object3D, color: Paint) => void;

const styles = new Map<string, DrawHair>([
  ['bald', () => undefined],
  ['buzz', buzz],
  ['crop', french],
  ['pixie', pixie],
  ['quiff', quiff],
  ['curtains', curtains],
  ['afro', cloud],
  ['coils', curlsRing],
  ['cornrows', cornrows],
  ['locs', locs],
  ['twinbraids', twinBraids],
  ['crown', circlet],
  ['ponytail', pony],
  ['bubble', bubble],
  ['pigtails', pigtails],
  ['puffs', puffs],
  ['topknot', knot],
  ['mohawk', hawk],
  ['mullet', mullet],
  ['shag', shag],
  ['longwaves', waves],
  ['hime', hime],
  ['victory', victory],
  ['chignon', chignon],
]);

/** Draws the hairstyle `id`; false when there is no such style. */
export function drawHairStyle(parent: Object3D, id: string, color: Paint): boolean {
  const draw = styles.get(id);
  if (!draw) return false;
  draw(parent, color);
  return true;
}
