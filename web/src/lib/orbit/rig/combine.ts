import {
  BufferAttribute,
  BufferGeometry,
  Matrix3,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type InterleavedBufferAttribute,
  type Material,
  type Object3D,
} from 'three';
import { commonGeometry, isJoint, isPart, type Part, type Surface } from './kit';

type Attribute = BufferAttribute | InterleavedBufferAttribute;

function attribute(geometry: BufferGeometry, name: string): Attribute {
  const found = geometry.getAttribute(name) as Attribute | undefined;
  if (!found) throw new Error(`A rig part has no ${name} attribute`);
  return found;
}

function surfaceMaterial(key: Surface): MeshStandardMaterial {
  return new MeshStandardMaterial({
    vertexColors: true,
    color: 0xffffff,
    roughness: key === 'gloss' ? 0.23 : key === 'metal' ? 0.36 : 0.68,
    metalness: key === 'metal' ? 0.44 : key === 'gloss' ? 0.035 : 0,
  });
}

/** What hangs on one joint: its own parts, the joints below it and the nodes to take off. */
interface Found {
  sources: Part[];
  joints: Object3D[];
  remove: Object3D[];
}

function scan(node: Object3D, removable: boolean, found: Found): void {
  if (isJoint(node)) {
    found.joints.push(node);
    return;
  }
  if (removable) found.remove.push(node);
  if (isPart(node)) found.sources.push(node);
  else for (const child of node.children) scan(child, false, found);
}

/** Room for the merged vertices of some parts. */
function buffers(parts: readonly Part[]) {
  let vertexCount = 0,
    indexCount = 0;
  for (const part of parts) {
    const count = attribute(part.geometry, 'position').count;
    vertexCount += count;
    indexCount += part.geometry.index ? part.geometry.index.count : count;
  }
  return {
    positions: new Float32Array(vertexCount * 3),
    normals: new Float32Array(vertexCount * 3),
    colors: new Float32Array(vertexCount * 3),
    indices: vertexCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount),
  };
}

/** One geometry of the parts, in the space of their joint and painted per vertex. */
function merge(parts: readonly Part[], inverse: Matrix4): BufferGeometry {
  const { positions, normals, colors, indices } = buffers(parts);
  let vertexOffset = 0,
    indexOffset = 0;
  const transform = new Matrix4(),
    normalTransform = new Matrix3();
  const vertex = new Vector3(),
    norm = new Vector3();
  for (const source of parts) {
    const geometry = source.geometry,
      position = attribute(geometry, 'position'),
      normal = attribute(geometry, 'normal');
    const col = source.userData.paint,
      paint = geometry.getAttribute('color') as Attribute | undefined;
    transform.multiplyMatrices(inverse, source.matrixWorld);
    normalTransform.getNormalMatrix(transform);
    for (let i = 0; i < position.count; i++) {
      const k = (vertexOffset + i) * 3;
      vertex.fromBufferAttribute(position, i).applyMatrix4(transform).toArray(positions, k);
      norm.fromBufferAttribute(normal, i).applyNormalMatrix(normalTransform).toArray(normals, k);
      colors[k] = paint ? paint.getX(i) : col.r;
      colors[k + 1] = paint ? paint.getY(i) : col.g;
      colors[k + 2] = paint ? paint.getZ(i) : col.b;
    }
    const index = geometry.index,
      n = index ? index.count : position.count;
    for (let i = 0; i < n; i++) indices[indexOffset++] = vertexOffset + (index ? index.getX(i) : i);
    vertexOffset += position.count;
    if (!commonGeometry.has(geometry)) geometry.dispose();
  }
  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(positions, 3));
  geom.setAttribute('normal', new BufferAttribute(normals, 3));
  geom.setAttribute('color', new BufferAttribute(colors, 3));
  geom.setIndex(new BufferAttribute(indices, 1));
  geom.computeBoundingSphere();
  return geom;
}

function flatten(anchor: Object3D, materials: Map<Surface, MeshStandardMaterial>): void {
  const found: Found = { sources: [], joints: [], remove: [] };
  for (const child of anchor.children.slice()) scan(child, true, found);
  for (const joint of found.joints) flatten(joint, materials);
  const buckets = new Map<Surface, Part[]>(),
    inverse = anchor.matrixWorld.clone().invert();
  for (const source of found.sources) {
    const key = source.userData.surface;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(source);
    else buckets.set(key, [source]);
  }
  for (const child of found.remove) anchor.remove(child);
  for (const [key, parts] of buckets) {
    let material = materials.get(key);
    if (!material) {
      material = surfaceMaterial(key);
      materials.set(key, material);
    }
    const part = new Mesh(merge(parts, inverse), material);
    part.castShadow = true;
    part.receiveShadow = false;
    anchor.add(part);
  }
}

/**
 * Merges the source parts of every joint into one vertex-coloured mesh per surface. The
 * figure shares one material per surface.
 */
export function combine<T extends Object3D>(parent: T): T {
  parent.updateMatrixWorld(true);
  flatten(parent, new Map());
  return parent;
}

export function disposeObject(root: Object3D): void {
  const mats = new Set<Material>();
  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    (obj.geometry as BufferGeometry).dispose();
    for (const one of (Array.isArray(obj.material) ? obj.material : [obj.material]) as Material[])
      mats.add(one);
  });
  mats.forEach((m) => {
    m.dispose();
  });
}
