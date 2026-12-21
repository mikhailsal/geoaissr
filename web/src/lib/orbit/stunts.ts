import type { AvatarGesture } from '$shared/avatar';
import { hop, track } from './curves';
import { aim, SIDES, sideSign, type ArmPose, type Pose } from './skeleton';
import { squat, type Build } from './stance';
import { armExit, freeArmTrack, type Layer } from './timeline';
import { gestureDuration } from './types';
import { jacks, squatRep } from './workout';

/** The gestures that run as whole repetitions and may carry the whole figure. */
export const ACROBATICS = ['jump', 'flip', 'kick', 'squat', 'jacks'] as const;
export type Acrobatic = (typeof ACROBATICS)[number];
export const isAcrobatic = (kind: AvatarGesture): kind is Acrobatic =>
  (ACROBATICS as readonly AvatarGesture[]).includes(kind);

/** How a stunt carries the whole figure. Heights are fractions of the standing height. */
export interface RootMotion {
  kind: Acrobatic;
  /** Backward turn about the left-right axis through the middle of the body. */
  pitch: number;
  /** Height of that middle, and how far it has risen. */
  pivot: number;
  lift: number;
  /** Turn about the vertical axis through the hips. */
  yaw: number;
  /** How far the hips stand over one foot: -1 over the one at negative x, 1 over the other. */
  over: number;
  /** Show the stunt at a three-quarter view, so its turn has depth on a flat screen. */
  quarter: boolean;
  /** How firmly the stunt holds that view and its camera frame, from 0 to 1. */
  hold: number;
}

const TURN = 2 * Math.PI;
/** Height of a jump, as a fraction of the standing height. */
const JUMP = 0.15;
/**
 * A flip leaves the floor and lands at these shares of its duration. Its height and air time
 * follow the same gravity as the jump, so it does not float.
 */
const FLIP = { takeoff: 0.28, landing: 0.65, lift: 0.22, pivot: 0.55 };
/** The first flip starts with a small hop that turns the figure to its three-quarter view. */
const SET_HOP = { takeoff: 0.02, landing: 0.14, lift: 0.025 };
/** A kick shifts the weight onto the standing foot, turns on it, and shifts back. */
const KICK = { shift: [0.03, 0.2], turn: [0.2, 0.74], back: [0.76, 0.95] } as const;
/** A tucked body turns this much faster than a stretched one: it keeps its angular momentum. */
const TUCK_SPEED = 1.7;

/** Pull the knees toward the chest in the air. */
function tuck(pose: Pose, amount: number, spread = 0): void {
  for (const side of SIDES) {
    const leg = pose.legs[side];
    leg.legX -= 1.75 * amount;
    leg.kneeX += 2.25 * amount;
    leg.footX += 0.35 * amount;
    leg.legZ += sideSign(side) * spread * amount;
  }
}

const armsUp = (s: number): Partial<ArmPose> => ({
  ax: -0.16,
  ay: -s * 0.03,
  az: s * 2.42,
  ex: -0.22,
  ez: s * 0.25,
  wx: 0,
  wy: 0,
  wz: 0,
  fist: 0.05,
});
const armsBack = (s: number): Partial<ArmPose> => ({
  ax: 0.62,
  ay: 0,
  az: s * 0.3,
  ex: -0.25,
  ez: 0,
  wy: 0,
  fist: 0.3,
});
const armsHug = (s: number): Partial<ArmPose> => ({
  ax: -1.05,
  ay: -s * 0.2,
  az: s * 0.22,
  ex: -1.15,
  ez: 0,
  wy: 0,
  fist: 0.45,
});
/** Reaching forward to keep the balance on landing. */
const armsFront = (s: number): Partial<ArmPose> => ({
  ax: -1.1,
  ay: 0,
  az: s * 0.3,
  ex: -0.4,
  ez: 0,
  wx: 0,
  wy: (-s * Math.PI) / 2,
  wz: 0,
  fist: 0.1,
});
/** Fists up in front of the shoulders. */
const armsGuard = (s: number): Partial<ArmPose> => ({
  ax: -0.42,
  ay: -s * 0.2,
  az: s * 0.44,
  ex: -2,
  ez: 0,
  wx: 0,
  wy: -s * 0.85,
  wz: 0,
  fist: 1,
});
/** Thrown down and back, against the kicking leg. */
const armsCounter = (s: number): Partial<ArmPose> => ({
  ax: 0.5,
  ay: 0,
  az: s * 0.95,
  ex: -0.3,
  ez: 0,
  wy: 0,
  fist: 1,
});

function arms(pose: Pose, shape: (s: number) => Partial<ArmPose>, weight: number): void {
  if (weight <= 0) return;
  for (const side of SIDES) {
    const target = shape(sideSign(side));
    // Unwind the free forearm with the reach, retaining the authored wrist defaults.
    const reach = side === 0 ? { ey: 0, wx: -0.036, wz: 0.05, ...target } : target;
    aim(pose.arms[side], reach, weight);
  }
}

/** Reduced motion: a proud stance stands in for the acrobatics. */
function flourish(pose: Pose): void {
  arms(pose, armsUp, 1);
  pose.body.happy = 0.8;
  pose.body.brows = 0.02;
  for (const side of SIDES) pose.legs[side].legZ += sideSign(side) * 0.12;
}

function jump(pose: Pose, u: number, build: Build): void {
  const { body } = pose;
  const air = hop(u, 0.3, 0.74);
  squat(
    pose,
    track(u, [0, 0], [0.2, 0.78], [0.31, 0.05], [0.72, 0.1], [0.82, 0.62], [1, 0]),
    build,
  );
  arms(pose, armsBack, track(u, [0, 0], [0.2, 1], [0.32, 0]));
  arms(pose, armsUp, track(u, [0.2, 0], [0.36, 1], [0.7, 1], [0.92, 0]));
  body.chestPitch += track(u, [0, 0], [0.2, 0.3], [0.34, -0.08], [0.74, 0], [0.83, 0.2], [1, 0]);
  body.headPitch += track(u, [0, 0], [0.2, 0.12], [0.36, -0.16], [0.74, -0.05], [1, 0]);
  body.happy = track(u, [0.2, 0], [0.36, 0.9], [0.8, 0.9], [1, 0]);
  body.brows = 0.02 * air;
  // A star in the air: feet apart and a little tucked.
  const star = track(u, [0.3, 0], [0.45, 1], [0.6, 1], [0.74, 0]);
  for (const side of SIDES) {
    const leg = pose.legs[side];
    leg.legZ += sideSign(side) * 0.52 * star;
    leg.legX -= 0.3 * star;
    leg.kneeX += 0.75 * star;
    leg.footX += 0.3 * star;
  }
}

/** Progress of a flip through the air: 0 at take-off, 1 at landing. */
const flipAir = (u: number): number => (u - FLIP.takeoff) / (FLIP.landing - FLIP.takeoff);

/** How tightly the flip is tucked, knees to the chest, by its progress through the air. */
const flipTuck = (air: number): number => track(air, [0.04, 0], [0.3, 1], [0.62, 1], [0.92, 0]);

/** Share of the full turn done at even steps through the air. */
const FLIP_TURNS = (() => {
  const steps = 48;
  const turned = [0];
  for (let i = 0; i < steps; i++)
    turned.push((turned[i] ?? 0) + 1 + TUCK_SPEED * flipTuck((i + 0.5) / steps));
  const whole = turned[steps] ?? 1;
  return turned.map((value) => value / whole);
})();

function flipTurn(air: number): number {
  const steps = FLIP_TURNS.length - 1;
  const at = Math.max(0, Math.min(1, air)) * steps;
  const i = Math.min(steps - 1, Math.floor(at));
  const from = FLIP_TURNS[i] ?? 0;
  return from + ((FLIP_TURNS[i + 1] ?? 1) - from) * (at - i);
}

/** A back flip: a deep crouch, a drive up with the arms, a tuck, and a landing that gives. */
function flip(pose: Pose, u: number, build: Build): void {
  const { body } = pose;
  const tucked = flipTuck(flipAir(u));
  squat(
    pose,
    track(u, [0.08, 0], [0.2, 0.9], [0.29, 0.05], [0.62, 0.12], [0.74, 0.85], [1, 0]),
    build,
  );
  tuck(pose, tucked);
  arms(pose, armsBack, track(u, [0.04, 0], [0.19, 1], [0.27, 0]));
  arms(pose, armsUp, track(u, [0.19, 0], [0.29, 1], [0.38, 0]));
  arms(pose, armsHug, tucked);
  arms(pose, armsFront, track(u, [0.58, 0], [0.7, 1], [0.82, 1], [1, 0]));
  // The chest swings back to start the turn, curls in the tuck, and leads the landing.
  body.chestPitch += track(
    u,
    [0.06, 0],
    [0.19, 0.36],
    [0.29, -0.26],
    [0.4, 0.3],
    [0.56, 0.3],
    [0.65, 0.14],
    [0.75, 0.4],
    [1, 0],
  );
  body.headPitch += track(
    u,
    [0.06, 0],
    [0.19, 0.14],
    [0.29, -0.3],
    [0.4, 0.2],
    [0.62, 0.04],
    [1, 0],
  );
  body.happy = track(u, [0.25, 0], [0.4, 0.75], [0.85, 0.9], [1, 0]);
  body.squint = 0.25 * tucked;
}

/** Repetitions of a kick alternate the kicking leg and the way round. */
const kickWay = (layer: Layer): 1 | -1 => (layer.rep % 2 ? -1 : 1);

/** How far the weight is on the standing foot, from 0 on both feet to 1. */
const kickShift = (u: number): number =>
  track(u, [KICK.shift[0], 0], [KICK.shift[1], 1], [KICK.back[0], 1], [KICK.back[1], 0]);

/** A spinning kick: fists up, a full turn on one foot, the other leg whipped out to the side. */
function kick(pose: Pose, u: number, build: Build, layer: Layer): void {
  const { body } = pose;
  const dir = kickWay(layer);
  const swing = dir > 0 ? 1 : 0;
  const stand = dir > 0 ? 0 : 1;
  const s = sideSign(swing);
  // The fists stay up between one kick and the next.
  const guard = Math.min(
    layer.rep === 0 ? track(u, [0, 0], [0.16, 1]) : 1,
    layer.rep >= layer.reps - 1 ? track(u, [1 - armExit.kick, 1], [1, 0]) : 1,
  );
  // The knee comes up, the leg whips out for the middle of the turn, and folds back in.
  const chambered =
    track(u, [0.12, 0], [0.26, 1], [0.36, 0]) + track(u, [0.58, 0], [0.68, 1], [0.82, 0]);
  const out = track(u, [0.27, 0], [0.36, 1], [0.58, 1], [0.68, 0]);
  squat(pose, 0.3 * guard, build);
  body.ground = 1;
  // Both legs tilt as the hips move over the standing foot, so neither foot slides.
  const tilt = Math.atan(kickShift(u) * Math.tan(build.sway));
  for (const side of SIDES) pose.legs[side].legZ -= sideSign(stand) * tilt;
  const leg = pose.legs[swing];
  aim(leg, { legX: -1.2, legZ: s * 0.35, kneeX: 1.9, footX: 0.3 }, chambered);
  aim(leg, { legX: -0.12, legY: 0, legZ: s * 1.42, kneeX: 0.05, footX: -0.3, footZ: s * 1.1 }, out);
  // The hips tip to let the leg rise; the standing leg stays upright under them.
  const tip = s * 0.36 * out;
  body.pelvisRoll += tip;
  pose.legs[stand].legZ -= tip;
  body.chestRoll += s * 0.4 * out;
  body.chestX -= s * 0.08 * out;
  body.chestYaw += dir * track(u, [0, 0], [0.17, -0.5], [0.34, 0.4], [0.6, 0]);
  body.headYaw += dir * track(u, [0, 0], [0.17, 0.32], [0.32, 0]) + s * 0.35 * out;
  aim(pose.arms[0], { ...armsGuard(-1), ey: 0 }, freeArmTrack(layer, u, guard));
  aim(pose.arms[1], armsGuard(1), guard);
  aim(pose.arms[swing], armsCounter(s), out);
  body.squint = 0.3 * out;
  body.brows = -0.012 * guard;
  body.happy = track(u, [0.3, 0], [0.42, 0.7], [0.66, 0.7], [0.86, 0.9], [1, 0]);
}

/** Progress through the repetition under way, from 0 to 1. */
const within = (layer: Layer): number => layer.ms / gestureDuration[layer.kind] - layer.rep;

export function performStunt(pose: Pose, layer: Layer & { kind: Acrobatic }, build: Build): void {
  const u = within(layer);
  // The exercises have a pose that stands still on its feet; the acrobatics do not.
  if (layer.kind === 'squat') squatRep(pose, u, layer);
  else if (layer.kind === 'jacks') jacks(pose, u, build, layer);
  else if (layer.still) flourish(pose);
  else if (layer.kind === 'jump') jump(pose, u, build);
  else if (layer.kind === 'flip') flip(pose, u, build);
  else kick(pose, u, build, layer);
}

/** A stunt takes its view and frame as it begins and gives them back after the last landing. */
function held(layer: Layer, u: number): number {
  const arriving = layer.rep === 0 ? track(u, [0, 0], [0.1, 1]) : 1;
  const leaving = layer.rep >= layer.reps - 1 ? track(u, [0.8, 1], [1, 0]) : 1;
  return Math.min(arriving, leaving);
}

/** Where a stunt carries the whole figure. A still figure stays on its feet. */
export function stuntRoot(layer: Layer & { kind: Acrobatic }): RootMotion | null {
  if (layer.still) return null;
  const { kind } = layer;
  const u = within(layer);
  const root = { kind, pitch: 0, pivot: 0.5, lift: 0, yaw: 0, over: 0, quarter: false };
  const hold = held(layer, u);
  // A squat shows best from the side. The exercises hop within their own pose.
  if (kind === 'squat') return { ...root, quarter: true, hold };
  if (kind === 'jacks') return { ...root, hold };
  if (kind === 'jump') return { ...root, lift: JUMP * hop(u, 0.3, 0.74), hold };
  if (kind === 'flip') {
    const set = layer.rep === 0 ? SET_HOP.lift * hop(u, SET_HOP.takeoff, SET_HOP.landing) : 0;
    const lift = set + FLIP.lift * hop(u, FLIP.takeoff, FLIP.landing);
    const pitch = -TURN * flipTurn(flipAir(u));
    return { ...root, pitch, pivot: FLIP.pivot, lift, quarter: true, hold };
  }
  const way = kickWay(layer);
  const yaw = way * TURN * track(u, [KICK.turn[0], 0], [KICK.turn[1], 1]);
  return { ...root, yaw, over: -way * kickShift(u), hold };
}
