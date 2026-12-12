import type { Object3D } from 'three';
import { SKIN, SNEAKER } from './constants';
import type { ShoeInput } from './shoe-parts';
import { boots } from './shoes-boots';
import { clothShoe } from './shoes-cloth';
import { legacyShoe } from './shoes-legacy';
import { openShoe } from './shoes-open';
import { slipOn } from './shoes-slip';

type ShoeDrawer = (input: ShoeInput, id: string) => void;

/** How each shoe the wardrobe lists is drawn; every other id is drawn as the sneakers. */
const drawers: ReadonlyMap<string, ShoeDrawer> = new Map<string, ShoeDrawer>([
  ['hightops', clothShoe],
  ['runners', clothShoe],
  ['skate', clothShoe],
  ['combat', boots],
  ['chelsea', boots],
  ['moonboots', boots],
  ['westernboots', boots],
  ['sandals', openShoe],
  ['maryjanes', openShoe],
  ['ballet', openShoe],
  ['loafers', slipOn],
  ['moccasins', slipOn],
]);

export function drawShoe(
  ankle: Object3D,
  side: number,
  id: string,
  color = SNEAKER,
  accent = '#ec813f',
  skin = SKIN,
): void {
  const input: ShoeInput = { ankle, side, color, accent, skin };
  const draw = drawers.get(id);
  if (draw) draw(input, id);
  else legacyShoe(input);
}
