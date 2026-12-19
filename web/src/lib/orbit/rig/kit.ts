import {
  Color,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Shape,
  SphereGeometry,
  Vector3,
  type BufferAttribute,
  type BufferGeometry,
  type ColorRepresentation,
  type InterleavedBufferAttribute,
  type Object3D,
} from 'three';

/**
 * The parts every model of the character rig is made of. A model adds source parts (a shape,
 * a paint and a surface) to the joints; `combine` then merges the parts of each joint into one
 * vertex-coloured mesh per surface.
 */

export const PI = Math.PI;
export const TAU = PI * 2;
export const INK = '#272533';
export const CREAM = '#ffedcb';

export type Vec3 = readonly [number, number, number];
/** How a part reflects light. */
export type Surface = 'soft' | 'gloss' | 'metal' | 'doubleSidedCloth';
export type Paint = ColorRepresentation;

export interface PartData {
  paint: Color;
  surface: Surface;
  /** A hair accessory (a tie, a clip): hair dye leaves it alone. */
  hairTrim?: boolean;
}
/** A source part: a mesh that still waits to be merged by `combine`. */
export interface Part extends Mesh<BufferGeometry, MeshBasicMaterial> {
  userData: PartData;
}

const sphereGeometry = new SphereGeometry(1, 22, 15);
const detailGeometry = new SphereGeometry(1, 12, 8);
/** Geometries shared by every oval; they are never disposed. */
export const commonGeometry: ReadonlySet<BufferGeometry> = new Set([
  sphereGeometry,
  detailGeometry,
]);
const sourceMaterial = new MeshBasicMaterial();

/** The item at `i` of a table that is read inside its bounds. */
export function at<T>(items: readonly T[], i: number): T {
  const item = items[i];
  if (item === undefined) throw new Error(`The rig table has no item ${i}`);
  return item;
}

export type Attribute = BufferAttribute | InterleavedBufferAttribute;

/** A vertex attribute every rig geometry has. */
export function attribute(geometry: BufferGeometry, name: string): Attribute {
  const found = geometry.getAttribute(name) as Attribute | undefined;
  if (!found) throw new Error(`A rig part has no ${name} attribute`);
  return found;
}

export const vector = (v: Vec3): Vector3 => new Vector3(...v);

export function tint(c: Paint, toward: Paint, amt: number): string {
  const col = new Color(c);
  return '#' + col.lerp(new Color(toward), amt).getHexString();
}
export function dark(c: Paint, amount = 0.25): string {
  return tint(c, '#181320', amount);
}
export function pale(c: Paint, amount = 0.2): string {
  return tint(c, '#fff3d8', amount);
}

/** A group; `joint` marks one the animator moves, so its parts are merged apart. */
export function group(parent: Object3D | null, x = 0, y = 0, z = 0, joint = false): Group {
  const g = new Group();
  g.position.set(x, y, z);
  g.userData.joint = joint;
  if (parent) parent.add(g);
  return g;
}

export function isJoint(node: Object3D): boolean {
  return Boolean(node.userData.joint);
}

/** Every mesh below a joint is a source part until `combine` has merged it. */
export function isPart(node: Object3D): node is Part {
  return (node as Partial<Mesh>).isMesh === true;
}

export function mesh(
  parent: Object3D,
  geom: BufferGeometry,
  col: Paint,
  surface: Surface = 'soft',
): Part {
  const m = new Mesh(geom, sourceMaterial) as Part;
  m.userData.paint = new Color(col);
  m.userData.surface = surface;
  parent.add(m);
  return m;
}

export function oval(
  parent: Object3D,
  col: Paint,
  pos: Vec3,
  radii: Vec3,
  rotation: Vec3 | null = null,
  surface: Surface = 'soft',
  small = false,
): Part {
  const m = mesh(parent, small ? detailGeometry : sphereGeometry, col, surface);
  m.position.fromArray(pos);
  m.scale.fromArray(radii);
  if (rotation) m.rotation.set(...rotation);
  return m;
}

/** A rounded, bevelled plate. */
export function patch(
  parent: Object3D,
  col: Paint,
  pos: Vec3,
  size: Vec3,
  radius = 0.025,
  rotation: Vec3 | null = null,
  surface: Surface = 'soft',
): Part {
  const [w, h, d] = size,
    l = -w / 2,
    r = w / 2,
    b = -h / 2,
    t = h / 2;
  const a = Math.min(radius, w * 0.48, h * 0.48);
  const shape = new Shape();
  shape.moveTo(l + a, b);
  shape.lineTo(r - a, b);
  shape.quadraticCurveTo(r, b, r, b + a);
  shape.lineTo(r, t - a);
  shape.quadraticCurveTo(r, t, r - a, t);
  shape.lineTo(l + a, t);
  shape.quadraticCurveTo(l, t, l, t - a);
  shape.lineTo(l, b + a);
  shape.quadraticCurveTo(l, b, l + a, b);
  const bevel = Math.min(d * 0.35, a * 0.32);
  const geom = new ExtrudeGeometry(shape, {
    depth: d,
    bevelEnabled: bevel > 0.0001,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 4,
  });
  geom.translate(0, 0, -d / 2);
  const m = mesh(parent, geom, col, surface);
  m.position.fromArray(pos);
  if (rotation) m.rotation.set(...rotation);
  return m;
}
