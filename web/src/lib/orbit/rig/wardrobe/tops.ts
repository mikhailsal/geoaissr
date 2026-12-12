import type { Object3D } from 'three';
import type { Paint } from '../kit';
import type { TopArtist } from './garment';
import { costumeTops } from './costumes';
import { jacketTops } from './jackets';
import { knitTops } from './knits';
import { outerwearTops } from './outerwear';
import { shirtTops } from './shirts';

const topArtists = new Map<string, TopArtist>([
  ...jacketTops,
  ...outerwearTops,
  ...knitTops,
  ...shirtTops,
  ...costumeTops,
]);

/** Draws the top `id` on the torso; false when the id is not one of the extra outfits. */
export function drawTop(parent: Object3D, id: string, color: Paint): boolean {
  const artist = topArtists.get(id);
  if (!artist) return false;
  artist(parent, color);
  return true;
}
