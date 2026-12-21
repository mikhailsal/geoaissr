import { pulse } from './curves';
import { box, prisyadka, type Perform } from './routines';
import { aim, SIDES, sideSign, type ArmPose, type Pose } from './skeleton';
import type { Layer, Loop } from './timeline';
import { gestureDuration } from './types';

const bounce = (p: number): number => Math.sin(p * Math.PI * 6);

const gg: Perform = ({ body, arms }, p) => {
  body.headPitch += 0.05 - 0.098 * bounce(p);
  body.chestPitch -= 0.031;
  body.headRoll -= 0.05;
  body.happy = 0.16;
  body.brows = 0.013;
  for (const side of SIDES) {
    const s = sideSign(side);
    Object.assign(arms[side], {
      ax: -0.27,
      ay: -s * 0.114,
      az: s * 0.374,
      ex: -2.011,
      ez: 0,
      // Level the fist, turn the palm inward and extend the thumb above the knuckles.
      wx: 0.71,
      wy: -s * 0.7,
      wz: s * 0.145,
      fist: 1,
      thumb: -1.18,
    });
  }
};

const laugh: Perform = ({ body, arms }, p) => {
  const beat = bounce(p);
  body.chestPitch += 0.08 + beat * 0.077;
  body.headPitch += -0.107 + beat * 0.043;
  body.headRoll += 0.067;
  body.rise = 0.027 * (1 + beat);
  body.happy = 0.91;
  body.squint = 0.7;
  for (const side of SIDES) {
    const s = sideSign(side);
    Object.assign(arms[side], {
      ax: -0.249,
      ay: -s * 0.92,
      az: s * (0.61 + 0.028 * beat),
      ex: -1.841,
      ez: 0,
      // Lay the hands across the belly instead of cupping them skyward.
      wx: -0.18,
      wy: -s * 1.16,
      wz: -s * 0.49,
    });
  }
};

const cheer: Perform = ({ body, arms, legs }, p) => {
  const hop = Math.abs(Math.sin(p * Math.PI * 2.45));
  body.rise = 0.235 * hop;
  body.chestRoll += 0.029 * Math.sin(p * Math.PI * 5);
  body.headPitch -= 0.105;
  body.happy = 0.79;
  body.squint = 0.13;
  body.brows = 0.02;
  for (const side of SIDES) {
    const s = sideSign(side);
    Object.assign(arms[side], {
      ax: -0.13,
      ay: -s * 0.03,
      az: s * (2.26 + 0.14 * bounce(p)),
      ex: -0.28,
      ez: s * 0.39,
      wz: s * 0.1 * bounce(p),
      fist: 0.2,
    });
    const leg = legs[side];
    leg.legX -= hop * (s > 0 ? 0.29 : 0.12);
    leg.kneeX += hop * (s > 0 ? 0.71 : 0.49);
    leg.legZ += s * hop * 0.1;
    leg.footX -= hop * 0.2;
  }
};

const wave: Perform = ({ body, arms }, p) => {
  const swing = Math.sin(p * Math.PI * 8);
  body.chestRoll += 0.056;
  body.chestYaw -= 0.081;
  body.headRoll -= 0.082;
  body.headYaw += 0.072;
  body.happy = 0.2;
  body.brows = 0.014;
  Object.assign(arms[1], {
    ax: -0.18,
    ay: -0.03,
    az: 1.99 + 0.055 * swing,
    ex: -0.32,
    ez: 0.8 + 0.2 * swing,
    wy: 0.05,
    wx: -0.1,
    wz: 0.23 * swing,
    fist: 0,
  });
  Object.assign(arms[0], { az: -0.2, ex: -0.29 });
};

const think: Perform = ({ body, arms }) => {
  body.chestRoll -= 0.037;
  body.headRoll += 0.103;
  body.headYaw -= 0.12;
  body.headPitch -= 0.046;
  body.brows = 0.018;
  body.ponder = 1;
  Object.assign(arms[1], {
    ax: -1.298,
    ay: 1.527,
    az: 2.363,
    ex: -1.445,
    ez: 0,
    wy: 0.16,
    wx: 0.18,
    fist: 0.49,
  });
  Object.assign(arms[0], { ax: -0.43, ay: 1.371, az: 0.521, ex: -1.263, ez: 0, wy: -0.15 });
};

const joy: Perform = ({ body, arms, legs }, p) => {
  const beat = bounce(p);
  body.rise = 0.051 * Math.abs(beat);
  body.headRoll += -0.078 + 0.06 * beat;
  body.chestRoll += -0.047 + 0.031 * beat;
  body.headPitch -= 0.063;
  body.happy = 1;
  body.squint = 0.87;
  for (const side of SIDES) {
    const s = sideSign(side);
    Object.assign(arms[side], {
      ax: -0.786 + 0.035 * beat,
      ay: s * 1.72,
      az: s * 2.587,
      ex: -0.793,
      ez: 0,
      wy: s * 0.4,
      wx: -0.08,
      fist: 0.32,
    });
  }
  legs[0].legX -= 0.2;
  legs[0].kneeX += 0.51;
  legs[0].footX -= 0.12;
};

const cool: Perform = ({ body, arms }, p) => {
  body.chestRoll -= 0.06;
  body.chestYaw += 0.153;
  body.headYaw -= 0.105;
  body.headRoll += 0.089;
  body.headPitch += 0.056 + 0.071 * bounce(p);
  body.brows = 0.01;
  body.shades = 1;
  Object.assign(arms[0], {
    ax: -0.51,
    ay: -1.366,
    az: -2.247,
    ex: -1.067,
    ez: 0,
    wx: 0.11,
    wy: -0.2,
    fist: 0.36,
  });
  Object.assign(arms[1], { ax: -0.415, ay: -1.25, az: -0.358, ex: -1.112, ez: 0, wy: 0.24 });
};

// In chest space the palms (+Z locally) face across the midline, fingers rise
// forward and the thumbs point back toward the chin. Counter-turn the wrists
// as the elbows open so the same surfaces meet on the next beat.
const palmsShut = (s: number): ArmPose => ({
  ax: -0.56,
  ay: -s * 0.82,
  az: -s * 0.18,
  ex: -1.23,
  ey: 0,
  ez: -s * 0.3,
  wx: -0.806,
  wy: -s * 1.75,
  wz: s * 0.706,
  fist: 0.08,
  thumb: 0.47,
});
const palmsApart = (s: number): Partial<ArmPose> => ({
  ay: -s * 0.45,
  az: s * 0.32,
  wx: -0.78,
  wy: -s * 1.27,
  wz: s * 0.78,
  fist: 0.2,
});
/** Claps a second. */
const CLAPS = 3.4;

/** Applause that keeps time with the clock: the palms swing apart, meet, and rest together. */
const clap: Perform = ({ body, arms }, p, { still }) => {
  const beat = ((p * gestureDuration.clap) / 1000) * CLAPS;
  // Hold contact through the animator's easing; reduced motion holds the clap.
  const apart = still ? 0 : pulse(beat % 1, 0.32, 0.57, 0.69, 0.96);
  const sway = Math.sin(beat * 0.9);
  body.chestPitch -= 0.03;
  body.chestRoll += 0.03 * sway;
  body.headRoll += 0.05 * sway;
  body.headPitch += 0.04 * apart - 0.02;
  body.happy = 0.85;
  body.squint = 0.15;
  body.brows = 0.016;
  for (const side of SIDES) {
    const s = sideSign(side);
    Object.assign(arms[side], palmsShut(s));
    aim(arms[side], palmsApart(s), apart);
  }
};

/** A groove that keeps time with the clock, so a held dance never skips a beat. */
const dance: Perform = ({ body, arms, legs }, p) => {
  const beat = ((p * gestureDuration.dance) / 1000) * Math.PI * 4.2;
  const sway = Math.sin(beat / 2);
  const dip = 0.5 - 0.5 * Math.cos(beat);
  const bend = 0.24 * dip;
  body.rise -= 0.64 * (1 - Math.cos(bend));
  body.chestX += 0.05 * sway;
  body.chestRoll -= 0.08 * sway;
  body.chestYaw += 0.24 * sway;
  body.headRoll += 0.09 * sway;
  body.headPitch += 0.06 * Math.cos(beat);
  body.happy = 0.72;
  body.brows = 0.012;
  // Alternate between pumping the elbows and pushing both palms at the sky.
  const roof = 0.5 - 0.5 * Math.cos(beat / 4);
  for (const side of SIDES) {
    const s = sideSign(side);
    const lead = Math.max(0, s * sway);
    aim(arms[side], {
      ax: -0.5 - 0.35 * s * sway,
      ay: -s * 0.25,
      az: s * 0.42,
      ex: -1.5 + 0.3 * s * Math.sin(beat),
      ez: 0,
      wx: 0,
      wy: s * 0.3,
      wz: 0,
      fist: 0.75,
    });
    aim(arms[side], { ax: -0.2, ay: 0, az: s * 2.3, ex: -1.0 + 0.7 * dip, wy: 0, fist: 0 }, roof);
    const leg = legs[side];
    leg.legX -= bend + 0.12 * lead;
    leg.kneeX += 2 * bend + 0.45 * lead;
    leg.footX -= bend + 0.2 * lead;
    leg.legZ += s * 0.2 * lead;
  }
};

/** How far apart the legs slide: almost flat, so the hips come to rest on the floor. */
const SPLIT = 1.46;

/**
 * A side split. The legs slide apart with the feet flat, then roll onto the heels; the
 * animator keeps the lowest of them on the floor, so the hips sink exactly as far as the
 * legs open.
 */
const split: Perform = ({ body, arms, legs }, p, { enter, exit }) => {
  const open = enter * (1 - exit);
  const t = (p * gestureDuration.split) / 1000;
  // The hips dip a little past the floor's stop when they arrive, then settle.
  const landed = Math.max(0, t - 0.75);
  const give = enter >= 1 ? 0.045 * Math.exp(-7 * landed) * Math.cos(15 * landed) : 0;
  const spread = SPLIT * open - give * (1 - exit);
  const onHeels = Math.max(0, Math.min(1, (open - 0.3) / 0.45));
  const settled = Math.max(0, Math.min(1, (open - 0.8) / 0.2));
  const sway = Math.sin(t * 2.3) * settled;
  body.ground = 1;
  body.chestPitch += 0.1 * Math.sin(Math.PI * open) + 0.04 * settled;
  body.chestRoll += 0.09 * sway;
  body.headRoll += 0.1 * sway;
  body.headPitch -= 0.08 * settled;
  body.happy = 0.9 * settled;
  body.brows = 0.02 * settled;
  for (const side of SIDES) {
    const s = sideSign(side);
    const leg = legs[side];
    aim(leg, { legX: -0.04, legY: 0, kneeX: 0.04, footX: 0 }, open);
    leg.legZ += s * spread;
    leg.footZ += s * 0.78 * spread * onHeels;
    leg.footY += s * 1.35 * onHeels;
    // Arms out for balance on the way down, then up in a V.
    const balance = Math.sin(Math.PI * open) * (1 - settled);
    const reach = { ax: -0.1, ay: 0, az: s * 1.45, ex: -0.2, ey: 0, ez: 0, wy: 0, fist: 0 };
    aim(arms[side], reach, balance);
    aim(
      arms[side],
      { ax: -0.14, ay: -s * 0.03, az: s * (2.3 + 0.1 * s * sway), ex: -0.25, ez: s * 0.2 },
      settled,
    );
    aim(arms[side], { ey: 0, wx: 0, wy: 0, wz: 0, fist: 0.05 }, settled);
  }
};

type Emote = Loop;
const emotes: Record<Emote, Perform> = {
  gg,
  laugh,
  cheer,
  wave,
  think,
  joy,
  cool,
  clap,
  box,
  dance,
  split,
  prisyadka,
};

export function performEmote(pose: Pose, layer: Layer & { kind: Emote }): void {
  emotes[layer.kind](pose, layer.ms / gestureDuration[layer.kind], layer);
}

/** The spin adds its wind-up and pivot on top of whatever the figure is doing. */
export function addSpin({ body, arms, legs }: Pose, windup: number, drive: number): void {
  if (!windup && !drive) return;
  body.rise += -0.096 * windup + 0.038 * drive;
  body.chestPitch += 0.13 * windup - 0.035 * drive;
  body.chestYaw += -0.48 * windup + 0.15 * drive;
  body.chestRoll += 0.055 * windup - 0.06 * drive;
  body.headYaw += 0.2 * windup + 0.24 * drive;
  body.headRoll -= 0.045 * drive;
  body.pelvisYaw += -0.17 * windup + 0.08 * drive;
  for (const side of SIDES) {
    const s = sideSign(side);
    const arm = arms[side];
    // Open the arms to wind up, then draw them across the chest for the pivot.
    arm.ax -= 0.35 * windup + 0.51 * drive;
    arm.ay += s * (0.55 * windup + 0.85 * drive);
    arm.az += s * (1.12 * windup + 0.16 * drive);
    arm.ex -= 0.15 * windup + 1.08 * drive;
    arm.wy += s * 0.3 * drive;
    arm.fist += 0.28 * drive;
    // Push off the bent knees and lift one foot while the other carries the turn.
    const leg = legs[side];
    leg.legX -= 0.39 * windup + (s < 0 ? 0.48 : 0.035) * drive;
    leg.kneeX += 0.77 * windup + (s < 0 ? 0.95 : 0.12) * drive;
    leg.footX -= 0.34 * windup + 0.18 * drive;
    leg.legZ += s * (0.12 * windup - 0.055 * drive);
  }
}
