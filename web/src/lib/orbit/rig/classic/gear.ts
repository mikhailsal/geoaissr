import type { Object3D } from 'three';
import { CREAM, INK, PI, TAU, dark, group, oval, pale, patch, type Vec3 } from '../kit';
import { faceZ } from '../face-surface';
import { cord, profile, strand } from '../shapes';
import { legacyTint } from '../body/hat-fit';

const HEADSET_ORANGE = '#e88a48';

// The arc of the headband over the head, drawn from ear to ear.
function headbandPoints(rx: number, ry: number, y: number, z: number): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i <= 18; i++) {
    const a = (PI * i) / 18;
    pts.push([rx * Math.cos(a), y + ry * Math.sin(a), z + 0.014 * Math.sin(a)]);
  }
  return pts;
}

function earCup(parent: Object3D, s: number, dye: (raw: string) => string): void {
  const ear = group(parent, s * 0.696, 0.525, -0.012);
  ear.rotation.z = s * -0.057;
  oval(ear, '#292834', [s * 0.022, 0, 0], [0.095, 0.206, 0.157]);
  oval(ear, '#453e43', [s * 0.08, 0, 0], [0.083, 0.204, 0.156]);
  oval(ear, dye('#e99843'), [s * 0.121, 0, 0], [0.077, 0.184, 0.138]);
  oval(ear, dye('#f8b366'), [s * 0.169, 0.004, 0.003], [0.036, 0.151, 0.11]);
  const side = group(ear, s * 0.195, 0.01, 0.004);
  side.rotation.y = (s * PI) / 2;
  oval(side, dye('#ce792e'), [0, 0, 0], [0.078, 0.1, 0.012], null, 'soft', true);
  oval(side, dye('#f8b767'), [0, 0, 0.009], [0.071, 0.092, 0.009], null, 'soft', true);
  for (let k = -1; k <= 1; k++)
    patch(
      side,
      dye('#84522f'),
      [k * 0.025, k * 0.01, 0.018],
      [0.009, 0.041, 0.005],
      0.004,
      [0, 0, -0.24],
    );
  patch(
    ear,
    '#505064',
    [s * 0.088, 0.165, -0.03],
    [0.067, 0.129, 0.067],
    0.021,
    [0, 0, s * 0.06],
    'metal',
  );
  oval(ear, '#c5ad87', [s * 0.126, 0.178, -0.022], [0.012, 0.025, 0.025], null, 'metal', true);
}

export function drawHeadset(parent: Object3D, col: string = HEADSET_ORANGE): void {
  const dye = (raw: string): string => legacyTint(raw, HEADSET_ORANGE, col);
  strand(
    parent,
    headbandPoints(0.752, 0.865, 0.549, -0.041),
    [0.035, 0.055, 0.061, 0.055, 0.035],
    [0.061, 0.086, 0.091, 0.086, 0.061],
    INK,
    { sides: 12, steps: 42 },
  );
  strand(
    parent,
    headbandPoints(0.789, 0.914, 0.549, -0.041),
    [0.024, 0.03, 0.034, 0.03, 0.024],
    [0.044, 0.065, 0.068, 0.065, 0.044],
    dye('#f19b46'),
    { sides: 12, steps: 42 },
  );
  for (const s of [-1, 1]) earCup(parent, s, dye);
}

export function drawShades(parent: Object3D, col: string = '#444859'): void {
  const frame = col === '#444859' ? '#252432' : dark(col, 0.12);
  for (const s of [-1, 1]) {
    const lens = group(parent, s * 0.264, 0.573, faceZ(0.264, 0.573) + 0.062);
    lens.rotation.y = s * 0.28;
    lens.rotation.z = s * 0.035;
    patch(lens, frame, [0, 0, 0], [0.383, 0.206, 0.045], 0.064);
    patch(lens, '#534f63', [0, -0.009, 0.045], [0.342, 0.158, 0.015], 0.049, null, 'gloss');
    strand(
      lens,
      [
        [-0.117, 0.022, 0.06],
        [-0.078, 0.051, 0.06],
        [-0.043, 0.052, 0.06],
      ],
      [0.003, 0.008, 0.001],
      [0.002, 0.004, 0.001],
      '#a29da7',
    );
    cord(
      parent,
      [
        [s * 0.41, 0.607, 0.49],
        [s * 0.551, 0.617, 0.404],
        [s * 0.64, 0.596, 0.21],
        [s * 0.68, 0.536, 0.005],
      ],
      0.022,
      frame,
    );
  }
  cord(
    parent,
    [
      [-0.103, 0.603, 0.607],
      [0, 0.628, 0.626],
      [0.103, 0.603, 0.607],
    ],
    0.024,
    frame,
  );
}

// The knit cap, its rolled rim, the ribs on the rim and the small tag at the front.
export function drawBeanie(parent: Object3D, knit: string = '#a494ce'): void {
  const rib = legacyTint('#8273ab', '#a494ce', knit);
  profile(
    parent,
    [
      [0.757, 0.663, 0.543, -0.025],
      [0.789, 0.711, 0.584, -0.025],
      [0.904, 0.724, 0.602, -0.024],
      [1.03, 0.676, 0.562, -0.026],
      [1.177, 0.594, 0.496, -0.022],
      [1.307, 0.456, 0.389, -0.019],
      [1.414, 0.293, 0.249, -0.032],
      [1.463, 0.118, 0.109, -0.07],
      [1.466, 0.013, 0.012, -0.088],
    ],
    knit,
    { segments: 44 },
  );
  profile(
    parent,
    [
      [0.773, 0.671, 0.548, -0.025],
      [0.789, 0.725, 0.602, -0.024],
      [0.817, 0.746, 0.612, -0.024],
      [0.964, 0.722, 0.599, -0.024],
      [0.981, 0.698, 0.568, -0.024],
    ],
    rib,
    { segments: 50 },
  );
  for (let i = 0; i < 46; i++) {
    const a = (i / 46) * TAU,
      sn = Math.sin(a),
      cs = Math.cos(a);
    cord(
      parent,
      [
        [0.728 * sn, 0.808, 0.604 * cs - 0.024],
        [0.74 * sn, 0.849, 0.611 * cs - 0.024],
        [0.722 * sn, 0.956, 0.599 * cs - 0.024],
      ],
      [0.002, 0.006, 0.002],
      pale(rib, 0.079),
      { sides: 5, steps: 5, center: [0, 0.84, -0.02] },
    );
  }
  patch(parent, CREAM, [-0.359, 0.869, 0.516], [0.108, 0.074, 0.01], 0.009, [0, -0.36, 0.02]);
  patch(parent, '#796e88', [-0.362, 0.866, 0.524], [0.044, 0.015, 0.003], 0.002, [0, -0.36, -0.25]);
}
