import { Shape, type Object3D } from 'three';
import { TAU, dark, tint, type Paint } from '../kit';
import { faceStroke } from '../face-surface';
import { headDecal, roundedSpots, starPoints, type Point2, type Spot } from './decal';

function softRect(w: number, h: number, r: number): Point2[] {
  const shape = new Shape(),
    x = w / 2,
    y = h / 2;
  shape.moveTo(-x + r, -y);
  shape.lineTo(x - r, -y);
  shape.quadraticCurveTo(x, -y, x, -y + r);
  shape.lineTo(x, y - r);
  shape.quadraticCurveTo(x, y, x - r, y);
  shape.lineTo(-x + r, y);
  shape.quadraticCurveTo(-x, y, -x, y - r);
  shape.lineTo(-x, -y + r);
  shape.quadraticCurveTo(-x, -y, -x + r, -y);
  return shape
    .getPoints(4)
    .slice(0, -1)
    .map((v): Point2 => [v.x, v.y]);
}

function star(head: Object3D, x: number, y: number, r: number, color: Paint): void {
  headDecal(head, x, y, starPoints(r), color, 0.16);
}

function streak(
  head: Object3D,
  pts: readonly Point2[],
  widths: readonly number[],
  col: Paint,
  extra = 0.009,
): void {
  faceStroke(
    head,
    pts,
    widths,
    widths.map((w) => Math.min(0.0035, w)),
    col,
    extra,
  );
}

function organicPatch(
  head: Object3D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  color: Paint,
  phase: number,
): void {
  const pts: Point2[] = [];
  for (let i = 0; i < 40; i++) {
    const t = (i * TAU) / 40;
    const k =
      1 +
      0.135 * Math.sin(3 * t + phase) +
      0.11 * Math.sin(5 * t - phase) +
      0.045 * Math.cos(8 * t + phase);
    pts.push([Math.cos(t) * rx * k, Math.sin(t) * ry * k]);
  }
  headDecal(head, x, y, pts, color, -0.2, 0.007);
}

function beautySpot(head: Object3D, skin: Paint): void {
  roundedSpots(head, [[-0.235, 0.307, 0.02, 0.9]], dark(skin, 0.71));
}

function bandage(head: Object3D): void {
  const x = 0.395,
    y = 0.385,
    angle = -0.3,
    base = '#d99971';
  headDecal(head, x, y, softRect(0.2, 0.077, 0.022), dark(base, 0.34), angle, 0.009);
  headDecal(head, x, y + 0.002, softRect(0.193, 0.069, 0.019), base, angle, 0.013);
  headDecal(head, x, y, softRect(0.072, 0.057, 0.009), '#efcba5', angle, 0.017);
  const holes: Spot[] = [];
  for (const s of [-1, 1])
    for (const dy of [-0.011, 0.011])
      for (const dx of [0.055, 0.071]) {
        const xx = dx * s,
          c = Math.cos(angle),
          n = Math.sin(angle);
        holes.push([x + xx * c - dy * n, y + xx * n + dy * c, 0.003, 0.9]);
      }
  roundedSpots(head, holes, '#a97555', 0.018);
}

function starStickers(head: Object3D): void {
  star(head, -0.388, 0.394, 0.065, '#ffd063');
  star(head, -0.468, 0.442, 0.028, '#bf9eff');
}

function heart(head: Object3D): void {
  const contour: Point2[] = [];
  for (let i = 0; i < 50; i++) {
    const t = (-i * TAU) / 50;
    contour.push([
      0.0034 * 16 * Math.sin(t) ** 3,
      0.0037 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)),
    ]);
  }
  headDecal(head, 0.396, 0.396, contour, '#e27389', -0.15);
  streak(
    head,
    [
      [0.365, 0.407],
      [0.373, 0.419],
      [0.382, 0.421],
    ],
    [0.003, 0.004, 0.001],
    '#ffd3dc',
    0.011,
  );
}

function bolt(head: Object3D): void {
  headDecal(
    head,
    -0.409,
    0.404,
    [
      [-0.009, 0.086],
      [0.05, 0.086],
      [0.008, 0.017],
      [0.047, 0.017],
      [-0.057, -0.09],
      [-0.014, -0.011],
      [-0.052, -0.011],
    ],
    '#ffd46a',
    -0.09,
  );
}

function scar(head: Object3D, skin: Paint): void {
  streak(
    head,
    [
      [0.466, 0.479],
      [0.442, 0.447],
      [0.416, 0.414],
      [0.408, 0.403],
      [0.382, 0.365],
      [0.358, 0.344],
    ],
    [0.001, 0.006, 0.009, 0.006, 0.005, 0.001],
    tint(skin, '#985c62', 0.46),
    0.009,
  );
  streak(
    head,
    [
      [0.46, 0.473],
      [0.432, 0.437],
      [0.411, 0.411],
      [0.391, 0.381],
    ],
    [0.001, 0.0028, 0.002, 0.001],
    tint(skin, '#ffeacf', 0.32),
    0.012,
  );
}

function racingStripes(head: Object3D): void {
  for (const s of [-1, 1]) {
    streak(
      head,
      [
        [s * 0.31, 0.387],
        [s * 0.384, 0.401],
        [s * 0.467, 0.427],
        [s * 0.487, 0.437],
      ],
      [0.002, 0.013, 0.013, 0.002],
      '#647e98',
    );
    streak(
      head,
      [
        [s * 0.329, 0.358],
        [s * 0.398, 0.372],
        [s * 0.474, 0.398],
      ],
      [0.003, 0.009, 0.003],
      '#f9dd9d',
    );
  }
}

function constellation(head: Object3D): void {
  const points: readonly Point2[] = [
    [-0.487, 0.405],
    [-0.445, 0.438],
    [-0.4, 0.39],
    [-0.355, 0.419],
    [-0.305, 0.383],
  ];
  const ink = '#8d91d1';
  points.forEach((point, i) => {
    const previous = points[i - 1];
    if (previous) streak(head, [previous, point], [0.004, 0.004], ink);
  });
  roundedSpots(
    head,
    points.map(([x, y], i): Spot => [x, y, i === 2 ? 0.012 : 0.009, 1]),
    '#eee2ad',
    0.011,
  );
}

function whiskers(head: Object3D, skin: Paint): void {
  for (const s of [-1, 1])
    for (let k = 0; k < 3; k++) {
      const y = 0.393 - 0.028 * k;
      streak(
        head,
        [
          [s * 0.27, y],
          [s * 0.377, y + 0.008 - 0.008 * k],
          [s * 0.501, y + 0.025 - 0.018 * k],
        ],
        [0.002, 0.006, 0.0015],
        dark(skin, 0.57),
      );
    }
}

function crescentMoon(head: Object3D): void {
  const shape = new Shape();
  shape.moveTo(0.028, 0.064);
  shape.bezierCurveTo(-0.103, 0.081, -0.083, -0.081, 0.042, -0.054);
  shape.bezierCurveTo(-0.022, -0.042, -0.037, 0.022, 0.028, 0.064);
  headDecal(
    head,
    0.396,
    0.395,
    shape
      .getPoints(14)
      .slice(0, -1)
      .map((p): Point2 => [p.x, p.y]),
    '#f4ce92',
    0.19,
  );
  star(head, 0.453, 0.43, 0.02, '#f4e7d0');
}

function daisy(head: Object3D): void {
  const x = -0.389,
    y = 0.398,
    petals: Spot[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (i * TAU) / 6;
    petals.push([x + 0.034 * Math.cos(angle), y + 0.034 * Math.sin(angle), 0.031, 0.52, angle]);
  }
  roundedSpots(head, petals, '#fff0e3', 0.009);
  roundedSpots(head, [[x, y, 0.019, 1]], '#eeac49', 0.014);
}

function birthmark(head: Object3D, skin: Paint): void {
  organicPatch(head, -0.419, 0.386, 0.068, 0.043, tint(skin, '#a46b63', 0.39), 0.28);
}

function pigmentPatches(head: Object3D, skin: Paint): void {
  const pigment = tint(skin, '#f8ddc2', 0.5);
  organicPatch(head, -0.437, 0.404, 0.095, 0.058, pigment, 0.46);
  organicPatch(head, -0.348, 0.365, 0.03, 0.018, pigment, 1.31);
  organicPatch(head, 0.359, 0.791, 0.084, 0.043, pigment, 2.17);
}

type DrawMark = (head: Object3D, skin: Paint) => void;

const markDrawers = new Map<string, DrawMark>([
  ['spot', beautySpot],
  ['bandage', bandage],
  ['star', starStickers],
  ['heart', heart],
  ['bolt', bolt],
  ['scar', scar],
  ['stripes', racingStripes],
  ['constellation', constellation],
  ['whiskers', whiskers],
  ['moon', crescentMoon],
  ['daisy', daisy],
  ['birthmark', birthmark],
  ['patches', pigmentPatches],
]);

/** Draws the mark `id`; an id without a mark (such as `none`) draws nothing. */
export function drawMark(head: Object3D, id: string, skin: Paint): void {
  markDrawers.get(id)?.(head, skin);
}
