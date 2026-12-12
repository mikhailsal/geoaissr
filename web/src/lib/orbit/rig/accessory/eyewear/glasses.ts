import type { Object3D } from 'three';
import { TAU, dark, oval, pale, tint, type Paint } from '../../kit';
import { cord } from '../../shapes';
import { placed } from '../helpers';
import { ellipsePoints, plate, smoothOutline, starPoints, type Point2 } from '../plates';
import { eyewire, lensAnchor, lensFrame, noseBridge, type LensFrameOptions } from './frames';

export type GlassesId =
  'round' | 'square' | 'cat-eye' | 'aviators' | 'star-glasses' | 'heart-glasses' | 'cinema';

interface LensStyle {
  shape: readonly Point2[];
  options: LensFrameOptions;
}

function heartPoints(w: number, h: number): Point2[] {
  const out: Point2[] = [];
  for (let i = 0; i < 46; i++) {
    const t = (TAU * i) / 46,
      sy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    out.push([w * Math.sin(t) ** 3, (h * (sy + 2)) / 17]);
  }
  return out;
}

const CAT_EYE_OUTLINE: readonly Point2[] = [
  [-0.178, 0.01],
  [-0.131, 0.085],
  [-0.014, 0.119],
  [0.102, 0.137],
  [0.225, 0.18],
  [0.215, 0.114],
  [0.159, -0.049],
  [0.05, -0.119],
  [-0.075, -0.109],
  [-0.157, -0.059],
];

const AVIATOR_OUTLINE: readonly Point2[] = [
  [-0.159, 0.083],
  [-0.125, 0.123],
  [-0.035, 0.146],
  [0.096, 0.14],
  [0.185, 0.08],
  [0.187, -0.014],
  [0.112, -0.123],
  [0.027, -0.166],
  [-0.063, -0.162],
  [-0.128, -0.1],
];

/** The outline of a lens and how its frame is cut; `side` mirrors the lopsided shapes. */
function lensStyle(id: GlassesId, side: number, c: Paint): LensStyle {
  switch (id) {
    case 'round':
      return {
        shape: ellipsePoints(0.174, 0.17),
        options: { openX: 0.896, openY: 0.885, wire: true },
      };
    case 'square':
      return {
        shape: ellipsePoints(0.206, 0.142, 0.48, 40),
        options: { openX: 0.842, openY: 0.786 },
      };
    case 'cat-eye':
      return {
        shape: smoothOutline(CAT_EYE_OUTLINE).map(([x, y]): Point2 => [x * side, y]),
        options: { openX: 0.805, openY: 0.75 },
      };
    case 'aviators':
      return {
        shape: smoothOutline(AVIATOR_OUTLINE).map(([x, y]): Point2 => [x * side, y]),
        options: { openX: 0.91, openY: 0.903, tinted: tint('#464655', c, 0.11), wire: true },
      };
    case 'star-glasses':
      return {
        shape: starPoints(0.205, 0.55, 5),
        options: { openX: 0.79, openY: 0.79, tinted: tint('#534357', c, 0.12) },
      };
    case 'heart-glasses':
      return {
        shape: heartPoints(0.197, 0.151),
        options: { openX: 0.79, openY: 0.78, tinted: tint('#694253', c, 0.14) },
      };
    case 'cinema':
      return {
        shape: ellipsePoints(0.196, 0.129, 0.49, 36),
        options: { openX: 0.807, openY: 0.758, tinted: side < 0 ? '#bb5056' : '#3f9caf' },
      };
  }
}

/** The small hinge dot at the outer corner of a lens. */
function hingeDot(lens: Object3D, c: Paint, side: number): void {
  oval(lens, pale(c, 0.63), [side * 0.174, 0.05, 0.014], [0.012, 0.01, 0.007], null, 'metal', true);
}

function catEyeCorner(lens: Object3D, c: Paint, side: number): void {
  const corner = placed(lens, side * 0.163, 0.106, 0.015);
  plate(corner, starPoints(0.027, 0.31, 4), 0.004, pale(c, 0.65), {
    bevel: 0.001,
    surface: 'metal',
  });
}

export function traditionalGlasses(head: Object3D, id: GlassesId, c: Paint): void {
  const metal = id === 'round' || id === 'aviators';
  for (const side of [-1, 1]) {
    const lens = lensAnchor(head, side);
    const { shape, options } = lensStyle(id, side, c);
    lensFrame(lens, shape, c, options);
    eyewire(head, side, metal ? dark(c, 0.13) : c, metal ? 0.014 : 0.019);
    if (!metal && id !== 'star-glasses' && id !== 'heart-glasses') hingeDot(lens, c, side);
    if (id === 'cat-eye') catEyeCorner(lens, c, side);
  }
  noseBridge(head, c);
  if (id === 'aviators')
    cord(
      head,
      [
        [-0.13, 0.68, 0.592],
        [-0.056, 0.694, 0.601],
        [0.056, 0.694, 0.601],
        [0.13, 0.68, 0.592],
      ],
      0.009,
      c,
      { steps: 11, sides: 7, surface: 'metal' },
    );
}
