import type { Object3D } from 'three';
import type { Paint } from '../kit';
import { fullSleeveDetails, shortSleeveDetails } from './sleeve-details';
import { sleeveStyle } from './sleeve-recipes';
import { fabricSleeves } from './sleeve-shells';

/** The skin colour under a sleeve when the figure has none. */
const FALLBACK_SKIN = '#e5ac80';

/**
 * Draws the sleeve of an extra outfit on both segments of an arm (`side` is -1 or 1); false when
 * the id is not one of them. The game only builds articulated arms, so there is no flat preview
 * variant to draw.
 */
export function drawSleeves(
  upper: Object3D,
  lower: Object3D,
  side: number,
  id: string,
  color: Paint,
  skin?: string,
): boolean {
  const style = sleeveStyle(id, color);
  if (!style) return false;
  const shells = fabricSleeves(upper, lower, style, skin ? skin : FALLBACK_SKIN);
  if (!shells) return true;
  const { u, l } = shells;
  if (l) fullSleeveDetails.get(id)?.({ u, l }, side, color);
  else shortSleeveDetails.get(id)?.(u, side, color);
  return true;
}
