import { Matrix4, Mesh, Vector3, type BufferGeometry, type Object3D } from 'three';
import { at, attribute, type Vec3 } from './kit';

/** A body build: how the body is scaled, and the head on top of it. */
export const builds: readonly { id: string; body: Vec3; head: number }[] = [
  { id: 'classic', body: [1, 1, 1], head: 1 },
  { id: 'petite', body: [0.88, 0.87, 0.9], head: 1.04 },
  { id: 'tall', body: [0.96, 1.15, 0.98], head: 0.935 },
  { id: 'broad', body: [1.2, 1.03, 1.13], head: 0.94 },
  { id: 'slender', body: [0.84, 1.06, 0.88], head: 1.025 },
  { id: 'compact', body: [1.15, 0.91, 1.14], head: 0.965 },
  { id: 'chibi', body: [0.96, 0.83, 0.96], head: 1.17 },
];
/** A head shape: its scale, and how much wider the jaw and the cheeks are. */
export const faceShapes: readonly { id: string; scale: Vec3; jaw: number; cheek: number }[] = [
  { id: 'classic', scale: [1, 1, 1], jaw: 0, cheek: 0 },
  { id: 'round', scale: [1.07, 0.91, 1.04], jaw: 0.06, cheek: 0.03 },
  { id: 'oval', scale: [0.9, 1.09, 1], jaw: 0, cheek: 0.01 },
  { id: 'square', scale: [1.04, 0.96, 1.04], jaw: 0.29, cheek: 0 },
  { id: 'heart', scale: [1.05, 1.01, 0.97], jaw: -0.23, cheek: -0.01 },
  { id: 'diamond', scale: [0.96, 1.04, 0.99], jaw: -0.14, cheek: 0.15 },
  { id: 'long', scale: [0.9, 1.15, 0.97], jaw: 0.16, cheek: -0.04 },
];

/** Widens every vertex of the head around the jaw and around the cheeks. */
function widen(head: Object3D, jawGain: number, cheekGain: number): void {
  head.updateWorldMatrix(true, true);
  const inverse = head.matrixWorld.clone().invert(),
    toHead = new Matrix4(),
    toPiece = new Matrix4(),
    p = new Vector3();
  head.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const g = node.geometry as BufferGeometry,
      coords = attribute(g, 'position');
    toHead.multiplyMatrices(inverse, node.matrixWorld);
    toPiece.copy(toHead).invert();
    for (let i = 0; i < coords.count; i++) {
      p.fromBufferAttribute(coords, i).applyMatrix4(toHead);
      const jaw = Math.exp(-((p.y - 0.16) ** 2) / 0.06),
        cheek = Math.exp(-((p.y - 0.47) ** 2) / 0.045);
      p.x *= 1 + jawGain * jaw + cheekGain * cheek;
      p.applyMatrix4(toPiece);
      coords.setXYZ(i, p.x, p.y, p.z);
    }
    g.computeVertexNormals();
    g.computeBoundingSphere();
    g.boundingBox = null;
  });
}

// Deform the assembled head so that the eyes, jaw hair and eyewear follow its
// contour. Meshes own their buffers after batching. Joint pivots remain animated.
export function shapeHead(head: Object3D, id: string): void {
  const shape = faceShapes.find((s) => s.id === id) ?? at(faceShapes, 0);
  if (shape.id === 'classic') return;
  if (shape.jaw !== 0 || shape.cheek !== 0) widen(head, shape.jaw, shape.cheek);
  head.scale.multiply(new Vector3(...shape.scale));
}

export function shapeBody(movement: Object3D, head: Object3D, id: string): void {
  const b = builds.find((s) => s.id === id) ?? at(builds, 0);
  movement.scale.set(...b.body);
  head.scale.multiplyScalar(b.head);
}
