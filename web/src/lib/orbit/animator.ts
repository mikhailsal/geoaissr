import { Box3, Vector3, type Mesh } from 'three';
import type { OrbitBindings, OrbitRig } from './rig';
import { composePose, composeRoot } from './choreography';
import { hullsUnder } from './hull';
import { Poncho } from './poncho';
import { Reach } from './reach';
import { mixPose, restPose, SIDES, type Pose } from './skeleton';
import { Skirt } from './skirt';
import { FOOT_ROLL, TOE_OUT, type Build } from './stance';
import type { Acrobatic, RootMotion } from './stunts';
import { sampleMotion, showing } from './timeline';
import { gestureDuration, type StageState } from './types';

/** The part of the stage state that decides a pose. */
export type Performance = Pick<StageState, 'gesture' | 'yaw' | 'reduced' | 'gazeX' | 'gazeY'>;

/** What the camera has to show beyond the standing figure. */
export interface Framing {
  /** The stunt that needs room, and how much of that room to give, from 0 to 1. */
  stunt: Acrobatic | null;
  hold: number;
  /** The figure is turning over at the view the stunt holds, so only that view needs room. */
  tipped: boolean;
}

/** The three-quarter view of a flip: how far the figure faces away from the viewer. */
const QUARTER = 0.92;
/** How much further a gloved hand stays from the body than a bare one, and the size of a glove. */
const GLOVE_PADDING = 0.11;
const GLOVE_SIZE = 1.2;

/** A hold on the view weaker than this has let go. */
const RELEASED = 0.001;

const approach = (from: number, to: number, k: number): number => from + (to - from) * k;
/** An angle as the shortest signed way round, from minus half a turn to half a turn. */
const wrap = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));
const clamp1 = (value: number): number => Math.max(-1, Math.min(1, value));
const eyelid = (x: number, center: number, width: number): number =>
  Math.exp(-(((x - center) / width) ** 2));
/** Grows from nothing to full size, a little past it on the way. */
const popped = (n: number): number => 1 + 2.7 * (n - 1) ** 3 + 1.7 * (n - 1) ** 2;

/** Drives one character's joints: idle life, gestures, and the turns of the whole figure. */
export class Animator {
  private readonly joints: OrbitBindings;
  private readonly reach: Reach | null;
  /** Standing height of the figure in stage units, and where a foot stands under its hips. */
  private readonly height: number;
  private readonly stance: number;
  private readonly build: Build;
  private readonly pivot = new Vector3();
  private readonly point = new Vector3();
  /** The bounding points of the hips and legs, for resting them on the floor. */
  private legs: Map<Mesh, Float32Array> | null = null;
  /** Where each ankle stands at rest, for the foot a stunt keeps planted. */
  private readonly homes: Vector3[];
  private readonly poncho: Poncho | null;
  private readonly skirt: Skirt | null;
  private smoothed: Pose = restPose(0);
  private last: number | null = null;
  private gazeH = 0;
  private gazeV = 0;
  private expression = 0;
  /** The stunt's hold on the view and the frame is eased across presses. */
  private readonly framing: Framing = { stunt: null, hold: 0, tipped: false };
  private quarter = false;
  /** The three-quarter view the hold has chosen, kept until the hold lets go. */
  private view: number | null = null;

  constructor(
    private readonly rig: OrbitRig,
    reach = true,
  ) {
    this.joints = rig.bindings;
    rig.root.updateMatrixWorld(true);
    this.height = new Box3().setFromObject(rig.root).max.y;
    const { movement, pelvis, legs, skirt } = rig.bindings;
    this.stance = Math.abs(legs[1]?.upper.position.x ?? 0) * movement.scale.x * 1.15;
    const hips = pelvis.position.y * movement.scale.y;
    this.build = { scaleY: movement.scale.y, sway: Math.atan2(this.stance, hips) };
    this.reach = reach ? new Reach(rig.bindings) : null;
    this.poncho = this.joints.poncho ? new Poncho(this.joints.poncho) : null;
    this.skirt = skirt ? new Skirt(rig.bindings, skirt) : null;
    this.applyLegs(this.smoothed);
    rig.root.updateMatrixWorld(true);
    this.homes = legs.map((leg) =>
      rig.root.worldToLocal(leg.ankle.getWorldPosition(new Vector3())),
    );
  }

  /** Poses the rig and returns the room the camera has to give it. */
  pose(state: Performance, now: number, seconds: number): Framing {
    const sample = sampleMotion(state.gesture, now, state.reduced);
    let t = seconds;
    if (state.reduced) {
      // A still pose has no later frames to ease toward it.
      const shown = showing(state.gesture, now);
      t = 1.9 + (shown ? (0.45 * gestureDuration[shown.kind]) / 1000 : 0);
      this.last = null;
    }
    const elapsed = this.last === null ? Infinity : t - this.last;
    const jumped = Math.abs(elapsed) > 0.35;
    const ease = (rate: number): number =>
      jumped ? 1 : 1 - Math.exp(-Math.max(0, elapsed) * rate);
    const k = ease(29);
    this.last = state.reduced ? null : t;
    this.gazeH = approach(this.gazeH, clamp1(state.gazeX), k * 0.7);
    this.gazeV = approach(this.gazeV, clamp1(state.gazeY), k * 0.7);
    const target = composePose(t, sample, this.build);
    target.body.headPitch -= 0.1 * this.gazeV;
    target.body.headYaw += 0.24 * this.gazeH;
    mixPose(this.smoothed, target, k);
    const root = composeRoot(sample);
    this.frame(root, ease(16));
    this.rig.root.rotation.y = this.facing(state.yaw, target.body.quarter) + sample.yaw;
    this.applyBody(t, target, root);
    this.applyFace(t, target, k);
    this.applyArms();
    this.poncho?.drape(this.joints.arms);
    this.applyLegs(target);
    this.stand(target.body, root);
    this.skirt?.drape(this.rig.root.position.y);
    return this.framing;
  }

  private frame(root: RootMotion | null, k: number): void {
    const { framing } = this;
    if (root) {
      framing.stunt = root.kind;
      this.quarter = root.quarter;
    }
    framing.hold = approach(framing.hold, root?.hold ?? 0, k);
    framing.tipped = root !== null && Math.abs(Math.sin(root.pitch)) > 0.05;
  }

  /**
   * Turn to the nearest three-quarter view, front or back, by the shortest way: as far as a
   * stunt holds that view or the pose asks for it.
   */
  private facing(yaw: number, quarter: number): number {
    const hold = Math.min(1, Math.max(this.quarter ? this.framing.hold : 0, quarter));
    if (hold < RELEASED) {
      this.view = null;
      return yaw;
    }
    // Chosen once per hold: a hand turn across the front must not throw the figure over.
    if (this.view === null) {
      const turned = wrap(yaw);
      const side = turned >= 0 ? 1 : -1;
      this.view = side * (Math.abs(turned) <= Math.PI / 2 ? QUARTER : Math.PI - QUARTER);
    }
    return yaw + wrap(this.view - yaw) * hold;
  }

  private applyBody(t: number, target: Pose, root: RootMotion | null): void {
    const { movement, chest, head, pelvis } = this.joints;
    const { body } = this.smoothed;
    movement.position.set(0, body.rise, 0);
    movement.rotation.set(0, 0, 0);
    if (root) {
      // Turn the figure about its middle, and carry that middle up over the plinth.
      const lever = root.pivot * this.height;
      movement.rotation.set(root.pitch, root.yaw, 0);
      this.pivot.set(0, lever, 0).applyEuler(movement.rotation);
      // With the hips over one foot, a turn about their own axis is a turn on that foot.
      movement.position.x = root.over * this.stance;
      movement.position.y += lever + root.lift * this.height - this.pivot.y;
      movement.position.z -= this.pivot.z;
    }
    chest.position.x = body.chestX;
    chest.position.y = body.chestY;
    chest.rotation.set(body.chestPitch, body.chestYaw, body.chestRoll);
    chest.scale.y = 1 + 0.0045 * Math.sin(t * 1.74 + 0.52);
    head.rotation.set(body.headPitch, body.headYaw, body.headRoll);
    // The hips follow the choreography exactly; the joints above them ease after it.
    const hips = target.body;
    pelvis.rotation.set(hips.pelvisPitch, hips.pelvisYaw, hips.pelvisRoll);
  }

  private applyFace(t: number, target: Pose, k: number): void {
    const { eyes, brows, mouth, smile, performanceShades } = this.joints;
    const { happy, squint, brows: raised, ponder, shades } = target.body;
    const tick = (t + 1.22) % 8.67;
    const blink = Math.max(
      eyelid(tick, 2.29, 0.074),
      eyelid(tick, 6.25, 0.079),
      eyelid(tick, 6.55, 0.064),
    );
    const drift = 0.013 * Math.tanh(Math.sin(t * 0.94 + 0.69) * 4.8) + 0.008 * Math.sin(t * 0.55);
    const lookUp =
      0.005 * Math.tanh(Math.sin(t * 0.76 + 0.26) * 4.8) + 0.011 * this.gazeV + 0.031 * ponder;
    const glance = drift + 0.021 * this.gazeH - 0.027 * ponder;
    eyes.forEach(({ s, eye, x, y, z }, i) => {
      eye.position.set(x + glance, y + lookUp, z - s * 0.22 * glance);
      const open = Math.max(0.055, (1 - 0.94 * blink) * (1 - squint));
      eye.scale.y = approach(eye.scale.y, open, k);
      const brow = brows[i];
      if (brow)
        brow.position.y = approach(brow.position.y, raised - (s > 0 ? 0.034 * ponder : 0), k);
    });
    this.expression = approach(this.expression, happy, k);
    mouth.visible = this.expression > 0.23;
    mouth.scale.set(0.72 + 0.35 * this.expression, Math.max(0.04, this.expression), 1);
    smile.visible = this.expression < 0.44;
    if (performanceShades) {
      performanceShades.visible = shades > 0.06;
      performanceShades.position.y = (1 - shades) * 0.17;
      performanceShades.position.z = (1 - shades) * 0.1;
      performanceShades.scale.setScalar(0.86 + 0.14 * shades);
    }
  }

  private applyArms(): void {
    this.reach?.prepare();
    const gloves = Math.max(0, Math.min(1, this.smoothed.body.gloves));
    for (const side of SIDES) {
      const arm = this.joints.arms[side];
      const pose = this.smoothed.arms[side];
      if (!arm) continue;
      arm.glove.visible = gloves > 0.02;
      arm.glove.scale.setScalar(GLOVE_SIZE * popped(gloves));
      arm.fingers.visible = arm.thumb.visible = gloves < 0.5;
      if (this.reach) this.reach.place(arm, pose, GLOVE_PADDING * gloves);
      else {
        arm.upper.rotation.set(pose.ax, pose.ay, pose.az, 'ZXY');
        arm.lower.rotation.set(pose.ex, pose.ey, pose.ez, 'ZXY');
        arm.wrist.rotation.set(pose.wx, pose.wy, pose.wz, 'ZXY');
      }
      arm.fingers.scale.y = 1 - pose.fist * 0.57;
      arm.fingers.rotation.x = -pose.fist * 0.66;
      arm.thumb.rotation.x = pose.thumb;
    }
  }

  private applyLegs(target: Pose): void {
    for (const side of SIDES) {
      const leg = this.joints.legs[side];
      const pose = this.smoothed.legs[side];
      if (!leg) continue;
      leg.upper.rotation.set(pose.legX, pose.legY, pose.legZ);
      leg.knee.rotation.x = pose.kneeX;
      // The foot rolls against the leg to stay flat, unless the pose asks otherwise.
      const roll = pose.footZ - target.legs[side].legZ * FOOT_ROLL;
      leg.ankle.rotation.set(pose.footX, leg.s * TOE_OUT + pose.footY, roll);
    }
  }

  /** The bounding points of what can rest on the floor: the hips and the legs, not a skirt. */
  private supports(): Map<Mesh, Float32Array> {
    const hulls = hullsUnder(this.joints.pelvis);
    for (const mesh of hulls.keys()) if (this.skirt?.owns(mesh)) hulls.delete(mesh);
    return hulls;
  }

  /**
   * Hold the legs where the floor holds them: the lowest point resting on it as far as the
   * pose asks, and the feet that carry the weight where they stood.
   */
  private stand({ ground, air, planted }: Pose['body'], root: RootMotion | null): void {
    const over = root?.over ?? 0;
    const pinned = Math.min(1, Math.max(planted, Math.abs(over)));
    if (ground <= 0 && pinned <= 0) return;
    const { movement } = this.joints;
    const { point, rig } = this;
    rig.root.updateMatrixWorld(true);
    if (ground > 0) {
      this.legs ??= this.supports();
      let low = Infinity;
      for (const [mesh, points] of this.legs) {
        for (let i = 0; i < points.length; i += 3)
          low = Math.min(low, point.fromArray(points, i).applyMatrix4(mesh.matrixWorld).y);
      }
      const floor = rig.root.position.y + air * this.height;
      movement.position.y -= (low - floor) * Math.min(1, ground);
    }
    if (pinned <= 0) return;
    // A stunt that stands on one foot pins that foot; otherwise both feet share the pin.
    const sides = over < 0 ? [0] : over > 0 ? [1] : SIDES;
    let x = 0;
    let z = 0;
    for (const side of sides) {
      const home = this.homes[side];
      const ankle = this.joints.legs[side]?.ankle;
      if (!home || !ankle) return;
      rig.root.worldToLocal(ankle.getWorldPosition(point));
      x += (home.x - point.x) / sides.length;
      z += (home.z - point.z) / sides.length;
    }
    movement.position.x += x * pinned;
    movement.position.z += z * pinned;
  }
}
