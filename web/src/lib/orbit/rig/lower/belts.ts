import type { Object3D } from 'three';
import { dark, oval, patch, type Paint } from '../kit';
import { cord, profile } from '../shapes';
import { GOLD, fine } from './constants';

export function waistband(pelvis: Object3D, color: Paint): void {
  profile(
    pelvis,
    [
      [0.036, 0.299, 0.174],
      [0.048, 0.316, 0.187],
      [0.091, 0.319, 0.19],
      [0.105, 0.307, 0.182],
    ],
    color,
    { segments: 32, power: 0.85 },
  );
}

export function belt(pelvis: Object3D, color: Paint, buckle: Paint = GOLD): void {
  waistband(pelvis, color);
  patch(pelvis, buckle, [0, 0.068, 0.197], [0.091, 0.049, 0.011], 0.009, null, 'metal');
  patch(pelvis, color, [0.003, 0.068, 0.206], [0.059, 0.024, 0.004], 0.005);
  for (const side of [-1, 1]) {
    patch(pelvis, dark(color, 0.1), [side * 0.219, 0.071, 0.148], [0.028, 0.071, 0.019], 0.006, [
      0,
      side * 0.5,
      0,
    ]);
  }
}

export function drawstring(pelvis: Object3D, color: Paint): void {
  for (const side of [-1, 1]) {
    oval(
      pelvis,
      '#686065',
      [side * 0.039, 0.047, 0.19],
      [0.013, 0.012, 0.006],
      null,
      'metal',
      true,
    );
    cord(
      pelvis,
      [
        [side * 0.039, 0.05, 0.191],
        [side * 0.03, 0.016, 0.204],
        [side * 0.045, -0.032, 0.19],
        [side * 0.061, -0.06, 0.172],
      ],
      [0.006, 0.009, 0.008, 0.005],
      color,
      fine,
    );
  }
}
