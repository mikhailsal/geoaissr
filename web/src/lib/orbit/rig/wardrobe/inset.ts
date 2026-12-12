import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2 } from 'three';
import { PI, TAU, at, mesh, type Paint, type Part, type Surface, type Vec3 } from '../kit';
import { surfacePoint, type Garment, type Point2 } from './garment';

export interface InsetOptions {
  side?: number;
  lift?: number;
  surface?: Surface;
}

/** The surface normal of the garment at `x`, `y`, from the slope of its lifted surface. */
function normalAt(s: Garment, x: number, y: number, side: number, lift: number): Vec3 {
  const dzdx =
    (surfacePoint(s, x + 0.001, y, side, lift)[2] - surfacePoint(s, x - 0.001, y, side, lift)[2]) /
    0.002;
  const dzdy =
    (surfacePoint(s, x, y + 0.001, side, lift)[2] - surfacePoint(s, x, y - 0.001, side, lift)[2]) /
    0.002;
  const len = Math.hypot(dzdx, dzdy, 1);
  return [(-side * dzdx) / len, (-side * dzdy) / len, side / len];
}

// Panels are triangulated on the garment's curved surface. Subdivision keeps a
// broad lapel, bib or yoke flush around the sides without floating at its tips.
export function inset(
  s: Garment,
  points: readonly Point2[],
  color: Paint,
  { side = 1, lift = 0.012, surface = 'soft' }: InsetOptions = {},
): Part {
  const contour = points.map(([x, y]) => new Vector2(x, y)),
    indices = ShapeUtils.triangulateShape(contour, []);
  const vertices: number[] = [],
    normals: number[] = [];
  function add(a: Vector2, b: Vector2, c: Vector2, level: number): void {
    const ab = a.distanceToSquared(b),
      bc = b.distanceToSquared(c),
      ca = c.distanceToSquared(a);
    if (level < 4 && Math.max(ab, bc, ca) > 0.012) {
      let endA = a,
        endB = b,
        other = c;
      if (bc >= ab && bc >= ca) {
        endA = b;
        endB = c;
        other = a;
      } else if (ca >= ab) {
        endA = c;
        endB = a;
        other = b;
      }
      const mid = new Vector2().addVectors(endA, endB).multiplyScalar(0.5);
      add(endA, mid, other, level + 1);
      add(mid, endB, other, level + 1);
      return;
    }
    const winding = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    for (const v of winding * side > 0 ? [a, b, c] : [a, c, b]) {
      vertices.push(...surfacePoint(s, v.x, v.y, side, lift));
      normals.push(...normalAt(s, v.x, v.y, side, lift));
    }
  }
  for (const triangle of indices) {
    add(
      at(contour, at(triangle, 0)),
      at(contour, at(triangle, 1)),
      at(contour, at(triangle, 2)),
      0,
    );
  }
  const geom = new BufferGeometry();
  geom.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geom.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  return mesh(s.root, geom, color, surface);
}

/** The same panel on both sides of the centre line. */
export function mirrored(
  s: Garment,
  shape: readonly Point2[],
  color: Paint,
  options?: InsetOptions,
): void {
  for (const sign of [-1, 1])
    inset(
      s,
      shape.map(([x, y]): Point2 => [x * sign, y]),
      color,
      options,
    );
}

export function star(
  s: Garment,
  x: number,
  y: number,
  r: number,
  col: Paint,
  side = 1,
  lift = 0.023,
): void {
  const outline: Point2[] = [];
  for (let n = 0; n < 10; n++) {
    const a = PI / 2 + (n * TAU) / 10,
      rad = n % 2 ? r * 0.43 : r;
    outline.push([x + Math.cos(a) * rad, y + Math.sin(a) * rad]);
  }
  inset(s, outline, col, { side, lift });
}

export function diamond(
  s: Garment,
  x: number,
  y: number,
  w: number,
  h: number,
  col: Paint,
  side = 1,
  lift = 0.018,
): void {
  inset(
    s,
    [
      [x, y + h],
      [x + w, y],
      [x, y - h],
      [x - w, y],
    ],
    col,
    { side, lift },
  );
}
