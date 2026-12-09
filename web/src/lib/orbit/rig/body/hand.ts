import type { Group, Object3D } from 'three';
import { CREAM, at, dark, group, oval, type Paint } from '../kit';
import { profile } from '../shapes';

/** The fingers and the thumb of a hand; the animator curls them. */
export interface HandJoints {
  fingers: Group;
  thumb: Group;
}

const FINGER_LENGTHS = [0.082, 0.106, 0.11, 0.086];

export function drawHand(wrist: Object3D, s: number, skin: Paint): HandJoints {
  oval(wrist, skin, [0, -0.078, 0.014], [0.102, 0.125, 0.08], [0.03, 0, -s * 0.045]);
  const fingers = group(wrist, 0, -0.112, 0.011, true);
  for (let i = 0; i < 4; i++) {
    const x = s * (-0.069 + i * 0.047),
      l = at(FINGER_LENGTHS, i);
    oval(
      fingers,
      skin,
      [x, -l * 0.54, 0.004 + Math.sin(i * 0.8) * 0.009],
      [0.031, l, 0.047],
      [0.11, 0, s * (i - 1.5) * 0.046],
      'soft',
      true,
    );
  }
  const thumb = group(wrist, -s * 0.061, -0.026, 0.043, true);
  oval(
    thumb,
    skin,
    [-s * 0.029, -0.065, 0.032],
    [0.047, 0.087, 0.047],
    [-0.22, 0, -s * 0.22],
    'soft',
    true,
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
    [-s * 0.128, -0.098, 0.064],
    [0.06, 0.092, 0.064],
    [-0.15, 0, -s * 0.3],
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
