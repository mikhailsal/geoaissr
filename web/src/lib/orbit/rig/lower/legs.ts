import type { Object3D } from 'three';
import { CARGO, SKIN, isSkirt } from './constants';
import { bareLeg, kneeBloomers, shorts } from './legs-bare';
import { cargoLeg } from './legs-cargo';
import { pantsLeg } from './pants';

export function drawLeg(
  upper: Object3D,
  knee: Object3D,
  side: number,
  id: string,
  col = CARGO,
  skin = SKIN,
): void {
  if (id === 'cargo') cargoLeg(upper, knee, side, col);
  else if (isSkirt(id)) bareLeg(upper, knee, skin);
  else if (id === 'shorts' || id === 'boardshorts') shorts(upper, knee, side, id, col, skin);
  else if (id === 'bloomers') kneeBloomers(upper, knee, side, col, skin);
  else if (!pantsLeg(upper, knee, side, id, col)) cargoLeg(upper, knee, side, col);
}
