import { Color, Matrix4, Vector3, type BufferGeometry, type Object3D } from 'three';
import { attribute, commonGeometry, isPart, type Part } from '../kit';

/** The height under which each hat tucks the hair. A hat that is not listed leaves it alone. */
export const HAT_BRIMS: ReadonlyMap<string, number> = new Map([
  ['beanie', 0.798],
  ['club-cap', 0.85],
  ['bucket', 0.84],
  ['trail-hat', 0.86],
  ['beret', 0.85],
  ['spellhat', 0.86],
  ['toadstool', 0.85],
  ['aviator-cap', 0.83],
]);

// The crown is fitted in head space, which also covers styles made of nested or mirrored pieces.
// Every piece of the hair is cut at the brim of the hat and the cut edge is pulled in to the
// head's outline, so no hair pokes through the hat.
export function tuckUnderHat(hairGroup: Object3D, brim: number): void {
  hairGroup.updateWorldMatrix(true, true);
  const pieces: Part[] = [],
    toRoot = hairGroup.matrixWorld.clone().invert(),
    matrix = new Matrix4(),
    inverse = new Matrix4(),
    point = new Vector3();
  hairGroup.traverse((node) => {
    if (isPart(node)) pieces.push(node);
  });
  for (const piece of pieces) {
    const original = piece.geometry,
      pos = attribute(original, 'position'),
      heights = new Float32Array(pos.count);
    matrix.multiplyMatrices(toRoot, piece.matrixWorld);
    let min = Infinity,
      max = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = point.fromBufferAttribute(pos, i).applyMatrix4(matrix).y;
      heights[i] = y;
      min = Math.min(min, y);
      max = Math.max(max, y);
    }
    if (max <= brim) continue;
    if (min > brim) {
      piece.removeFromParent();
      if (!commonGeometry.has(original)) original.dispose();
      continue;
    }
    const geom = commonGeometry.has(original) ? original.clone() : original;
    inverse.copy(matrix).invert();
    cutAtBrim(geom, heights, brim, matrix, inverse, point);
    piece.geometry = geom;
  }
}

// Drops the triangles that lie wholly above the brim and flattens the vertices that stay.
function cutAtBrim(
  geom: BufferGeometry,
  heights: Float32Array,
  brim: number,
  matrix: Matrix4,
  inverse: Matrix4,
  point: Vector3,
): void {
  const coords = attribute(geom, 'position'),
    indices = geom.index?.array;
  const count = indices ? indices.length : coords.count,
    kept: number[] = [];
  const vertex = (k: number): number => (indices ? (indices[k] ?? 0) : k);
  const height = (k: number): number => heights[k] ?? 0;
  for (let i = 0; i < count; i += 3) {
    const a = vertex(i),
      b = vertex(i + 1),
      c = vertex(i + 2);
    if (Math.min(height(a), height(b), height(c)) <= brim) kept.push(a, b, c);
  }
  for (let i = 0; i < coords.count; i++) {
    if (height(i) <= brim) continue;
    point.fromBufferAttribute(coords, i).applyMatrix4(matrix);
    point.y = brim;
    const e = Math.hypot(point.x / 0.697, (point.z + 0.024) / 0.569);
    if (e > 1) {
      point.x /= e;
      point.z = (point.z + 0.024) / e - 0.024;
    }
    point.applyMatrix4(inverse);
    coords.setXYZ(i, point.x, point.y, point.z);
  }
  geom.setIndex(kept);
}

/** A colour of the original look moved by as much as `chosen` differs from `base`. */
export function legacyTint(original: string, base: string, chosen: string): string {
  if (!chosen || chosen === base) return original;
  const sample = new Color(original).getHSL({ h: 0, s: 0, l: 0 }),
    ref = new Color(base).getHSL({ h: 0, s: 0, l: 0 });
  const c = new Color(chosen);
  c.offsetHSL(0, (sample.s - ref.s) * 0.26, (sample.l - ref.l) * 0.85);
  return '#' + c.getHexString();
}
