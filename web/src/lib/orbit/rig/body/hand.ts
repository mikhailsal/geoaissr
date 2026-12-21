import type { Group, Object3D } from 'three';
import { CREAM, dark, group, oval, type Paint } from '../kit';
import { profile } from '../shapes';

/** The fingers and the thumb of a hand; the animator curls them. */
export interface HandJoints {
  fingers: Group;
  thumb: Group;
}

// Index to pinky. Fan out beyond the knuckles to leave light between the tips
// even when the animator shortens the whole finger joint for a loose fist.
const LENGTHS = [0.142, 0.162, 0.145, 0.11];

function drawDigits(fingers: Group, s: number, skin: Paint): void {
  for (const [i, length] of LENGTHS.entries()) {
    // Fingers point down and curl toward +Z. The index sits beside the lateral thumb.
    const side = s * (1.5 - i);
    const root = side * 0.05;
    const tip = side * 0.073;
    const r = i === 3 ? 0.022 : 0.026;
    profile(
      fingers,
      [
        [-length, 0, 0, 0.025, tip],
        [-length + 0.008, r * 0.7, 0.019, 0.024, tip],
        [-length + 0.022, r * 0.88, 0.028, 0.021, tip],
        [-length * 0.51, r, 0.033, 0.009, side * 0.064],
        [-0.024, r, 0.039, 0.004, root],
        [0.012, r * 1.12, 0.042, 0, root],
        [0.039, 0, 0, 0, root],
      ],
      skin,
      { segments: 10 },
    );
  }
}

export function drawHand(wrist: Object3D, s: number, skin: Paint): HandJoints {
  profile(
    wrist,
    [
      [-0.151, 0, 0, 0.015],
      [-0.133, 0.092, 0.045, 0.015],
      [-0.106, 0.109, 0.063, 0.015],
      [-0.058, 0.103, 0.074, 0.013],
      [-0.012, 0.079, 0.067, 0.007],
      [0.036, 0.064, 0.052],
      [0.045, 0, 0],
    ],
    skin,
    { segments: 16, power: 0.8 },
  );
  const fingers = group(wrist, 0, -0.112, 0.011, true);
  drawDigits(fingers, s, skin);
  const thumb = group(wrist, s * 0.061, -0.026, 0.043, true);
  profile(
    thumb,
    [
      [-0.14, 0, 0, 0.058, s * 0.088],
      [-0.129, 0.026, 0.027, 0.057, s * 0.087],
      [-0.105, 0.034, 0.034, 0.052, s * 0.085],
      [-0.077, 0.035, 0.036, 0.041, s * 0.071],
      [-0.044, 0.048, 0.046, 0.023, s * 0.032],
      [-0.012, 0.039, 0.037, 0.008],
      [0.011, 0, 0],
    ],
    skin,
    { segments: 12 },
  );
  return { fingers, thumb };
}

// A boxing glove over each hand. It stays hidden until the stage animator shows it.
export function drawBoxingGlove(parent: Object3D, s: number, col: Paint = '#d9433c'): void {
  oval(parent, col, [0, -0.118, 0.024], [0.152, 0.168, 0.138], [0.1, 0, 0], 'gloss');
  oval(parent, col, [0, -0.196, 0.046], [0.134, 0.104, 0.122], null, 'gloss');
  oval(
    parent,
    dark(col, 0.1),
    [s * 0.128, -0.098, 0.064],
    [0.06, 0.092, 0.064],
    [-0.15, 0, s * 0.3],
    'gloss',
    true,
  );
  profile(
    parent,
    [
      [-0.02, 0.108, 0.104],
      [0.012, 0.122, 0.118],
      [0.064, 0.122, 0.118],
      [0.086, 0.108, 0.104],
    ],
    CREAM,
    { segments: 22 },
  );
  profile(
    parent,
    [
      [0.018, 0.125, 0.121],
      [0.03, 0.127, 0.123],
      [0.042, 0.125, 0.121],
    ],
    dark(col, 0.15),
    { segments: 22 },
  );
  parent.visible = false;
}
