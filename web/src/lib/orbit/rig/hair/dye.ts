import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Matrix4,
  Vector3,
  type InterleavedBufferAttribute,
  type Object3D,
} from 'three';
import { isPart, type Paint, type Part } from '../kit';
import { smooth } from './math';

type Attribute = BufferAttribute | InterleavedBufferAttribute;

// A radial mask follows the hair around the head, including its rear surface.
// Preserve the original geometry in case a renderer reuses a wig between edits.
const originalGeometry = new WeakMap<Part, BufferGeometry>();

/** The vertical span of the pieces in the hair group's own space. */
function heightRange(pieces: readonly Part[], inverse: Matrix4): { minY: number; maxY: number } {
  const point = new Vector3(),
    matrix = new Matrix4();
  let minY = Infinity,
    maxY = -Infinity;
  for (const piece of pieces) {
    matrix.multiplyMatrices(inverse, piece.matrixWorld);
    const pos = piece.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const y = point.fromBufferAttribute(pos, i).applyMatrix4(matrix).y;
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  return { minY, maxY };
}

/** How much of the accent color a point takes, from 0 (none) to 1 (all of it). */
function dyeAmount(mode: string, point: Vector3, minY: number, maxY: number): number {
  const angle = Math.atan2(point.x, point.z + 0.027),
    front = Math.max(0, Math.cos(angle));
  if (mode === 'split') return smooth(-0.026, 0.026, point.x + 0.022 * Math.sin(3.1 * point.y));
  if (mode === 'tips') {
    const height = (maxY - point.y) / Math.max(0.18, maxY - minY);
    return smooth(0.43, 0.89, height + 0.22 * front);
  }
  const curl = 3 * angle + 0.72 * point.y + 0.35 * Math.sin(angle * 2 + 0.35);
  return smooth(0.48, 0.88, Math.cos(curl)) * 0.96;
}

export function applyHairDye(hairGroup: Object3D, mode: string, color: Paint): void {
  const tinted = mode === 'tips' || mode === 'split' || mode === 'streaks';
  const pieces: Part[] = [];
  hairGroup.traverse((piece) => {
    if (!isPart(piece) || piece.userData.hairTrim) return;
    const original = originalGeometry.get(piece);
    if (original) {
      if (piece.geometry !== original) piece.geometry.dispose();
      piece.geometry = original;
      originalGeometry.delete(piece);
    }
    if (tinted) pieces.push(piece);
  });
  if (!pieces.length) return;
  hairGroup.updateWorldMatrix(true, true);
  const inverse = hairGroup.matrixWorld.clone().invert();
  const point = new Vector3(),
    matrix = new Matrix4(),
    target = new Color(color);
  const base = new Color(),
    paint = new Color();
  const { minY, maxY } = heightRange(pieces, inverse);
  for (const piece of pieces) {
    matrix.multiplyMatrices(inverse, piece.matrixWorld);
    const geo = piece.geometry;
    originalGeometry.set(piece, geo);
    // The clone keeps the shared sphere geometries untouched.
    const next = geo.clone(),
      pos = next.getAttribute('position'),
      existing = geo.getAttribute('color') as Attribute | undefined;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      point.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      const t = dyeAmount(mode, point, minY, maxY);
      if (existing) base.fromBufferAttribute(existing, i);
      else base.copy(piece.userData.paint);
      paint
        .copy(base)
        .lerp(target, t)
        .toArray(colors, i * 3);
    }
    next.setAttribute('color', new BufferAttribute(colors, 3));
    piece.geometry = next;
  }
}
