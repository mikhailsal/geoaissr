import { Euler, Matrix4, Mesh, Quaternion, Vector3, type Group, type Object3D } from 'three';
import type { OrbitArm, OrbitBindings } from './rig';
import type { ArmPose } from './skeleton';

const BANDS = 30;
const SECTORS = 36;
const TURN = 2 * Math.PI;
/** Distance kept between the middle of the palm and the surface, in body units. */
const MARGIN = 0.07;
/** The middle of the palm, in the wrist's own frame. */
export const PALM = new Vector3(0, -0.09, 0.014);

const isMesh = (part: Object3D): part is Mesh => part instanceof Mesh;
const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(high, value));

/**
 * The surface of a body part as its radius at each height and direction around its axis.
 * The rig bakes everything a joint carries into meshes in the joint's own frame, so the
 * vertices of its direct children give its surface. Include the uncompressed poncho,
 * which has a separate mesh in chest space and only moves inward.
 */
class Outline {
  private readonly radius = new Float32Array(BANDS * SECTORS);
  private readonly low: number;
  private readonly step: number;

  constructor(part: Group, layer: Group | null = null) {
    const points: number[] = [];
    let low = Infinity;
    let high = -Infinity;
    for (const child of layer ? [...part.children, ...layer.children] : part.children) {
      if (!isMesh(child)) continue;
      const position = child.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i++) {
        const y = position.getY(i);
        points.push(position.getX(i), y, position.getZ(i));
        low = Math.min(low, y);
        high = Math.max(high, y);
      }
    }
    this.low = low;
    this.step = Math.max(1e-6, (high - low) / BANDS);
    const raw = new Float32Array(BANDS * SECTORS);
    for (let i = 0; i < points.length; i += 3) {
      const x = points[i] ?? 0;
      const z = points[i + 2] ?? 0;
      const band = clamp(Math.floor(((points[i + 1] ?? 0) - low) / this.step), 0, BANDS - 1);
      const sector = Math.floor((Math.atan2(x, z) / TURN + 1) * SECTORS) % SECTORS;
      const cell = band * SECTORS + sector;
      raw[cell] = Math.max(raw[cell] ?? 0, Math.hypot(x, z));
    }
    // A neighbouring sector covers the gaps a coarse mesh leaves.
    for (let band = 0; band < BANDS; band++) {
      for (let sector = 0; sector < SECTORS; sector++) {
        const at = (offset: number): number =>
          raw[band * SECTORS + ((sector + offset + SECTORS) % SECTORS)] ?? 0;
        this.radius[band * SECTORS + sector] = Math.max(at(-1), at(0), at(1));
      }
    }
  }

  private cell(band: number, sector: number): number {
    if (band < 0 || band >= BANDS) return 0;
    return this.radius[band * SECTORS + ((sector + SECTORS) % SECTORS)] ?? 0;
  }

  /** Radius of the surface at height `y` in the direction of (`x`, `z`). */
  private surface(x: number, y: number, z: number): number {
    const b = (y - this.low) / this.step - 0.5;
    const s = (Math.atan2(x, z) / TURN + 1) * SECTORS - 0.5;
    const band = Math.floor(b);
    const sector = Math.floor(s);
    const fb = b - band;
    const fs = s - sector;
    const near = this.cell(band, sector) * (1 - fs) + this.cell(band, sector + 1) * fs;
    const far = this.cell(band + 1, sector) * (1 - fs) + this.cell(band + 1, sector + 1) * fs;
    return near * (1 - fb) + far * fb;
  }

  /** Writes to `out` the move that takes `point` just outside the surface. */
  clear(point: Vector3, margin: number, out: Vector3): boolean {
    const surface = this.surface(point.x, point.y, point.z);
    if (surface <= 0) return false;
    const reach = Math.hypot(point.x, point.z);
    const wanted = surface + margin * Math.min(1, surface / 0.1);
    if (reach >= wanted) return false;
    if (reach < 1e-4) out.set(0, 0, wanted);
    else out.set(point.x, 0, point.z).multiplyScalar((wanted - reach) / reach);
    return true;
  }
}

/** Keeps the hands on the outside of the head and the torso, whatever the look. */
export class Reach {
  private readonly head: Outline;
  private readonly chest: Outline;
  private readonly headInverse = new Matrix4();
  private readonly euler = new Euler();
  private readonly upper = new Quaternion();
  private readonly lower = new Quaternion();
  private readonly hand = new Quaternion();
  private readonly swing = new Quaternion();
  private readonly elbow = new Vector3();
  private readonly wrist = new Vector3();
  private readonly palm = new Vector3();
  private readonly shift = new Vector3();
  private readonly a = new Vector3();
  private readonly b = new Vector3();

  constructor(private readonly joints: OrbitBindings) {
    this.head = new Outline(joints.head);
    this.chest = new Outline(joints.chest, joints.poncho);
  }

  /** Call once per frame after the head has been posed. */
  prepare(): void {
    this.joints.head.updateMatrix();
    this.headInverse.copy(this.joints.head.matrix).invert();
  }

  /** How far the palm must move, in chest space, to leave the torso and the head. */
  private escape(margin: number): boolean {
    const { shift, a, b } = this;
    shift.set(0, 0, 0);
    let moved = this.chest.clear(this.palm, margin, a);
    if (moved) shift.copy(a);
    const head = this.joints.head;
    a.copy(this.palm).add(shift).applyMatrix4(this.headInverse);
    if (this.head.clear(a, margin / Math.max(0.5, head.scale.x), b)) {
      b.add(a).applyMatrix4(head.matrix).sub(this.palm);
      shift.copy(b);
      moved = true;
    }
    return moved;
  }

  /**
   * Pose one arm, bending it so the palm stays outside the body. `padding` keeps it further
   * out, for a hand that wears something.
   */
  place(arm: OrbitArm, pose: ArmPose, padding = 0): void {
    const { euler, upper, lower, hand, elbow, wrist, palm, a, b } = this;
    const shoulder = arm.upper.position;
    const upperLength = arm.lower.position.length();
    const foreLength = arm.wrist.position.length();
    upper.setFromEuler(euler.set(pose.ax, pose.ay, pose.az, 'ZXY'));
    let bend = pose.ex;
    for (let pass = 0; pass < 2; pass++) {
      lower.setFromEuler(euler.set(bend, pose.ey, pose.ez, 'ZXY'));
      elbow.copy(arm.lower.position).applyQuaternion(upper).add(shoulder);
      hand.multiplyQuaternions(upper, lower);
      wrist.copy(arm.wrist.position).applyQuaternion(hand).add(elbow);
      hand.multiply(this.swing.setFromEuler(euler.set(pose.wx, pose.wy, pose.wz, 'ZXY')));
      palm.copy(PALM).applyQuaternion(hand).add(wrist);
      if (!this.escape(MARGIN + padding)) break;
      // Re-solve the two bones for the moved wrist, keeping the elbow where it pointed.
      a.copy(wrist).add(this.shift).sub(shoulder);
      const span = clamp(
        a.length(),
        Math.abs(upperLength - foreLength) + 0.02,
        upperLength + foreLength - 0.004,
      );
      const fold =
        (span * span - upperLength * upperLength - foreLength * foreLength) /
        (2 * upperLength * foreLength);
      bend = -Math.acos(clamp(fold / Math.cos(pose.ez), -1, 1));
      lower.setFromEuler(euler.set(bend, pose.ey, pose.ez, 'ZXY'));
      b.copy(arm.wrist.position).applyQuaternion(lower).add(arm.lower.position);
      b.applyQuaternion(upper).normalize();
      upper.premultiply(this.swing.setFromUnitVectors(b, a.normalize()));
    }
    arm.upper.quaternion.copy(upper);
    arm.lower.rotation.set(bend, pose.ey, pose.ez, 'ZXY');
    arm.wrist.rotation.set(pose.wx, pose.wy, pose.wz, 'ZXY');
  }
}
