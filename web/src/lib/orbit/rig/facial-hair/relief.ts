import { ExtrudeGeometry, Shape, type Object3D } from 'three';
import { at, mesh, type Paint, type Vec3 } from '../kit';
import { strand } from '../shapes';
import { faceZ } from '../face-surface';

export type Point2 = readonly [number, number];
/** How far forward the skin is at a point of the face. */
export type SurfaceZ = (x: number, y: number) => number;
/** One control point of a hair strand: x, y, width, depth and an optional lift. */
export type WhiskerSample = readonly [
  x: number,
  y: number,
  width: number,
  depth: number,
  lift?: number,
];

// Long waxed tips leave the cheek below the jaw. Keep the free ends in
// front of the collar while the section above them follows the actual skin.
export function whiskerZ(x: number, y: number): number {
  if (y >= 0.135) return faceZ(x, y);
  return faceZ(x, 0.135) + 0.13 * (y - 0.135);
}

/** The same hair strand on both sides of the face. */
export function whiskerPair(
  head: Object3D,
  samples: readonly WhiskerSample[],
  color: Paint,
  surfaceZ: SurfaceZ = whiskerZ,
): void {
  for (const side of [-1, 1]) {
    const points: Vec3[] = [],
      widths: number[] = [],
      depths: number[] = [];
    for (const [x, y, width, depth, lift] of samples) {
      points.push([side * x, y, surfaceZ(x, y) + (lift ?? 0.01 + 0.47 * depth)]);
      widths.push(width);
      depths.push(depth);
    }
    strand(head, points, widths, depths, color, {
      steps: Math.max(20, samples.length * 4),
      sides: 10,
    });
  }
}

export interface ReliefOptions {
  lift?: number;
  thickness?: number;
  bevel?: number;
  surfaceZ?: SurfaceZ;
}

/** A bevelled plate with a rounded outline, bent to follow the face. */
export function relief(
  head: Object3D,
  outline: readonly Point2[],
  color: Paint,
  { lift = 0.012, thickness = 0.025, bevel = 0.006, surfaceZ = whiskerZ }: ReliefOptions = {},
): void {
  const shape = new Shape();
  const n = outline.length;
  for (let i = 0; i < n; i++) {
    const prev = at(outline, (i + n - 1) % n),
      current = at(outline, i),
      next = at(outline, (i + 1) % n);
    const before: Point2 = [
      current[0] + 0.17 * (prev[0] - current[0]),
      current[1] + 0.17 * (prev[1] - current[1]),
    ];
    const after: Point2 = [
      current[0] + 0.17 * (next[0] - current[0]),
      current[1] + 0.17 * (next[1] - current[1]),
    ];
    if (i === 0) shape.moveTo(...before);
    else shape.lineTo(...before);
    shape.quadraticCurveTo(...current, ...after);
  }
  shape.closePath();
  const plate = new ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 3,
  });
  const p = plate.getAttribute('position');
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + surfaceZ(p.getX(i), p.getY(i)) + lift);
  plate.computeVertexNormals();
  mesh(head, plate, color);
}

/** Mirrors the right half of an outline to make a symmetric plate. */
export function foldedTrim(head: Object3D, outline: readonly Point2[], color: Paint): void {
  const right = outline.slice(1, -1);
  const full: Point2[] = [
    ...outline,
    ...right
      .slice()
      .reverse()
      .map(([x, y]): Point2 => [-x, y]),
  ];
  relief(head, full, color);
}
