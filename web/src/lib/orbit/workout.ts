import { hop, track } from './curves';
import { aim, SIDES, sideSign, type ArmPose, type Pose } from './skeleton';
import { legTo, squat, type Build } from './stance';
import { armExit, freeArmTrack, type Layer } from './timeline';

/** Where the feet stand for a squat, and how far the hips sink and move back at the bottom. */
const SQUAT = { out: 0.1, ahead: 0.02, under: 0.632, sink: 0.34, back: 0.1, turn: 0.3 };
/** The small hop that turns the figure side-on for its first squat, and back after its last. */
const SET_HOP = 0.02;
/**
 * A repetition is two jumping jacks. These are the shares of one jack at which its two hops
 * leave the floor and land; `lift` is their height as a share of the standing height, under
 * the same gravity as the jump.
 */
const JACK = { out: [0.1, 0.42], back: [0.58, 0.9], lift: 0.055, spread: 0.4 } as const;

const armsDown = (s: number): Partial<ArmPose> => ({
  ax: -0.05,
  ay: 0,
  az: s * 0.2,
  ex: -0.25,
  ey: 0,
  ez: 0,
  wx: 0,
  wy: 0,
  wz: 0,
  fist: 0.15,
  thumb: 0,
});
/** Held straight out in front, level with the shoulders. */
const armsAhead = (s: number): Partial<ArmPose> => ({
  ax: -1.6,
  ay: 0,
  az: s * 0.08,
  ex: -0.08,
  wy: (-s * Math.PI) / 2,
  fist: 0,
});
/** Swung up through the sides, as far as they go beside the head. */
const armsStar = (s: number): Partial<ArmPose> => ({
  ax: -0.12,
  ay: -s * 0.03,
  az: s * 2.46,
  ex: -0.16,
  ez: s * 0.2,
  fist: 0,
});

/** 1 while a set of repetitions is under way: it eases in on the first and out on the last. */
function underWay(layer: Layer, u: number, lead: number): number {
  const arriving = layer.rep === 0 ? track(u, [0, 0], [lead, 1]) : 1;
  const leaving = layer.rep >= layer.reps - 1 ? track(u, [1 - lead, 1], [1, 0]) : 1;
  return Math.min(arriving, leaving);
}

/**
 * A gym squat: feet apart and planted, hips back and down until the thighs are level, arms
 * straight out in front for balance.
 */
export function squatRep(pose: Pose, u: number, layer: Layer): void {
  const { body } = pose;
  const set = underWay(layer, u, armExit.squat);
  const depth = track(u, [0.08, 0], [0.45, 1], [0.54, 1], [0.9, 0]);
  const raise = track(u, [0.05, 0], [0.4, 1], [0.58, 1], [0.92, 0]);
  const footing = {
    out: SQUAT.out,
    ahead: SQUAT.ahead + SQUAT.back * depth,
    under: SQUAT.under - SQUAT.sink * depth,
  };
  body.ground = 1;
  body.planted = 1;
  if (layer.rep === 0) body.air += SET_HOP * hop(u, 0.01, 0.12);
  if (layer.rep >= layer.reps - 1) body.air += SET_HOP * hop(u, 0.86, 0.97);
  for (const side of SIDES) {
    const s = sideSign(side);
    aim(pose.legs[side], legTo(footing, s, SQUAT.turn), set);
    aim(pose.arms[side], armsDown(s), side === 0 ? freeArmTrack(layer, u, set) : set);
    // The arms stay level while the chest leans under them.
    aim(pose.arms[side], { ...armsAhead(s), ax: -1.6 - 0.3 * depth }, raise);
  }
  body.chestPitch += 0.32 * depth;
  body.headPitch -= 0.25 * depth;
  body.brows = -0.012 * depth;
  body.squint = 0.2 * depth;
  body.happy = 0.5 * track(u, [0.62, 0], [0.9, 1]) * set;
}

/** Progress through the jack under way, and how high its hop is, from 0 to 1. */
const jackPhase = (u: number): number => (u * 2) % 1;
const jackAir = (v: number): number => hop(v, ...JACK.out) + hop(v, ...JACK.back);

/** Jumping jacks: hop the feet apart with the arms up, hop them together with the arms down. */
export function jacks(pose: Pose, u: number, build: Build, layer: Layer): void {
  const { body } = pose;
  const set = layer.still ? 1 : underWay(layer, u, armExit.jacks);
  const v = layer.still ? 0.5 : jackPhase(u);
  const [off, wide] = JACK.out;
  const [again, home] = JACK.back;
  const air = jackAir(v);
  const apart = track(v, [off, 0], [wide - 0.03, 1], [again, 1], [home - 0.03, 0]);
  const up = track(v, [off - 0.04, 0], [wide - 0.04, 1], [again - 0.02, 1], [home - 0.04, 0]);
  // The knees load before each hop and give on each landing.
  const bend =
    set *
    track(
      v,
      [0, 0.14],
      [off - 0.04, 0.34],
      [off + 0.03, 0.05],
      [wide - 0.02, 0.06],
      [wide + 0.06, 0.36],
      [again - 0.03, 0.3],
      [again + 0.03, 0.05],
      [home - 0.02, 0.06],
      [home + 0.06, 0.34],
      [1, 0.14],
    );
  squat(pose, bend, build);
  // The feet rest on the floor exactly, or as high above it as the hop carries them.
  body.ground = 1;
  body.air = JACK.lift * air;
  for (const side of SIDES) {
    const s = sideSign(side);
    pose.legs[side].legZ += s * JACK.spread * apart;
    pose.legs[side].footX += 0.3 * air;
    aim(pose.arms[side], armsDown(s), side === 0 ? freeArmTrack(layer, u, set) : set);
    aim(pose.arms[side], armsStar(s), up);
  }
  body.chestPitch += 0.05 * bend;
  body.headPitch -= 0.06 * up;
  body.happy = 0.75 * set;
  body.brows = 0.015 * set;
}
