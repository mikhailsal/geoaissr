/** A pose is plain numbers, so two poses can be mixed and a gesture can fade into the next. */
export type BodyPose = {
  /** Height of the whole figure above its plinth. */
  rise: number;
  chestX: number;
  chestY: number;
  chestPitch: number;
  chestYaw: number;
  chestRoll: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  pelvisPitch: number;
  pelvisYaw: number;
  pelvisRoll: number;
  /** From 0 to 1: lower or raise the hips until the lowest leg rests on the floor. */
  ground: number;
  /** With `ground`: how high above the floor that leg is, as a share of the standing height. */
  air: number;
  /** From 0 to 1: move the hips so that the feet stay where they stood. */
  planted: number;
  /** From 0 to 1: turn the figure to its three-quarter view. */
  quarter: number;
  /** From 0 to 1: how far the boxing gloves are on. */
  gloves: number;
  /** Face: open smile, narrowed eyes, raised brows, a sideways glance, sunglasses. */
  happy: number;
  squint: number;
  brows: number;
  ponder: number;
  shades: number;
};

/** Shoulder (a*), elbow (e*) and wrist (w*) angles in the rig's ZXY order. */
export type ArmPose = {
  ax: number;
  ay: number;
  az: number;
  ex: number;
  ey: number;
  ez: number;
  wx: number;
  wy: number;
  wz: number;
  fist: number;
  thumb: number;
};

export type LegPose = {
  legX: number;
  legY: number;
  legZ: number;
  kneeX: number;
  footX: number;
  /** Turn of the foot about the shin, and its roll on top of the roll that keeps it flat. */
  footY: number;
  footZ: number;
};

export interface Pose {
  body: BodyPose;
  /** Index 0 is the arm or leg at negative x (side -1), index 1 the one at positive x. */
  arms: [ArmPose, ArmPose];
  legs: [LegPose, LegPose];
}

export const SIDES = [0, 1] as const;
export const sideSign = (side: 0 | 1): -1 | 1 => (side === 0 ? -1 : 1);

function restArm(t: number, breath: number, s: -1 | 1): ArmPose {
  const onHip = s > 0;
  return {
    ax: (onHip ? -0.091 : -0.068) + 0.018 * Math.sin(1.28 * t + s),
    ay: onHip ? -1.07 : 0.035,
    az: onHip ? 0.778 + 0.01 * breath : -0.179 - 0.018 * breath,
    ex: onHip ? -1.27 : -0.205,
    ey: 0,
    ez: onHip ? 0 : -0.029,
    wx: onHip ? 0.08 : -0.036,
    wy: onHip ? 0.18 : -0.105,
    wz: onHip ? -0.13 : 0.05,
    fist: onHip ? 0.19 : 0.14,
    thumb: 0,
  };
}

function restLeg(s: -1 | 1): LegPose {
  return {
    legX: s < 0 ? -0.055 : 0.024,
    legY: s * 0.023,
    legZ: s * 0.058,
    kneeX: s < 0 ? 0.082 : -0.029,
    footX: s < 0 ? -0.024 : 0,
    footY: 0,
    footZ: 0,
  };
}

/** The idle stance: breathing, a slow sway, one hand on the hip. */
export function restPose(t: number): Pose {
  const breath = Math.sin(t * 1.74 + 0.52);
  const sway = Math.sin(t * 0.88);
  const nod = Math.sin(t * 1.14 + 0.16);
  return {
    body: {
      rise: 0,
      chestX: 0.009 * sway,
      chestY: 0.916 + 0.006 * breath,
      chestPitch: 0.004 * breath,
      chestYaw: -0.027 + 0.023 * nod,
      chestRoll: -0.013 + 0.01 * sway,
      headPitch: 0.009 * breath,
      headYaw: 0.047 + 0.024 * nod,
      headRoll: 0.027 + 0.012 * Math.sin(t * 0.79 + 0.32),
      pelvisPitch: 0,
      pelvisYaw: 0.009 * nod,
      pelvisRoll: 0,
      ground: 0,
      air: 0,
      planted: 0,
      quarter: 0,
      gloves: 0,
      happy: 0,
      squint: 0,
      brows: 0,
      ponder: 0,
      shades: 0,
    },
    arms: [restArm(t, breath, -1), restArm(t, breath, 1)],
    legs: [restLeg(-1), restLeg(1)],
  };
}

export function clonePose(pose: Pose): Pose {
  return {
    body: { ...pose.body },
    arms: [{ ...pose.arms[0] }, { ...pose.arms[1] }],
    legs: [{ ...pose.legs[0] }, { ...pose.legs[1] }],
  };
}

type Channels = Record<string, number>;

function blend(into: Channels, toward: Channels, weight: number): void {
  for (const key of Object.keys(into)) {
    const from = into[key] ?? 0;
    into[key] = from + ((toward[key] ?? from) - from) * weight;
  }
}

/** Move the listed channels of one limb or of the body toward the given values. */
export function aim<T extends Channels>(part: T, target: Partial<T>, weight = 1): void {
  blend(part, target as Channels, weight);
}

/** Move every channel of `into` toward `toward` by `weight` (0 keeps it, 1 replaces it). */
export function mixPose(into: Pose, toward: Pose, weight: number): void {
  if (weight <= 0) return;
  const w = Math.min(1, weight);
  blend(into.body, toward.body, w);
  for (const side of SIDES) {
    blend(into.arms[side], toward.arms[side], w);
    blend(into.legs[side], toward.legs[side], w);
  }
}
