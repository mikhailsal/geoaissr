import type { Object3D } from 'three';
import { dark, oval, tint, type Paint } from '../kit';
import { faceZ } from '../face-surface';
import { roundedSpots, type Spot } from './decal';

type Speck = readonly [x: number, y: number, r: number];

const dust: readonly Speck[] = [
  [0.145, 0.432, 0.006],
  [0.182, 0.454, 0.008],
  [0.209, 0.427, 0.006],
  [0.24, 0.447, 0.009],
  [0.269, 0.411, 0.007],
  [0.305, 0.436, 0.009],
  [0.326, 0.402, 0.011],
  [0.35, 0.459, 0.007],
  [0.37, 0.42, 0.012],
  [0.389, 0.384, 0.007],
  [0.41, 0.452, 0.006],
  [0.428, 0.405, 0.011],
  [0.451, 0.44, 0.008],
  [0.479, 0.409, 0.007],
  [0.507, 0.426, 0.005],
];
const cheekClusters: readonly Speck[] = [
  [0.299, 0.407, 0.01],
  [0.329, 0.435, 0.013],
  [0.356, 0.391, 0.008],
  [0.386, 0.432, 0.014],
  [0.41, 0.406, 0.01],
  [0.438, 0.45, 0.008],
  [0.464, 0.399, 0.009],
];
const denseExtra: readonly Speck[] = [
  [0.219, 0.394, 0.006],
  [0.265, 0.464, 0.007],
  [0.295, 0.387, 0.008],
  [0.322, 0.365, 0.009],
  [0.346, 0.398, 0.006],
  [0.365, 0.349, 0.008],
  [0.399, 0.364, 0.01],
  [0.432, 0.372, 0.007],
  [0.458, 0.354, 0.008],
  [0.491, 0.376, 0.006],
  [0.519, 0.394, 0.005],
];
const lightSpecks: readonly Speck[] = [
  [0.338, 0.403, 0.008],
  [0.374, 0.425, 0.01],
  [0.41, 0.395, 0.009],
  [0.451, 0.416, 0.006],
  [0.475, 0.389, 0.006],
];

/** The light freckles: one small oval each, a little uneven on the right cheek. */
function lightFreckles(head: Object3D, skin: Paint): void {
  for (const s of [-1, 1])
    lightSpecks.forEach(([dx, dy, r], i) => {
      const x = s * dx,
        y = dy + (s > 0 && i % 2 === 1 ? 0.011 : 0);
      oval(
        head,
        dark(skin, 0.49),
        [x, y, faceZ(x, y) + 0.006],
        [r, r * 0.76, 0.004],
        [0, s * 0.45, 0],
        'soft',
        true,
      );
    });
}

/** Mirrors the specks onto one cheek, varying their shape from speck to speck. */
function spread(spots: Spot[], source: readonly Speck[], s: number): void {
  source.forEach(([dx, dy, r], i) => {
    const y = dy + (s > 0 ? 0.009 * Math.sin(i * 2 + 1) : 0);
    spots.push([dx * s, y, r, 0.76 + 0.18 * ((i % 3) / 2), s * (i % 3) * 0.19]);
  });
}

export function drawFreckles(head: Object3D, id: string, skin: Paint): void {
  if (id === 'none') return;
  if (id === 'light') {
    lightFreckles(head, skin);
    return;
  }
  const spots: Spot[] = [];
  for (const s of [-1, 1]) {
    if (id === 'bridge' || id === 'dense') spread(spots, dust, s);
    if (id === 'cluster' || id === 'pearl') spread(spots, cheekClusters, s);
    if (id === 'dense') spread(spots, denseExtra, s);
  }
  roundedSpots(
    head,
    spots,
    id === 'pearl' ? tint(skin, '#fff0cb', 0.74) : dark(skin, id === 'dense' ? 0.57 : 0.52),
  );
}
