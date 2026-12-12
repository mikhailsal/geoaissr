import { Color, Float32BufferAttribute, type Object3D } from 'three';
import { at, dark, mesh, oval, tint, type Paint } from '../kit';
import { geometryGrid } from '../shapes';
import { faceZ } from '../face-surface';

/** A cross-section of the nose: its height, its half width and how far it stands out. */
type NoseRow = readonly [y: number, halfWidth: number, forward: number];

// Cross-sections start just above the smile and finish on the bridge.
const smallNose: readonly NoseRow[] = [
  [0.38, 0.016, 0],
  [0.389, 0.041, 0.031],
  [0.407, 0.057, 0.059],
  [0.427, 0.051, 0.063],
  [0.449, 0.035, 0.037],
  [0.475, 0.02, 0],
];

const noseRows: Readonly<Record<string, readonly NoseRow[]>> = {
  small: smallNose,
  broad: [
    [0.345, 0.025, 0],
    [0.357, 0.085, 0.035],
    [0.375, 0.117, 0.081],
    [0.404, 0.134, 0.114],
    [0.432, 0.099, 0.109],
    [0.47, 0.06, 0.05],
    [0.535, 0.03, 0],
  ],
  upturn: [
    [0.361, 0.02, 0],
    [0.375, 0.055, 0.039],
    [0.4, 0.086, 0.091],
    [0.425, 0.09, 0.124],
    [0.453, 0.066, 0.103],
    [0.473, 0.042, 0.055],
    [0.518, 0.029, 0],
  ],
  straight: [
    [0.346, 0.023, 0],
    [0.364, 0.054, 0.051],
    [0.385, 0.066, 0.108],
    [0.423, 0.061, 0.117],
    [0.49, 0.053, 0.093],
    [0.556, 0.043, 0.06],
    [0.605, 0.021, 0],
  ],
  aquiline: [
    [0.347, 0.019, 0],
    [0.363, 0.048, 0.063],
    [0.384, 0.058, 0.114],
    [0.42, 0.064, 0.142],
    [0.466, 0.064, 0.146],
    [0.512, 0.054, 0.108],
    [0.566, 0.037, 0.042],
    [0.596, 0.02, 0],
  ],
  round: [
    [0.344, 0.028, 0],
    [0.36, 0.07, 0.045],
    [0.39, 0.096, 0.105],
    [0.426, 0.096, 0.145],
    [0.455, 0.079, 0.126],
    [0.48, 0.053, 0.066],
    [0.526, 0.027, 0],
  ],
  softsquare: [
    [0.352, 0.036, 0],
    [0.365, 0.087, 0.057],
    [0.384, 0.102, 0.095],
    [0.414, 0.101, 0.107],
    [0.449, 0.085, 0.098],
    [0.484, 0.056, 0.056],
    [0.539, 0.032, 0],
  ],
};

/** A smooth curve through one column of the rows, `t` of the way from row `i` to the next. */
function sectionValue(rows: readonly NoseRow[], i: number, t: number, col: 0 | 1 | 2): number {
  const a = at(rows, Math.max(0, i - 1))[col],
    b = at(rows, i)[col],
    c = at(rows, i + 1)[col],
    d = at(rows, Math.min(rows.length - 1, i + 2))[col];
  return (
    0.5 *
    (2 * b +
      (-a + c) * t +
      (2 * a - 5 * b + 4 * c - d) * t * t +
      (-a + 3 * b - 3 * c + d) * t * t * t)
  );
}

/** A nose that is a sculpted shell; its tip is a little warmer than the skin. */
function drawShellNose(head: Object3D, id: string, skin: Paint): void {
  const rows = noseRows[id] ?? smallNose;
  const base = new Color(skin),
    tip = base.clone().lerp(new Color('#ca7f64'), 0.135);
  const colors: number[] = [];
  const geo = geometryGrid(
    26,
    3 * (rows.length - 1),
    (u, v) => {
      const q = v * (rows.length - 1),
        i = Math.min(Math.floor(q), rows.length - 2),
        f = q - i;
      const y = sectionValue(rows, i, f, 0),
        w = sectionValue(rows, i, f, 1),
        d = Math.max(0, sectionValue(rows, i, f, 2));
      const across = 2 * u - 1,
        x = across * w;
      const shape =
        id === 'softsquare'
          ? Math.pow(1 - Math.pow(Math.abs(across), 3.5), 0.8)
          : Math.pow(1 - across * across, 0.76);
      const depth = d * shape;
      const warm = Math.min(1, depth / 0.07);
      colors.push(
        base.r + (tip.r - base.r) * warm,
        base.g + (tip.g - base.g) * warm,
        base.b + (tip.b - base.b) * warm,
      );
      return [x, y, faceZ(x, y) + depth + 0.002];
    },
    false,
  );
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  mesh(head, geo, skin);
}

/** The two nostrils of the noses that show them. */
function nostrils(head: Object3D, id: string, skin: Paint): void {
  const wide = id === 'broad' || id === 'softsquare';
  for (const s of [-1, 1]) {
    const x = (wide ? 0.079 : 0.056) * s,
      y = id === 'upturn' ? 0.393 : 0.381;
    const z = faceZ(x, y) + (wide ? 0.049 : 0.053);
    oval(
      head,
      dark(tint(skin, '#ad6458', 0.23), 0.2),
      [x, y, z],
      [wide ? 0.015 : 0.011, 0.007, 0.005],
      [-0.36, s * 0.39, s * -0.12],
      'soft',
      true,
    );
  }
}

export function drawNose(head: Object3D, id: string, skin: Paint): void {
  if (id === 'button') {
    oval(
      head,
      tint(skin, '#da8e6a', 0.19),
      [0, 0.421, faceZ(0, 0.421) - 0.005],
      [0.086, 0.07, 0.09],
      [0.1, 0, 0],
    );
    return;
  }
  drawShellNose(head, id, skin);
  if (['broad', 'upturn', 'round', 'softsquare'].includes(id)) nostrils(head, id, skin);
}
