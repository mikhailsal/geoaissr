import { Euler, Quaternion } from 'three';
import type { LegPose, Pose } from './skeleton';

/** Lengths of the thigh and the shin, in the rig's own units. */
export const THIGH = 0.351;
export const SHIN = 0.287;
/** The turn of a foot at rest: toes a little out. */
export const TOE_OUT = 0.105;
/** The share of a leg's lean that the animator rolls out of its foot by itself. */
export const FOOT_ROLL = 0.78;

export interface Build {
  /** Vertical scale of the body, which sets how far a bent knee lowers the hips. */
  scaleY: number;
  /** The tilt of both legs that carries the hips over one planted foot. */
  sway: number;
}

const clamp1 = (value: number): number => Math.max(-1, Math.min(1, value));

/** Bend both knees with the feet flat, lowering the hips to keep them on the floor. */
export function squat(pose: Pose, bend: number, build: Build): void {
  for (const leg of pose.legs) {
    leg.legX -= bend;
    leg.kneeX += 2 * bend;
    leg.footX -= bend;
  }
  pose.body.rise -= (THIGH + SHIN) * (1 - Math.cos(bend)) * build.scaleY;
}

/** Where a foot stands from its hip: out to the side, ahead of it, and under it. */
export interface Footing {
  out: number;
  ahead: number;
  under: number;
}

const leg = new Quaternion();
const euler = new Euler();

/**
 * The angles that stand the leg on side `s` at a footing, its sole flat on the floor and its
 * toes turned out by `turn`. The knee points forward and out, over the foot.
 */
export function legTo({ out, ahead, under }: Footing, s: -1 | 1, turn = 0): LegPose {
  const reach = Math.min(THIGH + SHIN - 0.002, Math.hypot(out, ahead, under));
  const fold = (reach * reach - THIGH * THIGH - SHIN * SHIN) / (2 * THIGH * SHIN);
  const knee = Math.acos(clamp1(fold));
  const along = THIGH + SHIN * Math.cos(knee);
  const tilt = Math.asin(clamp1(out / along));
  const hip = Math.atan2(-ahead, under) - Math.atan2(SHIN * Math.sin(knee), along * Math.cos(tilt));
  // Undo the turn of the thigh and the shin at the ankle, leaving only the turn of the toes.
  leg.setFromEuler(euler.set(-hip, s * (TOE_OUT + turn), -s * tilt, 'ZXY'));
  euler.setFromQuaternion(leg, 'XYZ');
  return {
    legX: hip,
    legY: 0,
    legZ: s * tilt,
    kneeX: knee,
    footX: euler.x - knee,
    footY: euler.y - s * TOE_OUT,
    footZ: euler.z + s * tilt * FOOT_ROLL,
  };
}
