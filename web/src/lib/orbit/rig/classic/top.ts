import type { Object3D } from 'three';
import type { Paint } from '../kit';
import { drawBomber } from './top-bomber';
import { drawHoodie } from './top-hoodie';
import { drawTech } from './top-tech';
import { drawVest } from './top-vest';

/** The four tops that existed before the wardrobe catalogue. */
export type ClassicTopId = 'bomber' | 'hoodie' | 'vest' | 'tech';

const CLASSIC_TOPS: readonly string[] = ['bomber', 'hoodie', 'vest', 'tech'];
export function isClassicTop(id: string): id is ClassicTopId {
  return CLASSIC_TOPS.includes(id);
}

/** One of the original tops; any other id draws the tech jacket, as it always did. */
export function drawClassicTop(parent: Object3D, id: ClassicTopId, col: Paint): void {
  if (id === 'bomber') drawBomber(parent, col);
  else if (id === 'hoodie') drawHoodie(parent, col);
  else if (id === 'vest') drawVest(parent, col);
  else drawTech(parent, col);
}
