import { BufferAttribute, BufferGeometry, CatmullRomCurve3, Vector3, type Object3D } from 'three';
import {
  TAU,
  at,
  group,
  mesh,
  oval,
  vector,
  type Paint,
  type Part,
  type Surface,
  type Vec3,
} from './kit';

/** A grid of `n` by `rows` quads over the points `point` returns; `wrap` closes it in a tube. */
export function geometryGrid(
  n: number,
  rows: number,
  point: (u: number, v: number, j: number) => ArrayLike<number>,
  wrap = true,
): BufferGeometry {
  const stride = n + 1,
    count = (rows + 1) * stride;
  const vertices = new Float32Array(count * 3);
  const indices = new Uint16Array(n * rows * 6);
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= n; i++) vertices.set(point(i / n, j / rows, j), (j * stride + i) * 3);
  }
  let k = 0;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * stride + i,
        b = a + 1,
        c = b + stride,
        d = a + stride;
      indices[k++] = a;
      indices[k++] = b;
      indices[k++] = c;
      indices[k++] = a;
      indices[k++] = c;
      indices[k++] = d;
    }
  }
  const g = new BufferGeometry();
  g.setIndex(new BufferAttribute(indices, 1));
  g.setAttribute('position', new BufferAttribute(vertices, 3));
  g.computeVertexNormals();
  if (wrap) {
    const normals = g.getAttribute('normal');
    const v = new Vector3(),
      w = new Vector3();
    for (let j = 0; j <= rows; j++) {
      const a = j * stride,
        b = a + n;
      v.fromBufferAttribute(normals, a).add(w.fromBufferAttribute(normals, b)).normalize();
      normals.setXYZ(a, v.x, v.y, v.z);
      normals.setXYZ(b, v.x, v.y, v.z);
    }
  }
  return g;
}

export function signedPow(v: number, power: number): number {
  return Math.sign(v) * Math.pow(Math.abs(v), power);
}

/** One elliptical section: its height, its radii and where its centre is. */
export type Section = readonly [y: number, rx: number, rz: number, cz?: number, cx?: number];
export interface ProfileOptions {
  segments?: number;
  power?: number;
  /** Half of the opening at the front of each section, in radians. */
  gap?: readonly number[] | null;
  surface?: Surface;
}

// Elliptical sections are ordered from the bottom to the top. A variable front
// opening gives jackets a genuine raised placket and an open neckline.
export function profile(
  parent: Object3D,
  rows: readonly Section[],
  col: Paint,
  { segments = 28, power = 1, gap = null, surface = 'soft' }: ProfileOptions = {},
): Part {
  const g = geometryGrid(
    segments,
    rows.length - 1,
    (u, _v, j) => {
      const opening = gap ? at(gap, j) : 0;
      const a = opening + u * (TAU - 2 * opening);
      const [y, rx, rz, cz = 0, cx = 0] = at(rows, j);
      return [cx + rx * signedPow(Math.sin(a), power), y, cz + rz * signedPow(Math.cos(a), power)];
    },
    !gap,
  );
  return mesh(parent, g, col, surface);
}

export function splineValue(values: readonly number[], t: number): number {
  if (values.length === 1) return at(values, 0);
  const k = Math.min(t * (values.length - 1), values.length - 1);
  const i = Math.min(Math.floor(k), values.length - 2),
    f = k - i;
  const a = at(values, Math.max(0, i - 1)),
    b = at(values, i),
    c = at(values, i + 1);
  const d = at(values, Math.min(values.length - 1, i + 2));
  return Math.max(
    0.0001,
    0.5 *
      (2 * b +
        (-a + c) * f +
        (2 * a - 5 * b + 4 * c - d) * f * f +
        (-a + 3 * b - 3 * c + d) * f * f * f),
  );
}

export interface StrandOptions {
  sides?: number;
  steps?: number;
  /** The strand lies on a ball around this point. */
  center?: Vec3;
  /** The way the strand's flat side faces when it has no centre. */
  out?: Vec3;
  surface?: Surface;
}
type Frame = readonly [Vector3, Vector3, Vector3, number, number];

// Flowing, tapered elliptical sections make hair locks, knit piping, laces,
// and facial features. The optional radial center keeps a lock lying on a head.
export function strand(
  parent: Object3D,
  points: readonly Vec3[],
  widths: readonly number[],
  depths: readonly number[],
  col: Paint,
  opts: StrandOptions = {},
): Part {
  const curve = new CatmullRomCurve3(points.map(vector), false, 'catmullrom', 0.43);
  const n = opts.sides ?? 8,
    rows = opts.steps ?? Math.max(8, points.length * 3);
  const center = opts.center && vector(opts.center);
  const normal = vector(opts.out ?? [0, 0, 1]);
  const frames: Frame[] = [];
  let lastSide: Vector3 | null = null;
  for (let j = 0; j <= rows; j++) {
    const t = j / rows,
      p = curve.getPoint(t),
      tangent = curve.getTangent(t).normalize();
    const out = center ? p.clone().sub(center).normalize() : normal.clone();
    let side = out.cross(tangent);
    if (side.lengthSq() < 0.003) {
      const fallback: Vector3 = lastSide ?? new Vector3(1, 0, 0);
      side = fallback.clone().addScaledVector(tangent, -fallback.dot(tangent));
    }
    side.normalize();
    const front = new Vector3().crossVectors(tangent, side).normalize();
    frames.push([p, side, front, splineValue(widths, t), splineValue(depths, t)]);
    lastSide = side;
  }
  const geom = geometryGrid(n, rows, (u, _v, j) => {
    const [p, side, front, w, d] = at(frames, j);
    const a = u * TAU,
      s = Math.cos(a) * w,
      f = Math.sin(a) * d;
    return [
      p.x + side.x * s + front.x * f,
      p.y + side.y * s + front.y * f,
      p.z + side.z * s + front.z * f,
    ];
  });
  return mesh(parent, geom, col, opts.surface ?? 'soft');
}

export function cord(
  parent: Object3D,
  points: readonly Vec3[],
  radius: number | readonly number[],
  col: Paint,
  opts: StrandOptions = {},
): Part {
  const r = typeof radius === 'number' ? [radius] : radius;
  return strand(parent, points, r, r, col, opts);
}

/** A thin ring drawn as a cord. */
export function ellipseLine(
  parent: Object3D,
  [x, y, z]: Vec3,
  [rx, ry]: readonly [number, number],
  angle: number,
  color: Paint,
  radius: number,
  facing = 1,
): void {
  const points: Vec3[] = [];
  for (let i = 0; i <= 16; i++) {
    const a = (TAU * i) / 16,
      dx = rx * Math.cos(a),
      dy = ry * Math.sin(a);
    points.push([
      x + dx * Math.cos(angle) - dy * Math.sin(angle),
      y + dx * Math.sin(angle) + dy * Math.cos(angle),
      z,
    ]);
  }
  cord(parent, points, radius, color, { steps: 30, sides: 6, out: [0, 0, facing] });
}

/** The round orbit badge worn on caps and chests. */
export function emblem(parent: Object3D, pos: Vec3, scale = 1, rotationY = 0): void {
  const logo = group(parent, ...pos);
  logo.scale.setScalar(scale);
  logo.rotation.y = rotationY;
  oval(logo, '#f8e9bf', [0, 0, 0], [0.077, 0.077, 0.011], null, 'soft', true);
  oval(logo, '#41414f', [0, 0, 0.01], [0.065, 0.065, 0.009], null, 'soft', true);
  oval(logo, '#f7c980', [-0.001, 0, 0.02], [0.027, 0.028, 0.007], null, 'soft', true);
  ellipseLine(logo, [0, 0, 0.027], [0.05, 0.017], 0.39, '#ffdab1', 0.004);
  oval(logo, '#f7f0d3', [0.03, 0.033, 0.025], [0.006, 0.006, 0.003], null, 'soft', true);
}
