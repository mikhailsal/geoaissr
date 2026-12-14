import { Vector3, type BufferAttribute, type BufferGeometry, type Group } from 'three';
import { isMesh } from './hull';
import type { OrbitArm } from './rig';

/** Overlapping balls along a sleeve, including room for the trim between mesh rows. */
const upper = [0.142, 0.142, 0.138, 0.134, 0.127, 0.121];
// Longer triangles across the forearm need extra clearance between their corners.
const lower = [0.129, 0.129, 0.126, 0.12, 0.115, 0.106];

/** Press the cloth inward where a sleeve rests against it, without changing the pose. */
export class Poncho {
  private readonly geometry: BufferGeometry;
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
    this.geometry = mesh.geometry;
    this.position = mesh.geometry.getAttribute('position') as BufferAttribute;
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
    for (let i = 0; i < position.count; i++) {
      const k = scale[i] ?? 1;
      position.setX(i, (cut[3 * i] ?? 0) * k);
      position.setZ(i, (cut[3 * i + 2] ?? 0) * k);
    }
    position.needsUpdate = true;
    this.geometry.computeVertexNormals();
    const normal = this.geometry.getAttribute('normal');
    for (const [a, b] of this.seams) {
      const n = this.center
        .fromBufferAttribute(normal, a)
        .add(this.elbow.fromBufferAttribute(normal, b))
        .normalize();
      normal.setXYZ(a, n.x, n.y, n.z);
      normal.setXYZ(b, n.x, n.y, n.z);
    }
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
