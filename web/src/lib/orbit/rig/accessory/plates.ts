import { CatmullRomCurve3, ExtrudeGeometry, Shape, Vector3, type Object3D } from 'three';
import { PI, TAU, at, mesh, type Paint, type Part, type Surface } from '../kit';
import { signedPow } from '../shapes';

export type Point2 = readonly [number, number];

function path2D(points: readonly Point2[]): Shape {
  const shape = new Shape();
  shape.moveTo(...at(points, 0));
  for (const point of points.slice(1)) shape.lineTo(...point);
  shape.closePath();
  return shape;
}

export interface PlateOptions {
  bevel?: number;
  surface?: Surface;
  /** An opening cut through the plate. */
  hole?: readonly Point2[] | null;
}

/** A flat outline extruded to `depth`, centred on its middle. */
export function plate(
  parent: Object3D,
  points: readonly Point2[],
  depth: number,
  color: Paint,
  { bevel = 0.005, surface = 'soft', hole = null }: PlateOptions = {},
): Part {
  const shape = path2D(points);
  if (hole) shape.holes.push(path2D(hole.slice().reverse()));
  const geom = new ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 3,
  });
  geom.translate(0, 0, -depth * 0.5);
  return mesh(parent, geom, color, surface);
}

export function starPoints(r: number, inner = 0.46, n = 5): Point2[] {
  return Array.from({ length: n * 2 }, (_, i): Point2 => {
    const a = PI / 2 + (i * PI) / n,
      t = r * (i % 2 ? inner : 1);
    return [t * Math.cos(a), t * Math.sin(a)];
  });
}

export function ellipsePoints(rx: number, ry: number, power = 1, count = 40): Point2[] {
  return Array.from({ length: count }, (_, i): Point2 => {
    const a = (i / count) * TAU;
    return [rx * signedPow(Math.cos(a), power), ry * signedPow(Math.sin(a), power)];
  });
}

/** A smooth closed outline through the points. */
export function smoothOutline(points: readonly Point2[], steps = 42): Point2[] {
  const curve = new CatmullRomCurve3(
    points.map((p) => new Vector3(p[0], p[1], 0)),
    true,
    'catmullrom',
    0.35,
  );
  return Array.from({ length: steps }, (_, i): Point2 => {
    const p = curve.getPoint(i / steps);
    return [p.x, p.y];
  });
}
