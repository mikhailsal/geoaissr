import type { Object3D } from 'three';
import { CREAM, PI, dark, group, pale, patch } from '../kit';
import { cord, type Section } from '../shapes';
import { GOLD } from './constants';
import { arcBand, bow, frontZ, shell, sole, vampStitch, type ShoeInput } from './shoe-parts';

function loaferDetail(ankle: Object3D, rows: Section[], col: string): void {
  arcBand(ankle, rows, [-1.22, 1.22], [-0.046, -0.013], dark(col, 0.23), 0.009);
  const z = frontZ(rows, 0, -0.024, 0.018);
  patch(ankle, GOLD, [0, -0.024, z], [0.095, 0.023, 0.008], 0.008, [-0.56, 0, 0], 'metal');
  patch(ankle, dark(col, 0.35), [0, -0.023, z + 0.007], [0.04, 0.009, 0.003], 0.003, [-0.56, 0, 0]);
}

function moccasinDetail(ankle: Object3D, s: number, rows: Section[], col: string): void {
  arcBand(ankle, rows, [PI - 1.23, PI + 1.23], [-0.073, -0.031], pale(col, 0.17), 0.007);
  bow(ankle, [0, -0.015, frontZ(rows, 0, -0.015, 0.016)], '#826044');
  const p = group(ankle, s * 0.145, -0.065, -0.002);
  p.rotation.y = s * 1.4;
  for (const z of [-0.045, 0, 0.045])
    cord(
      p,
      [
        [z - 0.008, 0.015, 0],
        [z + 0.008, -0.006, 0.005],
      ],
      0.005,
      CREAM,
      { sides: 5, steps: 4 },
    );
}

/** Penny loafers and moccasins. */
export function slipOn({ ankle, side: s, color: col }: ShoeInput, id: string): void {
  const loafer = id === 'loafers';
  sole(ankle, {
    rx: 0.167,
    rz: 0.235,
    cz: 0.073,
    top: loafer ? -0.152 : -0.148,
    color: loafer ? '#635454' : '#9c785b',
    edge: loafer ? '#483d42' : '#805f4d',
  });
  const rows: Section[] = [
    [-0.152, 0.158, 0.227, 0.073],
    [-0.116, 0.163, 0.231, 0.07],
    [-0.086, 0.161, 0.22, 0.067],
    [-0.056, 0.151, 0.195, 0.057],
    [-0.022, 0.14, 0.163, 0.037],
    [0.012, 0.13, 0.128, 0.005],
    [0.039, 0.119, 0.114, -0.01],
    [0.043, 0.098, 0.097, -0.011],
  ];
  shell(ankle, rows, col, loafer ? 'gloss' : 'soft');
  vampStitch(ankle, rows, loafer ? pale(col, 0.19) : CREAM, loafer ? 0.111 : 0.119);
  if (loafer) loaferDetail(ankle, rows, col);
  else moccasinDetail(ankle, s, rows, col);
}
