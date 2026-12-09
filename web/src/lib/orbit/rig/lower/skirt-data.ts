import { Group, type Object3D } from 'three';
import type { Vec3 } from '../kit';

/**
 * What the game reads from the hanging part of a skirt to drape it over the legs: the smooth
 * line of the cloth at even angles around the figure, as a point on the waist and a point on
 * the hem. The animator's `skirt.ts` drapes the part from this.
 */
export interface SkirtData {
  ribs: (readonly [Vec3, Vec3])[];
}

export function setSkirtData(hang: Group, data: SkirtData): void {
  hang.userData.skirt = data;
}

/** The hanging part of the skirt on a pelvis, or null for other clothes. */
export function skirtOf(pelvis: Object3D): Group | null {
  const hang = pelvis.children.find((child) => Boolean(child.userData.skirt));
  return hang instanceof Group ? hang : null;
}

export function skirtData(hang: Group): SkirtData {
  return hang.userData.skirt as SkirtData;
}
