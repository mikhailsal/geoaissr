import type { Group } from 'three';
import type { Vec3 } from '../kit';

/**
 * What the game reads from the hanging part of a skirt to drape it over the legs: the smooth
 * line of the cloth at even angles around the figure, as a point on the waist and a point on
 * the hem. Both `model.js` (to find the part) and `skirt.ts` (to drape it) depend on this.
 */
export interface SkirtData {
  ribs: (readonly [Vec3, Vec3])[];
}

export function setSkirtData(hang: Group, data: SkirtData): void {
  hang.userData.skirt = data;
}
