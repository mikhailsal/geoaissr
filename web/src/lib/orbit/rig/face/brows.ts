import type { Object3D } from 'three';
import { PI, dark, tint, type Paint } from '../kit';
import { faceStroke } from '../face-surface';
import type { Point2 } from './decal';

/** Points of the brow on the right side of the face and the width at each. */
interface BrowShape {
  pts: readonly Point2[];
  w: readonly number[];
}

const roundedBrow: BrowShape = {
  pts: [
    [0.12, 0.744],
    [0.178, 0.778],
    [0.257, 0.79],
    [0.327, 0.785],
    [0.389, 0.762],
    [0.408, 0.747],
  ],
  w: [0.004, 0.021, 0.029, 0.024, 0.014, 0.001],
};

const browShapes: Readonly<Record<string, BrowShape>> = {
  straight: {
    pts: [
      [0.127, 0.745],
      [0.166, 0.758],
      [0.251, 0.764],
      [0.336, 0.763],
      [0.412, 0.756],
    ],
    w: [0.005, 0.025, 0.024, 0.018, 0.002],
  },
  bold: {
    pts: [
      [0.123, 0.747],
      [0.151, 0.766],
      [0.23, 0.784],
      [0.293, 0.786],
      [0.359, 0.78],
      [0.42, 0.756],
    ],
    w: [0.01, 0.033, 0.04, 0.035, 0.023, 0.003],
  },
  arched: {
    pts: [
      [0.129, 0.735],
      [0.176, 0.756],
      [0.25, 0.798],
      [0.311, 0.812],
      [0.37, 0.792],
      [0.411, 0.762],
    ],
    w: [0.003, 0.016, 0.025, 0.021, 0.012, 0.0015],
  },
  rounded: roundedBrow,
  slim: {
    pts: [
      [0.127, 0.757],
      [0.182, 0.773],
      [0.267, 0.79],
      [0.335, 0.786],
      [0.411, 0.757],
    ],
    w: [0.002, 0.008, 0.01, 0.007, 0.001],
  },
  angular: {
    pts: [
      [0.13, 0.727],
      [0.169, 0.741],
      [0.242, 0.773],
      [0.321, 0.805],
      [0.342, 0.797],
      [0.419, 0.754],
    ],
    w: [0.005, 0.027, 0.026, 0.017, 0.015, 0.001],
  },
  feathered: {
    pts: [
      [0.122, 0.746],
      [0.159, 0.759],
      [0.226, 0.78],
      [0.306, 0.79],
      [0.375, 0.777],
      [0.418, 0.757],
    ],
    w: [0.003, 0.022, 0.027, 0.024, 0.014, 0.002],
  },
};

function browCurve(
  parent: Object3D,
  side: number,
  pts: readonly Point2[],
  widths: readonly number[],
  color: Paint,
  thickness = 0.015,
): void {
  faceStroke(
    parent,
    pts.map(([x, y]): Point2 => [side * x, y]),
    widths,
    widths.map((w) => Math.max(0.001, w * 0.55)),
    color,
    thickness,
  );
}

/** The default brow: the left one sits a little higher than the right. */
function drawClassicBrow(brow: Object3D, side: number, color: Paint): void {
  const lift = side < 0 ? 0.011 : 0;
  faceStroke(
    brow,
    [
      [side * 0.128, 0.748 + lift],
      [side * 0.165, 0.759 + lift],
      [side * 0.24, 0.774 + lift],
      [side * 0.309, 0.774 + lift],
      [side * 0.362, 0.765 + lift],
      [side * 0.405, 0.752 + lift],
    ],
    [0.004, 0.019, 0.023, 0.019, 0.013, 0.002],
    [0.003, 0.011, 0.014, 0.011, 0.007, 0.002],
    color,
    0.018,
  );
}

/** A brow cut in two halves. */
function drawNotchedBrow(brow: Object3D, side: number, color: Paint): void {
  browCurve(
    brow,
    side,
    [
      [0.122, 0.741],
      [0.16, 0.755],
      [0.242, 0.78],
      [0.286, 0.786],
    ],
    [0.005, 0.027, 0.03, 0.02],
    color,
  );
  browCurve(
    brow,
    side,
    [
      [0.313, 0.787],
      [0.34, 0.787],
      [0.385, 0.772],
      [0.42, 0.755],
    ],
    [0.017, 0.023, 0.015, 0.002],
    color,
  );
}

/** Fine hairs on top of the feathered brow. */
function featherStrokes(brow: Object3D, side: number, color: string): void {
  for (let i = 0; i < 6; i++) {
    const x = 0.145 + 0.033 * i,
      y = 0.767 + 0.025 * Math.sin(((i + 0.5) * PI) / 7);
    browCurve(
      brow,
      side,
      [
        [x, y - 0.014],
        [x + 0.005, y + 0.001],
        [x + 0.016, y + 0.019],
      ],
      [0.003, 0.005, 0.001],
      tint(color, '#c8aa89', 0.045),
      0.022,
    );
  }
}

export function drawBrow(brow: Object3D, side: number, id: string, hairColor: string): void {
  if (id === 'none') return;
  const color = dark(hairColor, 0.1);
  if (id === 'classic') {
    drawClassicBrow(brow, side, color);
    return;
  }
  if (id === 'notched') {
    drawNotchedBrow(brow, side, color);
    return;
  }
  const form = browShapes[id] ?? roundedBrow;
  browCurve(brow, side, form.pts, form.w, color);
  if (id === 'feathered') featherStrokes(brow, side, color);
}
