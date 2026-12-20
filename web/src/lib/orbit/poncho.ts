import { Vector3, type BufferAttribute, type Group } from 'three';
import { isMesh } from './hull';
import type { OrbitArm } from './rig';

/** Overlapping balls along a sleeve, including room for the trim between mesh rows. */
const upper = [0.142, 0.142, 0.138, 0.134, 0.127, 0.121];
// Longer triangles across the forearm need extra clearance between their corners.
const lower = [0.129, 0.129, 0.126, 0.12, 0.115, 0.106];

/** Press the cloth inward where a sleeve rests against it, without changing the pose. */
export class Poncho {
  private readonly index: BufferAttribute;
  private readonly normal: BufferAttribute;
  private readonly moved: Uint8Array;
  private readonly dirty: Uint8Array;
  private readonly edge = new Vector3();
  private readonly face = new Vector3();
  private readonly sum = new Vector3();
  private initialized = false;
  private readonly seams: [number, number][] = [];
  private readonly position: BufferAttribute;
  private readonly cut: Float32Array;
  private readonly radial: Float32Array;
  private readonly scale: Float32Array;
  private readonly elbow = new Vector3();
  private readonly wrist = new Vector3();
  private readonly center = new Vector3();

  constructor(layer: Group) {
    const mesh = layer.children.find(isMesh);
    if (!mesh) throw new Error('Missing poncho cloth');
    if (!mesh.geometry.index) throw new Error('Missing poncho triangles');
    this.index = mesh.geometry.index;
    this.position = mesh.geometry.getAttribute('position') as BufferAttribute;
    this.normal = mesh.geometry.getAttribute('normal') as BufferAttribute;
    this.moved = new Uint8Array(this.position.count);
    this.dirty = new Uint8Array(this.position.count);
    this.cut = new Float32Array(this.position.array);
    this.scale = new Float32Array(this.position.count);
    this.radial = new Float32Array(this.position.count);
    const first = new Map<string, number>();
    for (let i = 0; i < this.position.count; i++) {
      // Wrapped grid rows share a position but not an index across the seam.
      const key = new Vector3()
        .fromBufferAttribute(this.position, i)
        .toArray()
        .map((v) => Math.round(v * 1e6))
        .join(',');
      const other = first.get(key);
      if (other === undefined) first.set(key, i);
      else this.seams.push([other, i]);
      this.radial[i] = Math.hypot(this.position.getX(i), this.position.getZ(i));
    }
  }

  drape(arms: OrbitArm[]): void {
    const { elbow, wrist, position, scale, cut } = this;
    scale.fill(1);
    for (const arm of arms) {
      arm.upper.updateMatrix();
      arm.lower.updateMatrix();
      elbow.copy(arm.lower.position).applyMatrix4(arm.upper.matrix);
      wrist.copy(arm.wrist.position).applyMatrix4(arm.lower.matrix).applyMatrix4(arm.upper.matrix);
      this.sleeve(arm.upper.position, elbow, upper);
      this.sleeve(elbow, wrist, lower);
    }
    let changed = false;
    this.moved.fill(0);
    for (let i = 0; i < position.count; i++) {
      const k = scale[i] ?? 1;
      // Compare the values the float32 buffer actually stores.
      const x = Math.fround((cut[3 * i] ?? 0) * k);
      const z = Math.fround((cut[3 * i + 2] ?? 0) * k);
      if (position.getX(i) === x && position.getZ(i) === z) continue;
      position.setX(i, x);
      position.setZ(i, z);
      this.moved[i] = 1;
      changed = true;
    }
    if (changed) position.needsUpdate = true;
    if (!changed && this.initialized) return;
    this.updateNormals();
    this.initialized = true;
  }

  /** Every corner of a changed triangle needs a new normal, even if only one moved. */
  private markNormals(): void {
    const { index, moved, dirty } = this;
    dirty.fill(0);
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      const b = index.getX(i + 1);
      const c = index.getX(i + 2);
      if (moved[a] || moved[b] || moved[c]) dirty[a] = dirty[b] = dirty[c] = 1;
    }
    // Rebuild both sides from their faces before averaging. Each group shares its first index.
    for (const [a, b] of this.seams) if (dirty[b]) dirty[a] = 1;
    for (const [a, b] of this.seams) if (dirty[a]) dirty[b] = 1;
  }

  private addFace(i: number): void {
    const n = this.sum.fromBufferAttribute(this.normal, i).add(this.face);
    this.normal.setXYZ(i, n.x, n.y, n.z);
  }

  private updateNormals(): void {
    const { index, position, normal, dirty, edge, face, sum } = this;
    if (this.initialized) this.markNormals();
    else dirty.fill(1);
    for (let i = 0; i < dirty.length; i++) if (dirty[i]) normal.setXYZ(i, 0, 0, 0);
    // Include unchanged neighbours in the same order as computeVertexNormals, preserving
    // the area weighting and float32 rounding of each contribution.
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i);
      const b = index.getX(i + 1);
      const c = index.getX(i + 2);
      if (!dirty[a] && !dirty[b] && !dirty[c]) continue;
      sum.fromBufferAttribute(position, b);
      edge.fromBufferAttribute(position, a).sub(sum);
      face.fromBufferAttribute(position, c).sub(sum).cross(edge);
      if (dirty[a]) this.addFace(a);
      if (dirty[b]) this.addFace(b);
      if (dirty[c]) this.addFace(c);
    }
    for (let i = 0; i < dirty.length; i++) {
      if (!dirty[i]) continue;
      const n = sum.fromBufferAttribute(normal, i).normalize();
      normal.setXYZ(i, n.x, n.y, n.z);
    }
    for (const [a, b] of this.seams) {
      if (!dirty[a]) continue;
      const n = this.center
        .fromBufferAttribute(normal, a)
        .add(this.elbow.fromBufferAttribute(normal, b))
        .normalize();
      normal.setXYZ(a, n.x, n.y, n.z);
      normal.setXYZ(b, n.x, n.y, n.z);
    }
    normal.needsUpdate = true;
  }

  private sleeve(from: Vector3, to: Vector3, radii: number[]): void {
    for (const [i, radius] of radii.entries()) {
      this.center.lerpVectors(from, to, i / (radii.length - 1));
      this.press(this.center, radius);
    }
  }

  /**
   * Limit each radial line of cloth to the near side of the ball. A parabola tangent
   * there rounds the transition instead of snapping at the silhouette of the sleeve.
   * At an angle to the ball, the squared distance grows by 2 * r * (distance - dot);
   * using the nearest possible r gives a conservative clearance for the whole ball.
   */
  private press(center: Vector3, radius: number): void {
    const distance = Math.hypot(center.x, center.z);
    const near = distance - radius;
    const { cut, scale, radial } = this;
    for (let i = 0; i < scale.length; i++) {
      const dy = (cut[3 * i + 1] ?? 0) - center.y;
      if (Math.abs(dy) > 2 * radius) continue;
      const r = radial[i] ?? 0;
      if (r <= near || !r) continue;
      const x = cut[3 * i] ?? 0;
      const z = cut[3 * i + 2] ?? 0;
      const dot = (x * center.x + z * center.z) / r;
      const limit = near + (dy * dy + 2 * near * (distance - dot)) / (2 * radius);
      scale[i] = Math.min(scale[i] ?? 1, Math.max(0, limit / r));
    }
  }
}
