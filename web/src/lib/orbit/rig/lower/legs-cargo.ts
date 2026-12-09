import type { Object3D } from 'three';
import { dark, group, pale, patch } from '../kit';
import { cord, profile } from '../shapes';
import { CARGO } from './constants';

/** The default trousers, and what an id the wardrobe does not know falls back to. */
export function cargoLeg(upper: Object3D, knee: Object3D, s: number, col: string): void {
  const original = col.toLowerCase() === CARGO;
  const seam = original ? '#555667' : pale(col, 0.16);
  profile(
    upper,
    [
      [-0.379, 0.131, 0.134],
      [-0.341, 0.145, 0.144],
      [-0.265, 0.158, 0.154],
      [-0.158, 0.17, 0.165],
      [-0.042, 0.172, 0.167],
      [0.091, 0.151, 0.15],
      [0.124, 0.05, 0.066],
    ],
    col,
    { power: 0.83, segments: 24 },
  );
  profile(
    knee,
    [
      [-0.301, 0.109, 0.114],
      [-0.274, 0.126, 0.131],
      [-0.203, 0.132, 0.141],
      [-0.11, 0.144, 0.147],
      [-0.015, 0.146, 0.146],
      [0.047, 0.135, 0.141],
      [0.079, 0.106, 0.111],
    ],
    col,
    { power: 0.85, segments: 24 },
  );
  const p = group(upper, s * 0.146, -0.18, 0.017);
  p.rotation.y = s * 1.29;
  p.rotation.z = s * 0.036;
  patch(p, original ? '#444753' : pale(col, 0.035), [0, 0, 0], [0.166, 0.144, 0.024], 0.02);
  patch(p, seam, [0, 0.036, 0.017], [0.168, 0.06, 0.018], 0.011);
  cord(
    knee,
    [
      [s * 0.074, -0.107, 0.133],
      [s * 0.025, -0.126, 0.147],
      [-s * 0.064, -0.14, 0.13],
    ],
    [0.002, 0.006, 0.001],
    seam,
    { sides: 5, steps: 8 },
  );
  profile(
    knee,
    [
      [-0.289, 0.11, 0.113],
      [-0.282, 0.129, 0.131],
      [-0.224, 0.133, 0.136],
      [-0.218, 0.122, 0.128],
    ],
    original ? '#353641' : dark(col, 0.35),
    { segments: 22 },
  );
}
