import type { Object3D } from 'three';
import type { Paint } from '../kit';
import { cuts } from './beard-cuts';
import { anchor, braid, curlTexture, soulPatch, strandsOfGrowth } from './beard-details';
import { beardShell, stipple } from './beard-shell';

const brown = '#483029';
const hasGrowthStrands = ['full', 'ducktail', 'garibaldi', 'forked', 'sage', 'braided'];

export function drawBeard(
  head: Object3D,
  id: string,
  color: Paint = brown,
  skin: Paint = '#e5ac80',
): void {
  if (id === 'soulpatch') {
    soulPatch(head, color);
    return;
  }
  if (id === 'anchor') {
    anchor(head, color);
    return;
  }
  const cut = cuts[id];
  if (!cut) return;
  if (cut.gap !== undefined) {
    beardShell(head, cut, { from: -cut.span, to: -cut.gap, color, skin, stubble: false });
    beardShell(head, cut, { from: cut.gap, to: cut.span, color, skin, stubble: false });
  } else {
    beardShell(head, cut, {
      from: -cut.span,
      to: cut.span,
      color,
      skin,
      stubble: id === 'stubble',
    });
  }
  if (id === 'stubble') stipple(head, cut, color, skin);
  if (hasGrowthStrands.includes(id)) strandsOfGrowth(head, cut, color, id === 'sage' ? 7 : 4);
  if (id === 'braided') braid(head, color);
  if (id === 'curly') curlTexture(head, cut, color);
  if (id === 'goatee' || id === 'balbo') soulPatch(head, color);
}
