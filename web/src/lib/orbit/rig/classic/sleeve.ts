import type { Object3D } from 'three';
import { INK, PI, dark, group, pale, patch, type Paint } from '../kit';
import { profile, type Section } from '../shapes';
import type { ClassicTopId } from './top';

const UPPER_ROWS: readonly Section[] = [
  [-0.433, 0.004, 0.005],
  [-0.42, 0.055, 0.059],
  [-0.397, 0.101, 0.108],
  [-0.363, 0.121, 0.128],
  [-0.327, 0.133, 0.14],
  [-0.223, 0.146, 0.147],
  [-0.106, 0.157, 0.163],
  [-0.028, 0.157, 0.156],
  [0.029, 0.138, 0.136],
  [0.077, 0.103, 0.105],
  [0.099, 0.052, 0.055],
  [0.102, 0.002, 0.003],
];

// The tube of the sleeve and its cuff. The vest has short quilted arms, the hoodie roomier ones.
function drawSleeveTubes(upper: Object3D, lower: Object3D, id: ClassicTopId, col: Paint): void {
  const isVest = id === 'vest',
    tech = id === 'tech',
    hoodie = id === 'hoodie';
  const main = isVest ? '#e9dec4' : col,
    cuff = isVest ? '#cdc3ae' : tech ? '#353545' : dark(col, hoodie ? 0.26 : 0.6);
  const volume = isVest ? 0.91 : hoodie ? 1.055 : 1;
  profile(
    upper,
    UPPER_ROWS.map(([y, x, z]): Section => [y, x * volume, z * volume]),
    main,
    { segments: 24 },
  );
  profile(
    lower,
    [
      [-0.338, 0.09, 0.091],
      [-0.311, 0.107, 0.106],
      [-0.24, 0.121, 0.119],
      [-0.1, 0.133, 0.135],
      [-0.02, 0.136, 0.14],
      [0.025, 0.129, 0.133],
      [0.065, 0.108, 0.108],
      [0.083, 0.035, 0.037],
    ],
    main,
    { segments: 24 },
  );
  profile(
    lower,
    [
      [-0.34, 0.087, 0.089],
      [-0.332, 0.113, 0.111],
      [-0.307, 0.119, 0.115],
      [-0.261, 0.117, 0.114],
      [-0.25, 0.11, 0.11],
    ],
    cuff,
    { segments: 24 },
  );
}

// The left sleeve of the bomber carries a flag patch, the right one a pocket.
function drawBomberSleeve(upper: Object3D, lower: Object3D, s: number, col: Paint): void {
  profile(
    lower,
    [
      [-0.236, 0.119, 0.119],
      [-0.224, 0.124, 0.122],
      [-0.204, 0.125, 0.126],
      [-0.198, 0.124, 0.124],
    ],
    pale(col, 0.45),
    { segments: 22 },
  );
  if (s < 0) {
    const p = group(upper, s * 0.147, -0.135, 0.016);
    p.rotation.y = (s * PI) / 2;
    patch(p, INK, [0, 0, 0], [0.121, 0.105, 0.009], 0.018);
    patch(p, '#e9d6b3', [0, 0.023, 0.009], [0.083, 0.019, 0.003], 0.003);
    patch(p, '#b97e55', [0, -0.006, 0.009], [0.082, 0.016, 0.003], 0.003);
  } else {
    const pocket = group(upper, s * 0.134, -0.138, 0.004);
    pocket.rotation.y = (s * PI) / 2;
    patch(pocket, dark(col, 0.12), [0, 0, 0], [0.104, 0.14, 0.024], 0.018);
    patch(pocket, '#765238', [-0.013, 0, 0.016], [0.011, 0.093, 0.007], 0.004);
  }
}

function drawTechSleeve(upper: Object3D, lower: Object3D, s: number, col: Paint): void {
  const p = group(upper, s * 0.135, -0.076, 0.005);
  p.rotation.y = (s * PI) / 2;
  p.rotation.z = s * 0.067;
  patch(p, dark(col, 0.48), [0, 0, 0], [0.171, 0.124, 0.022], 0.045);
  for (let k = 0; k < 2; k++)
    patch(p, '#bbd9cc', [0, 0.021 - k * 0.035, 0.016], [0.073 + k * 0.033, 0.01, 0.005], 0.003);
  profile(
    lower,
    [
      [-0.23, 0.123, 0.12],
      [-0.222, 0.126, 0.122],
      [-0.193, 0.128, 0.126],
    ],
    '#a5c8bd',
    { segments: 22 },
  );
}

function drawVestSleeve(lower: Object3D): void {
  for (const y of [-0.181, -0.146]) {
    profile(
      lower,
      [
        [y, 0.132, 0.132],
        [y + 0.012, 0.132, 0.134],
      ],
      '#c2bba7',
      { segments: 20 },
    );
  }
}

/** The sleeve of one of the original tops, in the upper and lower arm. */
export function drawClassicSleeve(
  upper: Object3D,
  lower: Object3D,
  s: number,
  id: ClassicTopId,
  col: Paint,
): void {
  drawSleeveTubes(upper, lower, id, col);
  if (id === 'bomber') drawBomberSleeve(upper, lower, s, col);
  else if (id === 'tech') drawTechSleeve(upper, lower, s, col);
  else if (id === 'vest') drawVestSleeve(lower);
}
