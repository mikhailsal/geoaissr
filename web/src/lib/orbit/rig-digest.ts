import type { BufferAttribute, InterleavedBufferAttribute, Material, Mesh, Object3D } from 'three';
import { avatarChoices, type AvatarSlot } from '../../../../shared/avatar-catalog';
import { defaultAvatar, type AvatarAppearance } from '../../../../shared/avatar';
import { createAvatar } from './rig';
import type { HeadDecorator } from './rig/types';

/**
 * Test support: a digest of everything `createAvatar` builds for a look (the joint tree, the
 * merged meshes, their materials and the joints the animator drives), and the looks the
 * golden test builds. A change to the rig that moves one vertex changes the digest.
 */

type Attribute = BufferAttribute | InterleavedBufferAttribute;

/** What takes the bytes: the test passes a SHA-256 hasher. */
export interface Hash {
  update(data: string | Uint8Array): unknown;
}

export interface DigestOptions {
  /** Units per 1.0 that values are rounded to before hashing. */
  precision: number;
  /**
   * Vertex normals. They are left out of the fixture kept in the repository: a normal at the
   * closed end of a surface is a normalised near-zero vector, so it differs between machines.
   */
  normals: boolean;
}

function quantised(values: ArrayLike<number>, precision: number): Int32Array {
  const out = new Int32Array(values.length);
  for (let i = 0; i < values.length; i++) out[i] = Math.round((values[i] ?? 0) * precision);
  return out;
}

function addNumbers(hash: Hash, label: string, values: ArrayLike<number>, precision: number): void {
  hash.update(`${label}:${String(values.length)}|`);
  hash.update(new Uint8Array(quantised(values, precision).buffer));
}

function addAttribute(
  hash: Hash,
  label: string,
  attribute: Attribute | undefined,
  precision: number,
): void {
  if (!attribute) {
    hash.update(`${label}:none|`);
    return;
  }
  const values: number[] = [];
  for (let i = 0; i < attribute.count; i++) {
    values.push(attribute.getX(i));
    if (attribute.itemSize > 1) values.push(attribute.getY(i));
    if (attribute.itemSize > 2) values.push(attribute.getZ(i));
  }
  addNumbers(hash, label, values, precision);
}

function addMaterial(hash: Hash, material: Material | Material[]): void {
  for (const one of Array.isArray(material) ? material : [material]) {
    const props = one as Material & { roughness?: number; metalness?: number };
    hash.update(
      `material:${one.type}:${String(one.vertexColors)}:${String(props.roughness)}:${String(props.metalness)}|`,
    );
  }
}

function addMesh(hash: Hash, mesh: Mesh, options: DigestOptions): void {
  const { attributes, index } = mesh.geometry;
  addAttribute(hash, 'position', attributes.position, options.precision);
  addAttribute(hash, 'color', attributes.color, options.precision);
  if (options.normals) addAttribute(hash, 'normal', attributes.normal, options.precision);
  addNumbers(hash, 'index', index ? index.array : [], 1);
  addMaterial(hash, mesh.material);
  hash.update(`shadow:${String(mesh.castShadow)}:${String(mesh.receiveShadow)}|`);
}

function isMesh(node: Object3D): node is Mesh {
  return (node as Mesh).isMesh;
}

function addNode(
  hash: Hash,
  node: Object3D,
  ids: Map<Object3D, number>,
  options: DigestOptions,
): void {
  ids.set(node, ids.size);
  const joint: unknown = node.userData.joint;
  hash.update(
    `node:${node.type}:${String(node.children.length)}:${String(node.visible)}:${String(joint)}|`,
  );
  const { position, quaternion, scale } = node;
  addNumbers(
    hash,
    'transform',
    [...position.toArray(), ...quaternion.toArray(), ...scale.toArray()],
    options.precision,
  );
  if (isMesh(node)) addMesh(hash, node, options);
  for (const child of node.children) addNode(hash, child, ids, options);
}

/** Joints become their position in the tree; numbers are rounded like the vertices. */
function addBound(hash: Hash, value: unknown, ids: Map<Object3D, number>, precision: number): void {
  if (value === null || value === undefined) hash.update('null|');
  else if (typeof value === 'number') hash.update(`${String(Math.round(value * precision))}|`);
  else if (typeof value === 'function') hash.update('function|');
  else if (Array.isArray(value)) {
    hash.update(`[${String(value.length)}`);
    for (const item of value) addBound(hash, item, ids, precision);
  } else if (typeof value === 'object' && ids.has(value as Object3D)) {
    hash.update(`#${String(ids.get(value as Object3D))}|`);
  } else if (typeof value === 'object') {
    for (const [key, item] of Object.entries(value).sort(([a], [b]) => a.localeCompare(b))) {
      hash.update(`${key}=`);
      addBound(hash, item, ids, precision);
    }
  } else hash.update(`${JSON.stringify(value)}|`);
}

/** Where the face surface is, as the head decorator of a robot sees it. */
const FACE_SAMPLES: [number, number][] = [];
for (let x = -0.6; x <= 0.6; x += 0.15) {
  for (let y = 0; y <= 1.25; y += 0.125) FACE_SAMPLES.push([x, y]);
}

/**
 * Feeds everything the rig builds for `look` to `hash`. Without `decorate` the head gets a
 * stand-in that adds no parts; a caller passes the real one (the robot's) to pin its parts.
 */
export function digestLook(
  look: AvatarAppearance,
  options: DigestOptions,
  hash: Hash,
  decorate?: HeadDecorator,
): void {
  const face: number[] = [];
  let decorated: Object3D | null = null;
  const rig = createAvatar(look, (head, faceZ) => {
    decorated = head;
    for (const [x, y] of FACE_SAMPLES) face.push(faceZ(x, y));
    decorate?.(head, faceZ);
  });
  try {
    const ids = new Map<Object3D, number>();
    addNode(hash, rig.root, ids, options);
    addNumbers(hash, 'face', face, options.precision);
    addBound(hash, { decorated, bindings: rig.bindings }, ids, options.precision);
    const skirt: unknown = rig.bindings.skirt?.userData.skirt;
    addBound(hash, skirt, ids, options.precision);
  } finally {
    rig.dispose();
  }
}

/** A small repeatable generator, so the looks are the same on every run. */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SLOTS = Object.keys(avatarChoices) as AvatarSlot[];
const COLOR_FIELDS = [
  'color',
  'bottomColor',
  'shoeColor',
  'hairColor',
  'dyeColor',
  'eyeColor',
  'gearColor',
  'eyewearColor',
  'earringColor',
  'neckColor',
] as const;
const LINKED_FIELDS = ['browColor', 'mustacheColor', 'beardColor'] as const;
const COLORS = ['#ec813f', '#72b6cc', '#e6dfcb', '#292935', '#bd485c', '#d3a467', '#397d84'];

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const a = out[i] as T;
    out[i] = out[j] as T;
    out[j] = a;
  }
  return out;
}

function pick<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)] as T;
}

/**
 * Looks in rounds. Within a round every option of every slot is worn at least once, in an
 * order of its own per slot, so each round pairs the options differently.
 */
export function goldenLooks(rounds: number, seed = 20261209): AvatarAppearance[] {
  const random = seeded(seed);
  const size = Math.max(...SLOTS.map((slot) => avatarChoices[slot].length));
  const looks: AvatarAppearance[] = [];
  for (let round = 0; round < rounds; round++) {
    const orders = SLOTS.map((slot) => shuffled(avatarChoices[slot], random));
    for (let i = 0; i < size; i++) {
      const look: Record<string, string> = { ...defaultAvatar(false) };
      SLOTS.forEach((slot, s) => {
        const order = orders[s] ?? [];
        look[slot] = order[i % order.length] ?? '';
      });
      if (round > 0) {
        for (const field of COLOR_FIELDS) look[field] = pick(COLORS, random);
        for (const field of LINKED_FIELDS)
          look[field] = random() < 0.5 ? 'match' : pick(COLORS, random);
      }
      looks.push(look as AvatarAppearance);
    }
  }
  return looks;
}
