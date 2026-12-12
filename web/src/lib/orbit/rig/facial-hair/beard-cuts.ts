import { PI } from '../kit';
import { signedPow } from '../shapes';
import { faceSection } from '../face-surface';

/** A point of the beard shell; the cut moves it after the face has placed it. */
export type Point3 = [number, number, number];

export interface Cut {
  /** Half of the angle around the jaw that the beard covers, in radians. */
  span: number;
  top: 'high' | 'boxed' | 'goatee' | 'strap' | 'chops' | 'balbo';
  drop: number;
  bulk: number;
  bottom: number;
  ribs: number;
  taper?: number;
  tip?: 'point' | 'swept' | 'round' | 'fork';
  /** The angle from which the beard starts, leaving the chin bare. */
  gap?: number;
}

const clamp = (n: number): number => Math.min(1, Math.max(0, n));
export function smooth(x: number): number {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
}

// One continuous cheek-to-chin shell keeps the hair flush with the face
// as it turns. Different cuts each control the upper line, lower contour,
// projection and growth direction. The underside returns to the neck.
export const cuts: Readonly<Record<string, Cut>> = {
  stubble: { span: 1.9, top: 'high', drop: 0.033, bulk: 0.005, bottom: 0.026, ribs: 0 },
  boxed: { span: 1.93, top: 'boxed', drop: 0.076, bulk: 0.044, bottom: 0.044, ribs: 11 },
  goatee: {
    span: 0.71,
    top: 'goatee',
    drop: 0.178,
    bulk: 0.063,
    bottom: 0.045,
    ribs: 6,
    taper: 0.3,
  },
  chinstrap: { span: 1.88, top: 'strap', drop: 0.059, bulk: 0.026, bottom: 0.033, ribs: 0 },
  full: { span: 1.92, top: 'high', drop: 0.195, bulk: 0.078, bottom: 0.064, ribs: 12, taper: 0.09 },
  ducktail: {
    span: 1.86,
    top: 'high',
    drop: 0.336,
    bulk: 0.092,
    bottom: 0.057,
    ribs: 11,
    taper: 0.34,
    tip: 'point',
  },
  chops: { span: 1.91, top: 'chops', drop: 0.069, bulk: 0.085, bottom: 0.079, ribs: 7, gap: 0.47 },
  garibaldi: {
    span: 1.97,
    top: 'high',
    drop: 0.256,
    bulk: 0.111,
    bottom: 0.083,
    ribs: 13,
    tip: 'round',
  },
  forked: {
    span: 1.9,
    top: 'boxed',
    drop: 0.287,
    bulk: 0.087,
    bottom: 0.055,
    ribs: 10,
    tip: 'fork',
    taper: 0.16,
  },
  braided: {
    span: 1.83,
    top: 'high',
    drop: 0.174,
    bulk: 0.086,
    bottom: 0.058,
    ribs: 10,
    taper: 0.23,
    tip: 'point',
  },
  balbo: {
    span: 1.19,
    top: 'balbo',
    drop: 0.115,
    bulk: 0.054,
    bottom: 0.041,
    ribs: 8,
    taper: 0.17,
  },
  sage: {
    span: 1.88,
    top: 'high',
    drop: 0.445,
    bulk: 0.114,
    bottom: 0.064,
    ribs: 12,
    tip: 'swept',
    taper: 0.48,
  },
  curly: {
    span: 1.94,
    top: 'high',
    drop: 0.178,
    bulk: 0.097,
    bottom: 0.061,
    ribs: 13,
    tip: 'round',
  },
};

function topLine(type: Cut['top'], a: number): number {
  const side = smooth((a - 0.25) / 1.2);
  const ear = smooth((a - 1.53) / 0.47);
  switch (type) {
    case 'strap':
      return 0.084 + 0.081 * side + 0.305 * smooth((a - 0.98) / 0.54) - 0.225 * ear;
    case 'goatee':
      return 0.166 - 0.038 * smooth(a / 0.62);
    case 'balbo':
      return 0.133 + 0.048 * smooth((a - 0.23) / 0.79);
    case 'boxed':
      return (
        0.157 + 0.05 * smooth((a - 0.2) / 0.34) + 0.245 * smooth((a - 0.62) / 0.88) - 0.235 * ear
      );
    case 'chops':
      return (
        0.17 + 0.095 * smooth((a - 0.48) / 0.42) + 0.264 * smooth((a - 0.87) / 0.65) - 0.231 * ear
      );
    case 'high':
      return 0.167 + 0.3 * side + 0.034 * smooth((a - 1.1) / 0.36) - 0.238 * ear;
  }
}

function jawPoint(theta: number, y: number): Point3 {
  const [, rx, rz, cz] = faceSection(y);
  return [rx * signedPow(Math.sin(theta), 0.88), y, cz + rz * signedPow(Math.cos(theta), 0.88)];
}

export function edgeWeight(cut: Cut, a: number): number {
  const side = smooth((cut.span - a) / 0.145);
  return cut.gap === undefined ? side : side * smooth((a - cut.gap) / 0.13);
}

/** How long the hair hangs below the jaw at this angle, before the cut's drop scales it. */
function hangLength(cut: Cut, theta: number, across: number, front: number): number {
  switch (cut.tip) {
    case 'point':
      return 0.17 + 0.83 * Math.exp(-2.6 * across);
    case 'swept':
      return 0.17 + 0.83 * Math.exp((-3.05 * Math.abs(theta - 0.12)) / cut.span);
    case 'round':
      return 0.43 + 0.57 * Math.pow(front, 0.7);
    case 'fork':
      return 0.33 + front * 0.65 - 0.62 * Math.exp((-theta * theta) / 0.043);
    case undefined:
      return 0.28 + 0.72 * front;
  }
}

/** The outer surface of the beard at angle `theta` around the jaw; `v` runs from the lip to the tip. */
export function outer(cut: Cut, theta: number, v: number): Point3 {
  const a = Math.abs(theta),
    across = a / cut.span,
    edge = edgeWeight(cut, a);
  const top = topLine(cut.top, a);
  const jaw = Math.min(top - 0.027, cut.bottom + 0.121 * Math.pow(across, 1.8));
  const base = top - (top - jaw) * edge * (1 - v);
  const p = jawPoint(theta, base);
  const front = Math.max(0, Math.cos((across * PI) / 2));
  const length = hangLength(cut, theta, across, front);
  const lower = Math.pow(1 - v, 1.55) * edge;
  const body = Math.sin(PI * (0.22 + 0.78 * v)) ** 0.64;
  const grain =
    cut.ribs === 0 ? 0 : Math.cos(theta * cut.ribs + Math.sin(theta * 2.6) * (1 - v) * 1.35);
  const puff = 0.006 + cut.bulk * edge * (body + 0.6 * lower) * (0.94 + 0.15 * grain);
  p[0] = p[0] * (1 - (cut.taper ?? 0) * lower * front) + Math.sin(theta) * puff;
  if (cut.tip === 'swept') p[0] += 0.055 * lower * front;
  p[1] -= cut.drop * length * lower;
  p[2] += Math.cos(theta) * puff + cut.drop * 0.17 * lower * front;
  return p;
}

/** The whole shell: the outer beard, and an underside that returns to the neck. */
export function shellPoint(cut: Cut, theta: number, v: number): Point3 {
  const underside = 0.19;
  if (v >= underside) return outer(cut, theta, (v - underside) / (1 - underside));
  const f = v / underside,
    a = Math.abs(theta),
    apron = edgeWeight(cut, a);
  const lip = outer(cut, theta, 0);
  const neck = [
    lip[0] * (1 - 0.67 * apron),
    lip[1] + (cut.drop * 0.73 + 0.07) * apron,
    lip[2] * (1 - 0.84 * apron) + 0.048 * apron,
  ] as const;
  const bend = Math.sin(PI * f) * 0.016 * apron;
  return [
    neck[0] * (1 - f) + lip[0] * f,
    neck[1] * (1 - f) + lip[1] * f - bend,
    neck[2] * (1 - f) + lip[2] * f,
  ];
}
