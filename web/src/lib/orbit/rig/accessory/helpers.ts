import {
  CatmullRomCurve3,
  OctahedronGeometry,
  TubeGeometry,
  type Group,
  type Object3D,
} from 'three';
import {
  PI,
  TAU,
  group,
  mesh,
  vector,
  type Paint,
  type Part,
  type Surface,
  type Vec3,
} from '../kit';

export const GOLD = '#c8a568';
export const SILVER = '#b9c2cd';

/** One ring of a lathe-like shape: a height and two radii. */
export type Ring = readonly [number, number, number];

/** A group at a position with a rotation; the accessory's own placement helper. */
export function placed(
  parent: Object3D,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): Group {
  const node = group(parent, x, y, z);
  node.rotation.set(rx, ry, rz);
  return node;
}

/** A closed tube through the points. */
export function loop(
  parent: Object3D,
  points: readonly Vec3[],
  radius: number,
  color: Paint,
  surface: Surface = 'soft',
  segments = 40,
): Part {
  const curve = new CatmullRomCurve3(points.map(vector), true, 'catmullrom', 0.42);
  return mesh(parent, new TubeGeometry(curve, segments, radius, 6, true), color, surface);
}

/** A flat ring in the XY plane. */
export function ringXY(
  parent: Object3D,
  rx: number,
  ry: number,
  radius: number,
  color: Paint,
  surface: Surface = 'metal',
): Part {
  const p: Vec3[] = [];
  for (let i = 0; i < 24; i++) {
    const a = (TAU * i) / 24;
    p.push([rx * Math.cos(a), ry * Math.sin(a), 0]);
  }
  return loop(parent, p, radius, color, surface, 36);
}

export interface RingAroundOptions {
  /** Where the ring's centre lies behind the head's middle. */
  z?: number;
  surface?: Surface;
  /** How much the ring rises at the angle `a`. */
  rise?: (a: number) => number;
}

/** A ring that circles the head at height `y`. */
export function ringAround(
  parent: Object3D,
  rx: number,
  rz: number,
  y: number,
  width: number,
  color: Paint,
  { z = -0.025, surface = 'soft', rise = () => 0 }: RingAroundOptions = {},
): Part {
  const p: Vec3[] = [];
  for (let i = 0; i < 40; i++) {
    const a = (TAU * i) / 40;
    p.push([rx * Math.sin(a), y + rise(a), z + rz * Math.cos(a)]);
  }
  return loop(parent, p, width, color, surface, 64);
}

/** A cut gem. */
export function jewel(parent: Object3D, color: Paint, pos: Vec3, radius: number): Part {
  const gem = mesh(parent, new OctahedronGeometry(radius, 0), color, 'gloss');
  gem.scale.set(1, 1.18, 0.66);
  gem.position.fromArray(pos);
  gem.rotation.y = PI / 4;
  return gem;
}
