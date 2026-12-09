import type { Object3D } from 'three';
import { PI, TAU, dark, group, mesh, oval, pale, patch, type Vec3 } from '../kit';
import { cord, geometryGrid, signedPow, strand, type Section } from '../shapes';
import { GOLD } from './constants';
import { arcBand, bow, footSurface, shell, sole, type ShoeInput } from './shoe-parts';

/** The bare foot every open shoe is built around. */
function bareFoot(ankle: Object3D, skin: string): Section[] {
  const rows: Section[] = [
    [-0.164, 0.103, 0.174, 0.067],
    [-0.146, 0.143, 0.212, 0.07],
    [-0.108, 0.151, 0.217, 0.066],
    [-0.077, 0.143, 0.193, 0.054],
    [-0.048, 0.128, 0.157, 0.038],
    [-0.012, 0.11, 0.12, 0.018],
    [0.043, 0.094, 0.094, 0],
    [0.093, 0.092, 0.092, -0.008],
  ];
  shell(ankle, rows, skin);
  return rows;
}

function instepStrap(
  ankle: Object3D,
  foot: readonly Section[],
  [frontY, sideY]: readonly [number, number],
  height: number,
  skew: number,
  col: string,
): void {
  const geom = geometryGrid(
    30,
    4,
    (u, v) => {
      const angle = -1.58 + u * 3.16;
      const y =
        frontY +
        (sideY - frontY) * Math.sin(angle) ** 2 +
        skew * Math.sin(angle) +
        (v - 0.5) * height;
      return footSurface(foot, angle, y, 0.01);
    },
    false,
  );
  mesh(ankle, geom, col);
}

/** Toes of a sandal: five balls, the first by the big toe. */
function toes(ankle: Object3D, s: number, skin: string): void {
  for (let i = 0; i < 5; i++) {
    const dx = s * (0.085 - i * 0.039),
      z = 0.242 + (4 - Math.abs(i - 1)) * 0.009;
    oval(
      ankle,
      skin,
      [dx, -0.104 + i * 0.001, z],
      [0.035 - i * 0.003, 0.025, 0.043 - i * 0.002],
      [0.13, 0, -s * 0.04],
      'soft',
      true,
    );
  }
}

function sandal({ ankle, side: s, color: col, skin }: ShoeInput, foot: readonly Section[]): void {
  toes(ankle, s, skin);
  instepStrap(ankle, foot, [-0.068, -0.109], 0.031, 0.01, col);
  instepStrap(ankle, foot, [-0.003, -0.066], 0.032, -0.014, col);
  arcBand(ankle, foot, [PI - 0.96, PI + 0.96], [-0.062, -0.026], col, 0.009);
  const clip = group(ankle, s * 0.128, -0.047, 0.074);
  clip.rotation.y = s * 1.2;
  patch(clip, GOLD, [0, 0, 0.006], [0.05, 0.034, 0.008], 0.007, null, 'metal');
  patch(clip, col, [0, 0, 0.012], [0.031, 0.017, 0.004], 0.003);
}

/** The upper of a flat: it sinks to the outsole at the bottom and rounds into a leather toe. */
function flatUpper(
  ankle: Object3D,
  foot: readonly Section[],
  col: string,
  isBallet: boolean,
): Vec3 {
  const point = (u: number, v: number): [number, number, number] => {
    const angle = u * TAU,
      sn = Math.sin(angle),
      cs = Math.cos(angle);
    const front = Math.max(0, cs),
      heel = Math.max(0, -cs);
    const edgeY = -0.065 + (isBallet ? 0.026 : 0.032) * front + 0.039 * heel;
    const y = -0.15 + v * (edgeY + 0.15);
    const pos = footSurface(foot, angle, y, 0.01 + 0.003 * (1 - v));
    // Match the outsole at the bottom; ease into a rounded leather toe.
    const baseX = 0.162 * signedPow(sn, 0.8),
      baseZ = 0.067 + 0.225 * signedPow(cs, 0.8);
    const skirt = Math.max(0, 1 - v / 0.4) ** 2;
    pos[0] += skirt * (baseX - pos[0]);
    pos[2] += skirt * (baseZ - pos[2]) + 0.014 * front * (1 - v) ** 1.7;
    return pos;
  };
  mesh(ankle, geometryGrid(48, 14, point), col, isBallet ? 'soft' : 'gloss');
  const edge = Array.from({ length: 41 }, (_, i) => point(i / 40, 1));
  cord(ankle, edge, 0.004, pale(col, 0.14), { center: [0, -0.082, 0.04], sides: 6, steps: 48 });
  return point(0, 1);
}

function balletFlat({ ankle, color: col }: ShoeInput, foot: readonly Section[], rim: Vec3): void {
  bow(ankle, [0, rim[1] + 0.003, rim[2] + 0.006], pale(col, 0.37));
  for (const side of [-1, 1]) {
    const pts: Vec3[] = [];
    for (let i = 0; i <= 15; i++) {
      const u = i / 15,
        a = side * (u * TAU * 0.81 - 0.9);
      pts.push(footSurface(foot, a, -0.028 + 0.105 * u, 0.006));
    }
    strand(ankle, pts, [0.009, 0.012, 0.009], [0.004, 0.004, 0.003], pale(col, 0.29), {
      center: [0, 0.02, -0.008],
      sides: 6,
      steps: 18,
    });
  }
}

function maryJane({ ankle, side: s, color: col }: ShoeInput, foot: readonly Section[]): void {
  instepStrap(ankle, foot, [0.012, -0.048], 0.024, 0.003, dark(col, 0.13));
  const clip = group(ankle, s * 0.137, -0.037, 0.042);
  clip.rotation.y = s * 1.28;
  patch(clip, GOLD, [0, 0, 0], [0.05, 0.035, 0.009], 0.006, null, 'metal');
  patch(clip, col, [0, 0, 0.006], [0.031, 0.016, 0.004], 0.003);
}

/** Sandals, Mary Janes and ballet flats: the foot shows, or most of it. */
export function openShoe(input: ShoeInput, id: string): void {
  const { ankle, color: col, skin } = input;
  const isSandal = id === 'sandals';
  sole(ankle, {
    rx: 0.167,
    rz: 0.231,
    cz: 0.067,
    top: isSandal ? -0.15 : -0.152,
    color: isSandal ? '#c09971' : dark(col, 0.34),
    edge: isSandal ? '#825f4d' : '#705f5e',
  });
  const foot = bareFoot(ankle, skin);
  if (isSandal) {
    sandal(input, foot);
    return;
  }
  const isBallet = id === 'ballet';
  const rim = flatUpper(ankle, foot, col, isBallet);
  if (isBallet) balletFlat(input, foot, rim);
  else maryJane(input, foot);
}
