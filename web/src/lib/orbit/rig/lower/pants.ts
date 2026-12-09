import type { Object3D } from 'three';
import { CREAM, PI, at, dark, group, mesh, oval, pale, patch, tint } from '../kit';
import { cord, geometryGrid, profile, signedPow, type Section } from '../shapes';
import { GOLD, fine, pantOptions } from './constants';
import { backPocket, pocketArc, rolledHem, surfaceStrip } from './leg-trim';

/** The radii that shape a pair of trousers, from the hip to the hem. */
interface PantsFit {
  hip: number;
  knee: number;
  calf: number;
  hem: number;
  length: number;
  /** How far the leg is pushed out to the side. */
  spread?: number;
}

/** The sections of one pair of trousers: the thigh on the upper joint, the shin on the knee. */
interface PantsRows {
  upper: Section[];
  lower: Section[];
}

/** Everything a trim needs to know about the pair it decorates. */
interface PantsLeg {
  upper: Object3D;
  knee: Object3D;
  side: number;
  col: string;
  rows: PantsRows;
  fit: PantsFit;
}

function pantsSections(shape: PantsFit, s: number): PantsRows {
  const { hip, knee, calf, hem, length, spread = 0 } = shape;
  const upper: Section[] = [
    [-0.385, knee * 0.88, knee * 0.87, 0, s * spread * 0.3],
    [-0.348, knee, knee * 0.99, 0, s * spread * 0.3],
    [-0.254, hip * 0.94, hip * 0.92, 0, s * spread * 0.55],
    [-0.15, hip, hip * 0.98, 0, s * spread * 0.62],
    [-0.046, hip * 0.99, hip * 0.97, 0, s * spread * 0.3],
    [0.071, 0.152, 0.147],
    [0.115, 0.078, 0.082],
  ];
  const lower: Section[] = [
    [length, 0.94 * hem, 0.92 * hem, 0, s * spread],
    [length + 0.012, hem, hem * 0.98, 0, s * spread],
    [length + 0.061, (hem + calf) * 0.5, (hem + calf) * 0.49, 0, s * spread * 0.85],
    [-0.12, calf, calf * 1.02, -0.006, s * spread * 0.48],
    [-0.022, knee, knee * 1.01, 0, s * spread * 0.3],
    [0.043, knee * 0.95, knee * 0.98, 0, s * spread * 0.26],
    [0.071, knee * 0.75, knee * 0.77],
  ];
  return { upper, lower };
}

/** The pocket, the seam stitching and the back pocket that jeans and wide-leg denim share. */
function denimStitching({ upper, knee, side, col, rows }: PantsLeg, id: string): void {
  const thread = tint(col, '#d7ac78', id === 'jeans' ? 0.52 : 0.29);
  pocketArc(upper, side, thread);
  backPocket(upper, side, col, thread);
  surfaceStrip(upper, rows.upper, side * 1.27, 0.034, thread);
  surfaceStrip(knee, rows.lower, side * 1.27, 0.034, thread);
}

function jeansTrim(leg: PantsLeg): void {
  denimStitching(leg, 'jeans');
  const { upper, knee, side, col, fit } = leg;
  rolledHem(knee, fit.length, fit.hem + 0.007, fit.hem + 0.004, pale(col, 0.22), 0.045);
  oval(upper, GOLD, [side * 0.112, -0.084, 0.137], [0.008, 0.008, 0.004], null, 'metal', true);
}

function wideLegTrim(leg: PantsLeg): void {
  denimStitching(leg, 'wideleg');
  const { knee, side, col, rows } = leg;
  surfaceStrip(knee, rows.lower, side * 0.51, 0.045, pale(col, 0.12));
}

function joggersTrim({ upper, knee, side, col, fit }: PantsLeg): void {
  const { length } = fit;
  rolledHem(knee, length - 0.001, 0.119, 0.12, dark(col, 0.29), 0.058);
  for (const y of [length + 0.01, length + 0.028])
    rolledHem(knee, y, 0.122, 0.122, pale(col, 0.08), 0.004);
  pocketArc(upper, side, dark(col, 0.3));
}

function trackPantsTrim({ upper, knee, side, col, rows, fit }: PantsLeg): void {
  const limbs: readonly (readonly [Object3D, readonly Section[]])[] = [
    [upper, rows.upper],
    [knee, rows.lower],
  ];
  for (const [parent, section] of limbs) {
    surfaceStrip(parent, section, side * 1.1, 0.18, CREAM);
    surfaceStrip(parent, section, side * 1.34, 0.083, pale(col, 0.64));
  }
  rolledHem(knee, fit.length, 0.142, 0.136, dark(col, 0.25), 0.025);
}

function slacksTrim({ upper, knee, side, col, rows }: PantsLeg): void {
  surfaceStrip(upper, rows.upper, side * 0.042, 0.057, pale(col, 0.095));
  surfaceStrip(knee, rows.lower, side * 0.042, 0.054, pale(col, 0.095));
  const p = group(upper, side * 0.049, -0.06, -0.158);
  p.rotation.y = PI - side * 0.25;
  patch(p, dark(col, 0.37), [0, 0, 0], [0.145, 0.017, 0.006], 0.004);
  cord(
    upper,
    [
      [side * 0.071, -0.018, 0.15],
      [side * 0.115, -0.085, 0.131],
      [side * 0.146, -0.133, 0.104],
    ],
    [0.003, 0.007, 0.002],
    dark(col, 0.27),
    fine,
  );
}

/** A flap of lighter cloth on the outside of the bell. */
function flaresTrim({ upper, knee, side, col, rows }: PantsLeg): void {
  const g = geometryGrid(
    4,
    rows.lower.length - 1,
    (u, v, j) => {
      const r = at(rows.lower, j),
        a = side * 1.06 + (u - 0.5) * (0.02 + 0.88 * (1 - v) ** 2);
      return [
        (r[4] ?? 0) + (r[1] + 0.004) * signedPow(Math.sin(a), 0.86),
        r[0],
        (r[3] ?? 0) + (r[2] + 0.004) * signedPow(Math.cos(a), 0.86),
      ];
    },
    false,
  );
  mesh(knee, g, tint(col, '#c4a695', 0.34));
  pocketArc(upper, side, pale(col, 0.27));
}

function leggingsTrim({ upper, knee, side, col, rows }: PantsLeg): void {
  surfaceStrip(upper, rows.upper, side * 1.11, 0.54, dark(col, 0.29));
  surfaceStrip(knee, rows.lower, side * 1.09, 0.56, dark(col, 0.29));
  for (const y of [-0.214, -0.177]) {
    cord(
      knee,
      [
        [side * 0.11, y, 0.03],
        [side * 0.086, y + 0.018, 0.086],
        [side * 0.045, y + 0.032, 0.11],
      ],
      [0.003, 0.007, 0.002],
      pale(col, 0.43),
      fine,
    );
  }
}

/** The leather patches on the thighs and shins, and the pocket. */
function ridingTrim({ upper, knee, side, col, fit }: PantsLeg): void {
  oval(
    upper,
    tint(col, '#704737', 0.61),
    [side * 0.023, -0.283, 0.126],
    [0.097, 0.108, 0.021],
    [-0.13, side * 0.09, side * 0.12],
    'soft',
    true,
  );
  oval(
    knee,
    tint(col, '#704737', 0.56),
    [side * 0.022, -0.035, 0.123],
    [0.088, 0.076, 0.016],
    [0.08, side * 0.1, side * 0.12],
    'soft',
    true,
  );
  pocketArc(upper, side, dark(col, 0.4));
  rolledHem(knee, fit.length, 0.111, 0.111, dark(col, 0.31), 0.035);
}

interface PantsStyle {
  fit: PantsFit;
  trim: (leg: PantsLeg) => void;
}

const styles: ReadonlyMap<string, PantsStyle> = new Map<string, PantsStyle>([
  [
    'jeans',
    {
      fit: { hip: 0.169, knee: 0.15, calf: 0.137, hem: 0.13, length: -0.286 },
      trim: jeansTrim,
    },
  ],
  [
    'slacks',
    {
      fit: { hip: 0.172, knee: 0.148, calf: 0.137, hem: 0.125, length: -0.29 },
      trim: slacksTrim,
    },
  ],
  [
    'joggers',
    {
      fit: { hip: 0.18, knee: 0.162, calf: 0.157, hem: 0.114, length: -0.279 },
      trim: joggersTrim,
    },
  ],
  [
    'trackpants',
    {
      fit: { hip: 0.176, knee: 0.162, calf: 0.154, hem: 0.136, length: -0.278 },
      trim: trackPantsTrim,
    },
  ],
  [
    'wideleg',
    {
      fit: { hip: 0.182, knee: 0.182, calf: 0.187, hem: 0.191, length: -0.314, spread: 0.018 },
      trim: wideLegTrim,
    },
  ],
  [
    'flares',
    {
      fit: { hip: 0.16, knee: 0.131, calf: 0.161, hem: 0.211, length: -0.323, spread: 0.025 },
      trim: flaresTrim,
    },
  ],
  [
    'leggings',
    {
      fit: { hip: 0.152, knee: 0.119, calf: 0.12, hem: 0.095, length: -0.258 },
      trim: leggingsTrim,
    },
  ],
  [
    'riding',
    {
      fit: { hip: 0.2, knee: 0.137, calf: 0.121, hem: 0.107, length: -0.282, spread: 0.008 },
      trim: ridingTrim,
    },
  ],
]);

/** Draws the trousers `id`; false when it is not a pair of shaped trousers. */
export function pantsLeg(
  upper: Object3D,
  knee: Object3D,
  side: number,
  id: string,
  col: string,
): boolean {
  const style = styles.get(id);
  if (!style) return false;
  const rows = pantsSections(style.fit, side);
  profile(upper, rows.upper, col, pantOptions);
  profile(knee, rows.lower, col, pantOptions);
  style.trim({ upper, knee, side, col, rows, fit: style.fit });
  return true;
}
