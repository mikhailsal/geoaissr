import { PI, dark, group, oval, pale, patch, type Paint, type Vec3 } from '../kit';
import { cord, profile, type Section } from '../shapes';
import type { Object3D } from 'three';
import { section, stripe, type Garment } from './garment';
import { ivory } from './palette';
import type { BareStyle, FabricStyle, SleeveStyle } from './sleeve-recipes';
import {
  bellForearm,
  gatheredForearm,
  lowerSkin,
  lowerSleeve,
  puffSleeve,
  upperSkin,
  upperSleeve,
} from './sleeve-tables';

/** The two cloth shells of an arm; a short sleeve has no forearm shell. */
export interface SleeveShells {
  u: Garment;
  l: Garment | null;
}

export function armShape(
  root: Object3D,
  rows: readonly Section[],
  color: Paint,
  power = 0.98,
): Garment {
  profile(root, rows, color, { segments: 22, power });
  return { root, rows, color, power };
}

function scaled(rows: readonly Section[], factor: number): Section[] {
  return rows.map(([y, x, z]): Section => [y, x * factor, z * factor]);
}

/** The upper-arm outline with the sleeve cut off at `upperCut`, hem first. */
function cutAt(rows: readonly Section[], upperCut: number): Section[] {
  const [, rx, rz] = section(rows, upperCut);
  return [
    [upperCut + 0.013, rx * 0.85, rz * 0.85],
    [upperCut, rx * 0.97, rz * 0.97],
    [upperCut + 0.008, rx, rz],
    ...rows.filter((r) => r[0] > upperCut + 0.008),
  ];
}

function upperRows(style: FabricStyle): Section[] {
  if (style.shape === 'puff') return [...puffSleeve];
  return scaled(upperSleeve, style.volume ?? 1);
}

function forearmRows(style: FabricStyle): Section[] {
  const volume = style.volume ?? 1;
  if (style.shape === 'bell') return [...bellForearm];
  if (style.shape === 'gathered') return [...gatheredForearm];
  if (style.shape === 'puff') return scaled(lowerSleeve, 0.84);
  return scaled(lowerSleeve, volume);
}

/** A short or rolled sleeve: the cloth stops above the elbow and the bare arm shows below. */
function cutSleeve(upper: Object3D, style: FabricStyle, cut: 'short' | 'rolled'): SleeveShells {
  const upperCut = cut === 'short' ? -0.212 : -0.335;
  const u = armShape(upper, cutAt(upperRows(style), upperCut), style.upper);
  stripe(u, upperCut + 0.009, upperCut + (cut === 'rolled' ? 0.072 : 0.039), style.cuff, 0.008);
  return { u, l: null };
}

/** The cloth sleeve of the arm, over a bare arm when the sleeve is cut short. */
export function fabricSleeves(
  upper: Object3D,
  lower: Object3D,
  style: SleeveStyle,
  skin: Paint,
): SleeveShells | null {
  const cut = style.length;
  if (cut) {
    profile(upper, upperSkin, skin, { segments: 20 });
    profile(lower, lowerSkin, skin, { segments: 20 });
  }
  if (isBare(style)) return null;
  if (style.length) return cutSleeve(upper, style, style.length);
  const u = armShape(upper, upperRows(style), style.upper);
  const l = armShape(lower, forearmRows(style), style.lower ?? style.upper);
  stripe(l, -0.323, -0.258, style.cuff, 0.007);
  if (style.shape === 'puff') stripe(u, -0.326, -0.296, pale(style.upper, 0.18), 0.007);
  return { u, l };
}

function isBare(style: SleeveStyle): style is BareStyle {
  return style.length === 'bare';
}

/** A line of piping or a seam down the arm, at the given heights. */
export function armLine(
  s: Garment,
  sign: number,
  levels: readonly number[],
  color: Paint,
  r = 0.008,
): void {
  const pts = levels.map((y): Vec3 => {
    const [, rx, rz] = section(s.rows, y);
    return [sign * rx * 0.93, y, rz * 0.41];
  });
  cord(s.root, pts, r, color, {
    sides: 6,
    steps: Math.max(6, pts.length * 2),
    out: [sign, 0, 0.24],
  });
}

export type SleeveMarkType = 'rank' | 'pocket' | 'round';

function rankStripes(mark: Object3D, col: Paint): void {
  for (let i = 0; i < 2; i++)
    cord(
      mark,
      [
        [-0.045, 0.03 - i * 0.037, 0.012],
        [0, 0.055 - i * 0.037, 0.015],
        [0.045, 0.03 - i * 0.037, 0.012],
      ],
      0.009,
      col,
      { sides: 6, steps: 6 },
    );
}

function pocketPatch(mark: Object3D, col: Paint): void {
  patch(mark, col, [0, -0.005, 0], [0.099, 0.139, 0.02], 0.018);
  patch(mark, pale(col, 0.32), [0, 0.033, 0.015], [0.095, 0.034, 0.009], 0.006);
}

function roundBadge(mark: Object3D, col: Paint): void {
  oval(mark, col, [0, 0, 0.004], [0.057, 0.058, 0.01], null, 'soft', true);
  oval(mark, dark(col, 0.48), [0, 0, 0.011], [0.038, 0.039, 0.008], null, 'soft', true);
  cord(
    mark,
    [
      [-0.026, -0.013, 0.023],
      [0, 0.002, 0.024],
      [0.024, 0.016, 0.023],
    ],
    0.005,
    ivory,
    { sides: 5, steps: 5 },
  );
}

/** A badge, rank stripes or a pocket on the outer upper arm. */
export function sleeveMark(u: Garment, side: number, col: Paint, type: SleeveMarkType): void {
  const [, rx] = section(u.rows, -0.106);
  const mark = group(u.root, side * rx, -0.106, 0.001);
  mark.rotation.y = (side * PI) / 2;
  if (type === 'rank') rankStripes(mark, col);
  else if (type === 'pocket') pocketPatch(mark, col);
  else roundBadge(mark, col);
}
