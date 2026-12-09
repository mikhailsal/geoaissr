import type { Object3D } from 'three';
import { CREAM, PI, TAU, dark, group, mesh, oval, pale, patch } from '../kit';
import { cord, geometryGrid, profile, type Section } from '../shapes';
import { GOLD } from './constants';
import {
  arcBand,
  backTab,
  laces,
  radiusAt,
  shell,
  shoeOptions,
  sole,
  vampStitch,
} from './shoe-parts';
import type { ShoeInput } from './shoe-parts';

/** The measures that tell the boots apart: width, length, where the sole ends and its tread. */
interface BootShape {
  w: number;
  z: number;
  cz: number;
  base: number;
  tread: string;
}

function bootShape(id: string): BootShape {
  const ice = id === 'moonboots',
    western = id === 'westernboots',
    chelsea = id === 'chelsea';
  return {
    w: ice ? 0.194 : western ? 0.159 : 0.174,
    z: western ? 0.25 : ice ? 0.259 : 0.239,
    cz: western ? 0.091 : 0.067,
    base: ice ? -0.114 : western ? -0.15 : -0.143,
    tread: ice ? '#62647b' : western ? '#74533e' : chelsea ? '#4b4142' : '#33313a',
  };
}

/** Set into the edge of the sole, clear of the turntable. */
function lugTread(ankle: Object3D, s: number, col: string): void {
  for (const z of [-0.092, -0.015, 0.066, 0.145, 0.212]) {
    const x = s * (0.167 - (0.04 * Math.abs(z - 0.055)) / 0.17);
    patch(ankle, col, [x, -0.172, z], [0.034, 0.033, 0.051], 0.007, [0, s * 0.05, 0]);
  }
}

/** The sections of the foot of a boot; the shaft is added by the kind of boot. */
function footSections({ w, z, cz, base }: BootShape, ice: boolean): Section[] {
  return [
    [base - 0.002, w * 0.975, z * 0.98, cz],
    [-0.1, w, z * 0.96, cz * 0.93],
    [-0.065, w * 0.965, z * 0.91, cz * 0.84],
    [-0.013, w * 0.89, z * 0.72, cz * 0.48],
    [0.036, w * 0.81, z * 0.57, 0],
    [0.093, w * (ice ? 0.89 : 0.83), ice ? 0.153 : 0.136, -0.009],
  ];
}

function moonBootBands(ankle: Object3D, rows: Section[], col: string): void {
  const rings: readonly (readonly [number, number])[] = [
    [0.047, 0.068],
    [0.122, 0.148],
    [0.169, 0.194],
  ];
  for (const [lo, hi] of rings) {
    const [, rx, rz, c = 0] = radiusAt(rows, (lo + hi) / 2);
    profile(
      ankle,
      [
        [lo, rx * 0.99, rz * 0.99, c],
        [lo + 0.006, rx + 0.008, rz + 0.008, c],
        [hi - 0.005, rx + 0.008, rz + 0.008, c],
        [hi, rx, rz, c],
      ],
      pale(col, 0.12),
      shoeOptions,
    );
  }
  const straps: readonly (readonly [number, number])[] = [
    [-0.04, -0.015],
    [0.079, 0.105],
  ];
  for (const heights of straps) arcBand(ankle, rows, [-1.6, 1.6], heights, dark(col, 0.37), 0.009);
}

function moonBoots({ ankle, side: s, color: col, accent }: ShoeInput, rows: Section[]): void {
  moonBootBands(ankle, rows, col);
  const tag = group(ankle, s * 0.169, 0.094, 0.028);
  tag.rotation.y = s * 1.39;
  patch(tag, pale(accent, 0.2), [0, 0, 0.008], [0.085, 0.063, 0.019], 0.013);
  patch(tag, CREAM, [0, 0, 0.02], [0.05, 0.015, 0.004], 0.004);
}

/** The tall shaft of a western boot, with a scooped top. */
function westernShaft(ankle: Object3D, col: string): void {
  const crown = geometryGrid(48, 5, (u, v) => {
    const a = u * TAU,
      r = 0.154 + 0.007 * v;
    return [
      r * Math.sin(a),
      0.168 + v * (0.041 + 0.07 * Math.abs(Math.sin(a)) ** 2),
      -0.009 + (r - 0.008) * Math.cos(a),
    ];
  });
  mesh(ankle, crown, col);
}

function westernBoots({ ankle, side: s, color: col }: ShoeInput, rows: Section[]): void {
  westernShaft(ankle, col);
  const piping = pale(col, 0.36);
  for (const side of [-1, 1]) {
    cord(
      ankle,
      [
        [side * 0.109, 0.195, 0.103],
        [side * 0.076, 0.142, 0.126],
        [side * 0.066, 0.128, 0.132],
        [side * 0.031, 0.154, 0.141],
        [0, 0.122, 0.145],
      ],
      [0.004, 0.007, 0.006, 0.006, 0.003],
      piping,
      { sides: 6, steps: 12 },
    );
  }
  const p = group(ankle, s * 0.143, 0.181, 0.005);
  p.rotation.y = (s * PI) / 2;
  patch(p, dark(col, 0.21), [0, 0.016, 0.006], [0.037, 0.105, 0.013], 0.008);
  oval(p, GOLD, [0, 0.031, 0.017], [0.009, 0.01, 0.004], null, 'metal', true);
  vampStitch(ankle, rows, piping, 0.097);
}

function chelseaBoots({ ankle, side: s, color: col }: ShoeInput, rows: Section[]): void {
  const panel = group(ankle, s * 0.139, 0.075, -0.015);
  panel.rotation.y = (s * PI) / 2;
  patch(panel, dark(col, 0.59), [0, 0, 0.003], [0.126, 0.129, 0.013], 0.023, [0, 0, s * 0.1]);
  for (const dy of [-0.034, -0.012, 0.01, 0.032])
    patch(panel, pale(dark(col, 0.55), 0.06), [0, dy, 0.011], [0.091, 0.006, 0.003], 0.002);
  arcBand(ankle, rows, [PI - 0.76, PI + 0.76], [-0.062, 0.073], dark(col, 0.21));
  arcBand(ankle, rows, [-1.23, 1.23], [-0.086, -0.079], pale(col, 0.12));
  backTab(ankle, 0.159, -0.142, pale(col, 0.24));
}

function combatBoots({ ankle, color: col }: ShoeInput, rows: Section[]): void {
  laces(ankle, rows, [-0.041, 0.151], 6, 0.077, '#c9b79c', { eyelets: true });
  arcBand(ankle, rows, [-1.2, 1.2], [-0.09, -0.081], dark(col, 0.3));
  arcBand(ankle, rows, [PI - 0.98, PI + 0.98], [0.135, 0.161], pale(col, 0.12));
  backTab(ankle, 0.191, -0.156, pale(col, 0.21));
}

/** The shaft sections added above the foot, by kind of boot. */
function shaftSections(id: string): Section[] {
  switch (id) {
    case 'moonboots':
      return [
        [0.141, 0.181, 0.174, -0.009],
        [0.188, 0.184, 0.174, -0.01],
        [0.212, 0.165, 0.153, -0.012],
        [0.213, 0.127, 0.118, -0.012],
      ];
    case 'westernboots':
      return [
        [0.132, 0.145, 0.143, -0.01],
        [0.174, 0.157, 0.149, -0.009],
      ];
    case 'chelsea':
      return [
        [0.128, 0.145, 0.14, -0.008],
        [0.153, 0.143, 0.139, -0.01],
        [0.156, 0.116, 0.112, -0.01],
      ];
    default:
      return [
        [0.153, 0.154, 0.15, -0.011],
        [0.182, 0.157, 0.15, -0.011],
        [0.187, 0.129, 0.121, -0.011],
      ];
  }
}

/** Combat, Chelsea, moon and western boots. */
export function boots(input: ShoeInput, id: string): void {
  const { ankle, side: s, color: col } = input;
  const ice = id === 'moonboots',
    western = id === 'westernboots',
    chelsea = id === 'chelsea';
  const shape = bootShape(id);
  const { w, z, cz, base, tread } = shape;
  sole(ankle, {
    rx: w,
    rz: z,
    cz,
    top: base,
    color: western ? '#987350' : ice ? '#bcbac9' : tread,
    edge: dark(tread, 0.5),
  });
  if (!western && !chelsea) lugTread(ankle, s, dark(tread, 0.33));
  const rows = footSections(shape, ice);
  rows.push(...shaftSections(id));
  shell(ankle, rows, col, chelsea ? 'gloss' : 'soft');
  if (ice) moonBoots(input, rows);
  else if (western) westernBoots(input, rows);
  else if (chelsea) chelseaBoots(input, rows);
  else combatBoots(input, rows);
}
