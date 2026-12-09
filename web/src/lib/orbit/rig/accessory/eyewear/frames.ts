import type { Group, Object3D } from 'three';
import { TAU, at, dark, mesh, tint, type Paint, type Vec3 } from '../../kit';
import { faceZ } from '../../face-surface';
import { cord, geometryGrid } from '../../shapes';
import { placed } from '../helpers';
import { plate, type Point2 } from '../plates';

/** The temple arm of a pair of glasses on one side, with its darker tip. */
export function eyewire(head: Object3D, s: number, c: Paint, thickness = 0.014): void {
  const pts: Vec3[] = [
    [s * 0.45, 0.619, 0.54],
    [s * 0.544, 0.622, 0.451],
    [s * 0.644, 0.62, 0.294],
    [s * 0.697, 0.603, 0.085],
    [s * 0.684, 0.55, -0.039],
  ];
  cord(head, pts, thickness, c, { sides: 7, steps: 16, surface: 'metal' });
  cord(head, pts.slice(-3), [thickness, thickness * 1.32, thickness * 0.76], dark(c, 0.38), {
    sides: 7,
    steps: 9,
  });
}

export function noseBridge(head: Object3D, c: Paint, high = false): void {
  const h = high ? 0.04 : 0;
  cord(
    head,
    [
      [-0.111, 0.589 + h, 0.593],
      [-0.067, 0.619 + h, 0.625],
      [0, 0.637 + h, 0.631],
      [0.067, 0.619 + h, 0.625],
      [0.111, 0.589 + h, 0.593],
    ],
    0.013,
    c,
    { steps: 13, sides: 7, surface: 'metal' },
  );
}

/** A node on the face in front of one eye; lenses and patches are built in it. */
export function lensAnchor(head: Object3D, s: number): Group {
  return placed(head, s * 0.258, 0.579, faceZ(0.258, 0.579) + 0.09, 0, s * 0.29, s * 0.015);
}

export interface LensFrameOptions {
  openX?: number;
  openY?: number;
  tinted?: Paint | null;
  wire?: boolean;
}

export function lensFrame(
  anchor: Object3D,
  outline: readonly Point2[],
  c: Paint,
  { openX = 0.85, openY = 0.81, tinted = null, wire = false }: LensFrameOptions = {},
): void {
  const hole = outline.map(([x, y]): Point2 => [x * openX, y * openY]);
  plate(anchor, outline, wire ? 0.014 : 0.025, c, {
    bevel: wire ? 0.002 : 0.0035,
    surface: wire ? 'metal' : 'gloss',
    hole,
  });
  if (tinted) {
    const glass = plate(
      anchor,
      outline.map(([x, y]): Point2 => [x * 0.961, y * 0.957]),
      0.01,
      tinted,
      { bevel: 0.002, surface: 'gloss' },
    );
    glass.position.z = -0.008;
    cord(
      anchor,
      [
        [-0.111, 0.034, 0.003],
        [-0.087, 0.063, 0.008],
        [-0.044, 0.076, 0.011],
      ],
      [0.002, 0.007, 0.001],
      tint(tinted, '#def5ef', 0.57),
      { steps: 9, sides: 5, surface: 'gloss' },
    );
  }
}

const STRAP_EDGE: readonly number[] = [0.004, 0.012, 0.014, 0.012, 0.004];
const STRAP_LEVEL: readonly number[] = [-0.5, -0.4, 0, 0.4, 0.5];

/** A band that circles the head at `height`. */
export function strapAround(
  parent: Object3D,
  color: Paint,
  height: number,
  width: number,
  tilt = 0,
): void {
  mesh(
    parent,
    geometryGrid(48, 4, (u, _v, j) => {
      const a = u * TAU;
      const edge = at(STRAP_EDGE, j),
        dy = at(STRAP_LEVEL, j) * width;
      return [
        (0.686 + edge) * Math.sin(a),
        height + dy + tilt * Math.sin(a),
        (0.584 + edge) * Math.cos(a) - 0.005,
      ];
    }),
    color,
  );
}
