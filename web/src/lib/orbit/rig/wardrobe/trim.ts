import { at, dark, oval, pale, patch, type Paint } from '../kit';
import { profile, type Section } from '../shapes';
import { seam, stripe, surfacePoint, type Garment, type Point2 } from './garment';
import { inset, mirrored } from './inset';
import { brass, silver } from './palette';

export function button(
  s: Garment,
  x: number,
  y: number,
  col: Paint,
  radius = 0.014,
  side = 1,
  lift = 0.018,
): void {
  const pt = surfacePoint(s, x, y, side, lift);
  oval(s.root, col, pt, [radius, radius, radius * 0.46], [0, side * x * 0.95, 0], 'metal', true);
}

export function buttons(
  s: Garment,
  x: number,
  levels: readonly number[],
  col: Paint,
  r = 0.015,
): void {
  for (const y of levels) button(s, x, y, col, r);
}

/** A patch pocket; `flap` adds a buttoned flap and `baseLift` raises it over other panels. */
export function pocket(
  s: Garment,
  x: number,
  y: number,
  w: number,
  h: number,
  col: Paint,
  flap = false,
  baseLift = 0,
): void {
  const left = x - w / 2,
    right = x + w / 2,
    top = y + h / 2,
    bottom = y - h / 2;
  const points: Point2[] = [
    [left, top],
    [right, top],
    [right, bottom + 0.026],
    [x, bottom],
    [left, bottom + 0.026],
  ];
  inset(s, points, col, { lift: baseLift + 0.016 });
  seam(
    s,
    [at(points, 0), at(points, 4), at(points, 3), at(points, 2), at(points, 1)],
    pale(col, 0.22),
    0.004,
    1,
    baseLift + 0.022,
  );
  if (flap) {
    inset(
      s,
      [
        [left - 0.005, top + 0.014],
        [right + 0.005, top + 0.014],
        [right, top - 0.035],
        [x, top - 0.063],
        [left, top - 0.035],
      ],
      pale(col, 0.075),
      { lift: baseLift + 0.029 },
    );
    button(s, x, top - 0.029, brass, 0.009, 1, baseLift + 0.037);
  }
}

export function pointedCollar(s: Garment, col: Paint): void {
  mirrored(
    s,
    [
      [0.022, 0.786],
      [0.162, 0.849],
      [0.253, 0.799],
      [0.205, 0.652],
      [0.115, 0.73],
    ],
    col,
    { lift: 0.022 },
  );
}

/** A collar band up to height `tall`; `open` is the half gap at the front, in radians. */
export function collarRing(s: Garment, col: Paint, tall = 0.91, open = 0): void {
  const rows: Section[] = [
    [0.793, 0.26, 0.165],
    [0.817, 0.219, 0.159],
    [0.837, 0.195, 0.15],
    [tall - 0.014, 0.192, 0.149],
    [tall, 0.182, 0.139],
    [tall - 0.002, 0.151, 0.117],
  ];
  profile(s.root, rows, col, { segments: 30, gap: open ? rows.map(() => open) : null });
}

export function zipper(s: Garment, pts: readonly Point2[]): void {
  seam(s, pts, dark(s.color, 0.74), 0.012, 1, 0.012);
  seam(s, pts, silver, 0.004, 1, 0.022);
  const [x, y] = at(pts, pts.length - 1),
    p = surfacePoint(s, x, y - 0.031, 1, 0.027);
  patch(s.root, silver, p, [0.02, 0.052, 0.011], 0.005, [0, 0, -0.2], 'metal');
}

export function bow(s: Garment, col: Paint, y = 0.721): void {
  for (const side of [-1, 1]) {
    const shape: Point2[] = [
      [0.007, y + 0.003],
      [0.123, y + 0.084],
      [0.169, y + 0.067],
      [0.158, y - 0.002],
      [0.125, y - 0.054],
    ];
    inset(
      s,
      shape.map(([x, h]): Point2 => [side * x, h]),
      col,
      { lift: 0.04 },
    );
    seam(
      s,
      [
        [side * 0.02, y + 0.004],
        [side * 0.083, y + 0.025],
        [side * 0.128, y + 0.029],
      ],
      pale(col, 0.23),
      0.006,
      1,
      0.051,
    );
  }
  oval(
    s.root,
    dark(col, 0.22),
    surfacePoint(s, 0, y, 1, 0.044),
    [0.034, 0.031, 0.021],
    null,
    'soft',
    true,
  );
}

export function waistBelt(
  s: Garment,
  low: number,
  high: number,
  col: Paint,
  metal: Paint = brass,
): void {
  stripe(s, low, high, col, 0.015);
  const y = (low + high) / 2,
    p = surfacePoint(s, 0, y, 1, 0.024);
  patch(s.root, metal, p, [0.111, high - low + 0.015, 0.016], 0.012, null, 'metal');
  patch(s.root, col, [p[0], p[1], p[2] + 0.013], [0.073, (high - low) * 0.64, 0.008], 0.006);
}
