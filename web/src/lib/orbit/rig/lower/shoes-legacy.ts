import { CREAM, PI, group, oval, pale, patch } from '../kit';
import { cord, profile, strand } from '../shapes';
import { SNEAKER, fine } from './constants';
import type { ShoeInput } from './shoe-parts';

/** The orbit sneakers, and what an id the wardrobe does not know falls back to. */
export function legacyShoe({ ankle, side: s, color: col, accent }: ShoeInput): void {
  profile(
    ankle,
    [
      [-0.198, 0.145, 0.205, 0.049],
      [-0.191, 0.166, 0.232, 0.07],
      [-0.173, 0.177, 0.246, 0.078],
      [-0.117, 0.18, 0.251, 0.082],
      [-0.097, 0.175, 0.243, 0.08],
    ],
    '#ecdfc6',
    { power: 0.75, segments: 32 },
  );
  profile(
    ankle,
    [
      [-0.199, 0.001, 0.001, 0.056],
      [-0.199, 0.144, 0.211, 0.063],
      [-0.194, 0.166, 0.236, 0.071],
      [-0.178, 0.173, 0.242, 0.075],
    ],
    '#554f50',
    { power: 0.76, segments: 30 },
  );
  profile(
    ankle,
    [
      [-0.115, 0.175, 0.245, 0.08],
      [-0.09, 0.177, 0.243, 0.079],
      [-0.051, 0.17, 0.227, 0.072],
      [-0.006, 0.16, 0.202, 0.06],
      [0.05, 0.145, 0.159, 0.01],
      [0.087, 0.127, 0.128, -0.016],
      [0.093, 0.099, 0.1, -0.019],
    ],
    col,
    { power: 0.82, segments: 32 },
  );
  oval(ankle, '#d4c5b2', [0, -0.075, 0.226], [0.158, 0.053, 0.096], [0.09, 0, 0]);
  patch(
    ankle,
    col.toLowerCase() === SNEAKER ? '#6b6265' : pale(col, 0.14),
    [0, -0.018, 0.195],
    [0.174, 0.135, 0.022],
    0.045,
    [-0.65, 0, 0],
  );
  for (let k = 0; k < 3; k++) {
    const y = -0.053 + k * 0.025,
      z = 0.23 - k * 0.017;
    cord(
      ankle,
      [
        [-0.066, y, z],
        [0, y + 0.008, z + 0.011],
        [0.066, y, z],
      ],
      [0.006, 0.009, 0.006],
      CREAM,
      fine,
    );
  }
  const side = group(ankle, s * 0.158, -0.048, 0.061);
  side.rotation.y = (s * PI) / 2;
  strand(
    side,
    [
      [-s * 0.082, -0.025, 0.005],
      [-s * 0.032, -0.007, 0.009],
      [s * 0.03, 0.024, 0.011],
      [s * 0.078, 0.035, 0.01],
    ],
    [0.007, 0.019, 0.018, 0.006],
    [0.002, 0.007, 0.006, 0.002],
    pale(accent, 0.15),
    { steps: 10 },
  );
  patch(ankle, pale(accent, 0.11), [0, 0.069, -0.123], [0.054, 0.071, 0.014], 0.008, [0.1, 0, 0]);
}
