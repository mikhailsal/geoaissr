import { Mesh, type BufferGeometry, type Object3D } from 'three';

/** Components of the 13 directions whose extremes bound a part: axes, edges, corners. */
const AXIS_X = [1, 0, 0, 1, 1, 1, 1, 0, 0, 1, 1, 1, 1];
const AXIS_Y = [0, 1, 0, 1, -1, 0, 0, 1, 1, 1, 1, -1, -1];
const AXIS_Z = [0, 0, 1, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1];
const AXES = AXIS_X.length;

export const isMesh = (part: Object3D): part is Mesh => part instanceof Mesh;

/** The vertices of a mesh that reach farthest along 26 directions. They bound it in any pose. */
function extremes(geometry: BufferGeometry): Float32Array {
  const position = geometry.getAttribute('position');
  const most = new Float64Array(AXES).fill(-Infinity);
  const least = new Float64Array(AXES).fill(Infinity);
  const found = new Uint32Array(AXES * 2);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    for (let axis = 0; axis < AXES; axis++) {
      const along = (AXIS_X[axis] ?? 0) * x + (AXIS_Y[axis] ?? 0) * y + (AXIS_Z[axis] ?? 0) * z;
      if (along > (most[axis] ?? 0)) {
        most[axis] = along;
        found[axis * 2] = i;
      }
      if (along < (least[axis] ?? 0)) {
        least[axis] = along;
        found[axis * 2 + 1] = i;
      }
    }
  }
  const points = new Float32Array(found.length * 3);
  found.forEach((vertex, slot) => {
    points.set([position.getX(vertex), position.getY(vertex), position.getZ(vertex)], slot * 3);
  });
  return points;
}

/** The bounding vertices of every mesh under `part`, each in its own mesh's frame. */
export function hullsUnder(part: Object3D): Map<Mesh, Float32Array> {
  const hulls = new Map<Mesh, Float32Array>();
  part.traverse((child) => {
    if (isMesh(child)) hulls.set(child, extremes(child.geometry));
  });
  return hulls;
}
