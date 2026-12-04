import { expect, test } from 'bun:test';
import { createAvatar, type OrbitRig } from '@geoaissr/orbit-rig';
import { Box3, Vector3, type Object3D } from 'three';
import { defaultAvatar, type AvatarGesture } from '../../../../shared/avatar';
import { poseRig } from './pose';
import { nextMotion } from './timeline';
import { gestureDuration, type OrbitGesture, type StageState } from './types';

const still = { yaw: 0, reduced: false, gazeX: 0, gazeY: 0 };
const at = (part: Object3D): Vector3 => part.getWorldPosition(new Vector3());
/** Height of the lowest point of the hips and legs: 0 on the floor. */
const lowest = (rig: OrbitRig): number => new Box3().setFromObject(rig.bindings.pelvis, true).min.y;
/** The left or the right one of a pair of limbs. */
function limb<T>(pair: readonly T[], side: 0 | 1): T {
  const part = pair[side];
  if (!part) throw new Error('The rig has no limb ' + String(side));
  return part;
}
/** How far apart two sets of points are on the floor, at most. */
const slid = (from: Vector3[], to: Vector3[]): number =>
  Math.max(...to.map((p, i) => Math.hypot(p.x - (from[i]?.x ?? 0), p.z - (from[i]?.z ?? 0))));

/** One press of `kind` at time 0, shown frame by frame; the figure stands once it is over. */
function player(rig: OrbitRig, kind: AvatarGesture, yaw = 0): (ms: number) => void {
  return (ms) => {
    const playing = ms >= 0 && ms < gestureDuration[kind];
    poseRig(rig, { ...still, yaw, gesture: playing ? { kind, at: 0 } : null }, ms, 5 + ms / 1000);
    rig.root.updateMatrixWorld(true);
  };
}

test('the rendered rig turns halfway at mid-spin and holds its chosen facing in reduced motion', () => {
  const appearance = defaultAvatar(false);
  const at = 10_000;
  const yaw = 0.35;
  const state: StageState = {
    appearance,
    gesture: { kind: 'spin', at },
    yaw,
    reduced: false,
    gazeX: 0,
    gazeY: 0,
    width: 108,
    height: 160,
    visible: true,
  };
  const rig = createAvatar(appearance);
  try {
    const halfway = at + gestureDuration.spin / 2;
    poseRig(rig, state, halfway, 2);
    expect(rig.root.rotation.y).toBeCloseTo(yaw + Math.PI, 8);
    poseRig(rig, state, at + gestureDuration.spin, 3);
    expect(rig.root.rotation.y).toBe(yaw);
    state.reduced = true;
    for (const progress of [0.25, 0.5, 0.75]) {
      poseRig(rig, state, at + progress * gestureDuration.spin, 4 + progress);
      expect(rig.root.rotation.y).toBe(yaw);
    }
  } finally {
    rig.dispose();
  }
});

test('a gesture pressed again keeps the raised hand up instead of dropping it', () => {
  const rig = createAvatar(defaultAvatar(false));
  const at = 50_000;
  const wrist = new Vector3();
  let gesture: OrbitGesture | null = null;
  // One display frame: the height of the higher hand.
  const frame = (ms: number): number => {
    poseRig(rig, { ...still, gesture }, at + ms, 5 + ms / 1000);
    rig.root.updateMatrixWorld(true);
    return Math.max(...rig.bindings.arms.map((arm) => arm.wrist.getWorldPosition(wrist).y));
  };
  try {
    const resting = frame(-16);
    gesture = nextMotion(null, 'wave', at);
    for (let ms = 0; ms < 1200; ms += 16) frame(ms);
    const waving = frame(1200) - resting;
    expect(waving).toBeGreaterThan(0.5);
    gesture = nextMotion(gesture, 'wave', at + 1200);
    let lowest = Infinity;
    for (let ms = 1216; ms < 3000; ms += 16) lowest = Math.min(lowest, frame(ms) - resting);
    // Starting over would bring the hand down to the hip before it rose again.
    expect(lowest).toBeGreaterThan(0.8 * waving);
  } finally {
    rig.dispose();
  }
});

test('a flip turns the figure once around in the air and lands it on its feet', () => {
  const rig = createAvatar(defaultAvatar(false));
  const { movement } = rig.bindings;
  const yaw = 0.35;
  const flip: OrbitGesture = { kind: 'flip', at: 0 };
  const duration = gestureDuration.flip;
  try {
    let turned = 0;
    for (let ms = 0; ms <= duration + 600; ms += 16) {
      const gesture = ms < duration ? flip : null;
      poseRig(rig, { ...still, yaw, gesture }, ms, 5 + ms / 1000);
      turned = Math.min(turned, movement.rotation.x);
      if (Math.abs(ms - 0.465 * duration) < 8) {
        // Halfway through the air: upside down, well off the floor, at a three-quarter view.
        expect(movement.rotation.x).toBeCloseTo(-Math.PI, 0);
        expect(movement.position.y).toBeGreaterThan(0.5);
        expect(rig.root.rotation.y).toBeCloseTo(0.92, 2);
      }
    }
    expect(turned).toBeLessThan(-1.95 * Math.PI);
    expect(movement.rotation.x).toBe(0);
    for (const offset of movement.position.toArray()) expect(offset).toBeCloseTo(0, 6);
    expect(rig.root.rotation.y).toBeCloseTo(yaw, 2);
  } finally {
    rig.dispose();
  }
});

test('a split slides the feet apart and rests the legs on the floor', () => {
  const rig = createAvatar(defaultAvatar(false));
  const { pelvis, legs } = rig.bindings;
  const point = new Vector3();
  const frame = (ms: number, gesture: OrbitGesture | null): void => {
    poseRig(rig, { ...still, gesture }, ms, 5 + ms / 1000);
    rig.root.updateMatrixWorld(true);
  };
  try {
    frame(-16, null);
    const standing = pelvis.getWorldPosition(point).y;
    for (let ms = 0; ms <= 1500; ms += 16) {
      frame(ms, { kind: 'split', at: 0 });
      // The legs touch the floor all the way down: they neither float nor sink.
      expect(Math.abs(new Box3().setFromObject(pelvis, true).min.y)).toBeLessThan(0.01);
    }
    expect(pelvis.getWorldPosition(point).y).toBeLessThan(0.35 * standing);
    const feet = legs.map((leg) => leg.ankle.getWorldPosition(point).x);
    expect(Math.max(...feet) - Math.min(...feet)).toBeGreaterThan(1.3);
    for (let ms = 1516; ms <= gestureDuration.split + 300; ms += 16)
      frame(ms, ms < gestureDuration.split ? { kind: 'split', at: 0 } : null);
    expect(pelvis.getWorldPosition(point).y).toBeCloseTo(standing, 2);
  } finally {
    rig.dispose();
  }
});

test('a spinning kick turns once on one planted foot and whips the other leg out', () => {
  const rig = createAvatar(defaultAvatar(false));
  const { legs, pelvis, movement } = rig.bindings;
  const duration = gestureDuration.kick;
  const yaw = 0.35;
  const foot = (side: 0 | 1): Vector3 =>
    legs[side]?.ankle.getWorldPosition(new Vector3()) ?? new Vector3();
  const frame = (ms: number): void => {
    const gesture: OrbitGesture | null = ms >= 0 && ms < duration ? { kind: 'kick', at: 0 } : null;
    poseRig(rig, { ...still, yaw, gesture }, ms, 5 + ms / 1000);
    rig.root.updateMatrixWorld(true);
  };
  try {
    frame(-16);
    const planted = foot(0);
    const hips = pelvis.getWorldPosition(new Vector3()).y;
    let highest = 0;
    let turned = 0;
    for (let ms = 0; ms <= duration + 400; ms += 16) {
      frame(ms);
      turned = Math.max(turned, movement.rotation.y);
      // The standing foot never slides or leaves the floor, whatever the hips do above it.
      const at = foot(0);
      expect(Math.hypot(at.x - planted.x, at.z - planted.z)).toBeLessThan(0.03);
      expect(Math.abs(new Box3().setFromObject(pelvis, true).min.y)).toBeLessThan(0.01);
      highest = Math.max(highest, foot(1).y);
    }
    expect(turned).toBeCloseTo(2 * Math.PI, 2);
    // The kicking foot rises above the hips.
    expect(highest).toBeGreaterThan(hips);
    expect(movement.rotation.y).toBe(0);
    expect(movement.position.x).toBe(0);
    expect(foot(1).distanceTo(foot(0))).toBeCloseTo(0.44, 1);
  } finally {
    rig.dispose();
  }
});

test('reduced motion replaces a stunt with a pose that stays on its feet', () => {
  const rig = createAvatar(defaultAvatar(false));
  try {
    const state = { ...still, yaw: 0.35, reduced: true };
    const framing = poseRig(rig, { ...state, gesture: { kind: 'flip', at: 0 } }, 600, 7);
    expect(rig.bindings.movement.rotation.toArray().slice(0, 3)).toEqual([0, 0, 0]);
    expect(rig.root.rotation.y).toBe(0.35);
    expect(framing.hold).toBe(0);
  } finally {
    rig.dispose();
  }
});

test('a gym squat sinks the hips over planted feet with the arms held out in front', () => {
  const rig = createAvatar(defaultAvatar(false));
  const { pelvis, chest, legs, arms } = rig.bindings;
  const duration = gestureDuration.squat;
  const frame = player(rig, 'squat');
  const local = (part: Object3D): Vector3 => rig.root.worldToLocal(at(part));
  try {
    frame(-16);
    const standing = at(pelvis).y;
    let feet: Vector3[] | null = null;
    let hips = standing;
    for (let ms = 0; ms <= duration + 400; ms += 16) {
      frame(ms);
      hips = Math.min(hips, at(pelvis).y);
      if (Math.abs(ms - duration / 2) < 8) {
        // At the bottom the hands are out in front of the chest, at shoulder height.
        for (const arm of arms) {
          const hand = local(arm.wrist);
          expect(hand.z - local(chest).z).toBeGreaterThan(0.7);
          expect(hand.y - local(arm.upper).y).toBeCloseTo(0, 1);
        }
      }
      // Between the hop that turns the figure side-on and the one that turns it back.
      if (ms < 0.25 * duration || ms > 0.78 * duration) continue;
      const now = legs.map((leg) => at(leg.ankle));
      feet ??= now;
      expect(slid(feet, now)).toBeLessThan(0.015);
      expect(Math.abs(lowest(rig))).toBeLessThan(0.01);
    }
    expect(hips).toBeLessThan(0.65 * standing);
    expect(at(pelvis).y).toBeCloseTo(standing, 2);
    expect(rig.root.rotation.y).toBeCloseTo(0, 2);
  } finally {
    rig.dispose();
  }
});

test('jumping jacks hop the feet apart and together, landing on the floor each time', () => {
  const rig = createAvatar(defaultAvatar(false));
  const { head, legs, arms, movement } = rig.bindings;
  const frame = player(rig, 'jacks');
  const gap = (): number => Math.abs(at(limb(legs, 0).ankle).x - at(limb(legs, 1).ankle).x);
  try {
    frame(-16);
    const together = gap();
    let hops = 0;
    let airborne = false;
    let peak = 0;
    let widest = 0;
    let hands = 0;
    for (let ms = 0; ms <= gestureDuration.jacks + 400; ms += 16) {
      frame(ms);
      const height = lowest(rig);
      // The feet never sink into the floor.
      expect(height).toBeGreaterThan(-0.012);
      if (height > 0.03 && !airborne) hops++;
      airborne = height > 0.03;
      peak = Math.max(peak, height);
      widest = Math.max(widest, gap());
      hands = Math.max(hands, Math.min(...arms.map((arm) => at(arm.wrist).y)) - at(head).y);
    }
    // One press is two jacks: out and back, twice. Each hop is as low as its airtime allows.
    expect(hops).toBe(4);
    expect(peak).toBeGreaterThan(0.12);
    expect(peak).toBeLessThan(0.25);
    expect(widest).toBeGreaterThan(1.8 * together);
    // Both hands go up beside the head.
    expect(hands).toBeGreaterThan(0.15);
    expect(gap()).toBeCloseTo(together, 2);
    for (const offset of movement.position.toArray()) expect(offset).toBeCloseTo(0, 6);
  } finally {
    rig.dispose();
  }
});

test('boxing gloves go on for the bout only, over feet that stay planted', () => {
  const rig = createAvatar(defaultAvatar(false));
  const { chest, legs, arms } = rig.bindings;
  const yaw = 0.35;
  const frame = player(rig, 'box', yaw);
  const gloved = (): boolean[] => arms.map((arm) => arm.glove.visible);
  const bare = (): boolean[] => arms.map((arm) => arm.fingers.visible && arm.thumb.visible);
  const reach = (side: 0 | 1): number =>
    rig.root.worldToLocal(at(limb(arms, side).wrist)).z - rig.root.worldToLocal(at(chest)).z;
  try {
    frame(-16);
    expect([gloved(), bare()]).toEqual([
      [false, false],
      [true, true],
    ]);
    let feet: Vector3[] | null = null;
    const punched = [0, 0];
    for (let ms = 0; ms <= gestureDuration.box + 400; ms += 16) {
      frame(ms);
      // The fists knock together first; the bout is over before the gesture ends.
      if (ms < 250 || ms > 3150) expect(gloved()).toEqual([false, false]);
      if (ms < 700 || ms > 2800) continue;
      expect([gloved(), bare()]).toEqual([
        [true, true],
        [false, false],
      ]);
      // Side-on to the viewer, so that the punches show.
      expect(rig.root.rotation.y).toBeCloseTo(0.92, 2);
      const now = legs.map((leg) => at(leg.ankle));
      feet ??= now;
      expect(slid(feet, now)).toBeLessThan(0.012);
      expect(Math.abs(lowest(rig))).toBeLessThan(0.01);
      for (const side of [0, 1] as const) punched[side] = Math.max(punched[side] ?? 0, reach(side));
    }
    // Each hand throws a straight punch out to the full length of its arm.
    for (const far of punched) expect(far).toBeGreaterThan(0.75);
    expect(bare()).toEqual([true, true]);
    expect(rig.root.rotation.y).toBeCloseTo(yaw, 6);
  } finally {
    rig.dispose();
  }
});

test('clapping brings the palms together again and again', () => {
  const rig = createAvatar(defaultAvatar(false));
  const { arms } = rig.bindings;
  const frame = player(rig, 'clap');
  const palm = (side: 0 | 1): Vector3 =>
    limb(arms, side).wrist.localToWorld(new Vector3(0, -0.09, 0.014));
  try {
    let claps = 0;
    let shut = false;
    let apart = 0;
    for (let ms = 0; ms <= gestureDuration.clap; ms += 16) {
      frame(ms);
      const gap = palm(0).distanceTo(palm(1));
      apart = Math.max(apart, gap);
      // Two palms that touch are this far apart, centre to centre.
      if (gap < 0.2 && !shut) claps++;
      if (gap < 0.2) shut = true;
      else if (gap > 0.3) shut = false;
      // They meet and never pass through each other.
      expect(gap).toBeGreaterThan(0.14);
    }
    expect(claps).toBeGreaterThanOrEqual(5);
    expect(apart).toBeGreaterThan(0.45);
  } finally {
    rig.dispose();
  }
});

test('the squat dance stays on the floor and kicks each leg out in turn', () => {
  const rig = createAvatar(defaultAvatar(false));
  const { pelvis, legs } = rig.bindings;
  const frame = player(rig, 'prisyadka');
  const local = (part: Object3D): Vector3 => rig.root.worldToLocal(at(part));
  try {
    frame(-16);
    const standing = at(pelvis).y;
    let hips = standing;
    let kicking = -1;
    const kicks: number[] = [];
    for (let ms = 0; ms <= gestureDuration.prisyadka + 400; ms += 16) {
      frame(ms);
      // Down, through every kick and back up, the lowest foot rests on the floor.
      expect(Math.abs(lowest(rig))).toBeLessThan(0.012);
      hips = Math.min(hips, at(pelvis).y);
      const out = legs.findIndex((leg) => local(leg.ankle).z - local(pelvis).z > 0.35);
      if (out >= 0 && out !== kicking) kicks.push(out);
      kicking = out;
    }
    expect(hips).toBeLessThan(0.6 * standing);
    expect(kicks.length).toBeGreaterThanOrEqual(5);
    // The legs take turns: no leg kicks twice in a row.
    expect(kicks.every((leg, i) => i === 0 || leg !== kicks[i - 1])).toBe(true);
    expect(at(pelvis).y).toBeCloseTo(standing, 2);
  } finally {
    rig.dispose();
  }
});

test('a hand turn across the front does not throw a boxer over to the other side', () => {
  const rig = createAvatar(defaultAvatar(false));
  try {
    const gesture: OrbitGesture = { kind: 'box', at: 0 };
    let last: number | null = null;
    for (let ms = 0; ms <= 2000; ms += 16) {
      // The viewer drags the figure from a little to one side of the front to the other.
      const yaw = 0.2 - 0.4 * Math.min(1, Math.max(0, (ms - 1000) / 600));
      poseRig(rig, { ...still, yaw, gesture }, ms, 5 + ms / 1000);
      const turn = rig.root.rotation.y;
      if (last !== null) expect(Math.abs(turn - last)).toBeLessThan(0.2);
      if (ms > 700) expect(turn).toBeCloseTo(0.92, 2);
      last = turn;
    }
  } finally {
    rig.dispose();
  }
});
