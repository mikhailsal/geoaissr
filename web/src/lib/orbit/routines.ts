import { hop, pulse, smooth } from './curves';
import { aim, SIDES, sideSign, type ArmPose, type Pose } from './skeleton';
import { legTo } from './stance';
import type { Layer } from './timeline';

/** A held gesture edits a copy of the idle stance. `p` counts whole performances since it began. */
export type Perform = (pose: Pose, p: number, layer: Layer) => void;

/** One bar of boxing, in seconds: two jabs, a cross, a lead hook, a weave, a rear uppercut. */
const BAR = 2.4;
/** The fists knock together and the gloves come on before the first bar. */
const GLOVES_ON = 0.3;
const FIRST_BAR = 0.64;
/** The hop that turns the boxer side-on, and the one that turns it back: height and seconds. */
const TURN_HOP = { lift: 0.024, from: 0.04, to: 0.2 };

/** Fists in front of the chest, the lead one further out. */
const guard = (s: number, lead: boolean): Partial<ArmPose> => ({
  ax: lead ? -0.62 : -0.4,
  ay: -s * 0.22,
  az: s * (lead ? 0.4 : 0.46),
  ex: lead ? -1.8 : -2.05,
  ey: 0,
  ez: 0,
  wx: 0,
  wy: -s * 0.85,
  wz: 0,
  fist: 1,
  thumb: 0,
});
/** Knuckles together in front of the chest. */
const knock = (s: number, open: number): Partial<ArmPose> => ({
  ax: -0.66,
  ay: -s * (0.87 - 0.34 * open),
  az: s * (0.1 + 1.12 * open),
  ex: -1.68,
  ey: 0,
  ez: -s * 0.3,
  wx: 0.19 - 0.38 * open,
  fist: 1,
  thumb: 0,
  wy: s * 0.59,
  wz: -s * 0.56,
});
const straight = (s: number): Partial<ArmPose> => ({
  ax: -1.52,
  ay: 0,
  az: s * 0.04,
  ex: -0.12,
  ez: 0,
  wx: 0,
  // Vertical fist: the glove thumb stays on top through the extension.
  wy: (-s * Math.PI) / 2,
  wz: 0,
});
/** A hook: the elbow comes up beside the shoulder, then the fist sweeps across the chest. */
const hookBack = (s: number): Partial<ArmPose> => ({
  ax: 0.03,
  ay: -s * 0.1,
  az: s * 1.63,
  ex: -2.2,
  ez: -s * 0.3,
  wx: 0.26,
  wy: s * 1.25,
  wz: 0,
});
const hookThrough = (s: number): Partial<ArmPose> => ({
  ax: -1.47,
  ay: s * 0.61,
  az: s * 1.9,
  ex: -1.14,
  ez: -s * 0.3,
  wx: -0.21,
  wy: s * 1.17,
  wz: -s * 0.24,
});
/** An uppercut: the fist drops beside the hip, then drives up under the chin. */
const upperLow = (s: number): Partial<ArmPose> => ({
  ax: 0.15,
  ay: -s * 0.2,
  az: s * 0.15,
  ex: -1.5,
  ez: 0,
  wx: 0,
  wy: s * 0.3,
  wz: 0,
});
const upperHigh = (s: number): Partial<ArmPose> => ({
  ax: -1.25,
  ay: -s * 0.5,
  az: -s * 0.2,
  ex: -1.65,
  ez: 0,
  wx: -0.2,
  wy: s * 0.3,
  wz: 0,
});

/** The punches of a bar at `at` seconds into it, each from 0 to 1. */
function punches(at: number): Record<'jab' | 'cross' | 'wind' | 'hook' | 'load' | 'upper', number> {
  return {
    jab: pulse(at, 0, 0.09, 0.13, 0.27) + pulse(at, 0.3, 0.39, 0.43, 0.57),
    cross: pulse(at, 0.6, 0.71, 0.76, 0.95),
    wind: pulse(at, 0.95, 1.04, 1.06, 1.17),
    hook: pulse(at, 1.05, 1.17, 1.22, 1.42),
    load: pulse(at, 1.92, 2.02, 2.04, 2.14),
    upper: pulse(at, 2.04, 2.15, 2.2, 2.38),
  };
}

/**
 * Boxing. The fists knock together and the gloves come on, then the figure bounces in a
 * guard and throws a combination, bar after bar. The lead hand is the one at positive x.
 */
export const box: Perform = (pose, _p, layer) => {
  const { body, arms, legs } = pose;
  const t = layer.ms / 1000;
  const on = layer.enter * (1 - layer.exit);
  // Meet bare knuckles first, then make room for the larger gloves as they appear.
  const open = smooth((t - GLOVES_ON + 0.04) / 0.09);
  // Reduced motion holds the guard.
  const at = layer.still || t < FIRST_BAR ? -1 : (t - FIRST_BAR) % BAR;
  const { jab, cross, wind, hook, load, upper } = punches(at);
  const weaving = at >= 1.42 && at < 1.98 ? (at - 1.42) / 0.56 : 0;
  const slip = Math.sin(2 * Math.PI * weaving);
  const dip = Math.sin(Math.PI * weaving);
  const bounce = layer.still ? 0 : Math.cos(t * Math.PI * 5.2);
  const under = 0.6 - 0.012 * bounce - 0.05 * dip - 0.045 * load + 0.02 * upper;
  body.ground = 1;
  body.planted = 1;
  body.gloves = (layer.still ? 1 : smooth((t - GLOVES_ON) / 0.13)) * (1 - smooth(layer.exit * 1.6));
  // Punches go at the viewer's side, where they can be seen: a hop turns the boxer and back.
  const turned = layer.still ? 1 : smooth((t - TURN_HOP.from) / (TURN_HOP.to - TURN_HOP.from));
  body.quarter = turned * (1 - smooth((layer.exit - 0.1) / 0.5));
  body.air = TURN_HOP.lift * (hop(t, TURN_HOP.from, TURN_HOP.to) + hop(layer.exit, 0.1, 0.6));
  // The lead side forward: hips and chest turned, feet staggered, rear toes out.
  body.pelvisYaw -= 0.25 * on;
  const turn = -0.3 - 0.2 * jab + 0.8 * cross + 0.22 * wind - 0.55 * hook - 0.2 * load;
  body.chestYaw += on * (turn + 0.6 * upper);
  body.headYaw -= on * 0.75 * (turn + 0.6 * upper);
  body.chestPitch += on * (0.1 + 0.08 * dip + 0.1 * load - 0.12 * upper);
  body.chestX += on * 0.1 * slip;
  body.chestRoll -= on * 0.22 * slip;
  body.headRoll += on * 0.1 * slip;
  body.headPitch += on * 0.05;
  body.brows = -0.014 * on;
  body.squint = on * (0.12 + 0.2 * Math.min(1, jab + cross + hook + upper));
  for (const side of SIDES) {
    const s = sideSign(side);
    const lead = s > 0;
    const footing = { out: 0.08, ahead: lead ? 0.11 : -0.11, under };
    aim(legs[side], legTo(footing, s, lead ? 0 : 0.5), on);
    const arm = arms[side];
    aim(arm, guard(s, lead), on);
    aim(arm, knock(s, open), pulse(t, 0.06, 0.2, 0.4, 0.58) * (1 - layer.exit));
    if (lead) {
      aim(arm, straight(s), jab);
      aim(arm, hookBack(s), wind);
      aim(arm, hookThrough(s), hook);
    } else {
      aim(arm, straight(s), cross);
      aim(arm, upperLow(s), load);
      aim(arm, upperHigh(s), upper);
    }
  }
};

/** One kick of the squat dance and the moment the first one starts, in seconds. */
const KICK = 0.464;
const FIRST_KICK = 0.6;
/** Height of the hips over the ankles: standing, squatting, and the bob as the legs change. */
const HIPS = { up: 0.632, low: 0.25, bob: 0.03 };
/** Where a foot rests under its hip. */
const TUCKED = { out: 0.05, ahead: 0, turn: 0.25 };
/**
 * Where the heel goes in a kick, how far it clears the floor there and on the way, and how
 * far the toes come up.
 */
const KICKED = { out: 0.16, ahead: 0.57, lift: 0.075, arc: 0.09, toes: 0.6 };

/** Both hands on the hips. */
const akimbo = (s: number): Partial<ArmPose> => ({
  ax: -0.091,
  ay: -s * 1.07,
  az: s * 0.778,
  ex: -1.27,
  ey: 0,
  ez: 0,
  wx: 0.08,
  wy: s * 0.18,
  wz: -s * 0.13,
  fist: 0.19,
  thumb: 0,
});
const flungWide = (s: number): Partial<ArmPose> => ({
  ax: 0.05,
  ay: 0,
  az: s * 1.5,
  ex: -0.22,
  ez: 0,
  wx: 0,
  wy: 0,
  wz: 0,
  fist: 0,
});

/**
 * The squat dance of a hopak: down on the haunches, hands on the hips, one leg kicked out
 * after the other. Every other phrase the arms fly wide. It shapes its own way down and up.
 */
export const prisyadka: Perform = (pose, _p, layer) => {
  const { body, arms, legs } = pose;
  const down = layer.enter * (1 - layer.exit);
  // The kicks need the hips all the way down, and stop as soon as they start to rise.
  const lively = smooth((down - 0.9) / 0.1);
  const beat = Math.max(0, layer.ms / 1000 - FIRST_KICK) / KICK;
  const kicker = Math.floor(beat) % 2;
  // Reduced motion holds one kick at its full reach.
  const within = layer.still ? 0.5 : beat % 1;
  const out = lively * pulse(within, 0.04, 0.42, 0.6, 0.96);
  const bob = lively * HIPS.bob * (0.5 + 0.5 * Math.cos(2 * Math.PI * within));
  const under = HIPS.up - (HIPS.up - HIPS.low) * down + bob;
  const wide = layer.still ? 0 : lively * pulse((beat / 4) % 1, 0.5, 0.58, 0.92, 1);
  body.ground = 1;
  for (const side of SIDES) {
    const s = sideSign(side);
    const kick = side === kicker ? out : 0;
    // The foot goes out and back in a low arc over the floor. Turning the leg joint by
    // joint would swing it through the floor and toss the whole figure up.
    const leg = legTo(
      {
        out: TUCKED.out + (KICKED.out - TUCKED.out) * kick,
        ahead: TUCKED.ahead + (KICKED.ahead - TUCKED.ahead) * kick,
        under: under - KICKED.lift * kick - KICKED.arc * Math.sin(Math.PI * kick),
      },
      s,
      TUCKED.turn * (1 - kick),
    );
    leg.footX -= KICKED.toes * kick;
    aim(legs[side], leg, smooth(down * 4));
    aim(arms[side], akimbo(s), smooth(down * 2.5));
    aim(arms[side], flungWide(s), wide);
    // Lean away from the leg that is out.
    body.chestRoll += s * 0.08 * kick;
    body.chestYaw -= s * 0.14 * kick;
    body.headRoll -= s * 0.05 * kick;
  }
  body.chestPitch -= 0.07 * down;
  body.headPitch -= 0.05 * lively;
  body.happy = 0.3 * down + 0.6 * lively;
  body.brows = 0.02 * lively;
};
