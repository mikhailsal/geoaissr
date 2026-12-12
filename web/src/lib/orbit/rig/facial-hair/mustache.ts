import type { Object3D } from 'three';
import { pale, type Paint } from '../kit';
import { clipperShapes, whiskerShapes } from './mustache-data';
import { foldedTrim, whiskerPair, type WhiskerSample } from './relief';

const brown = '#483029';

/** The second, lighter strand that sits on the imperial's waxed tip. */
const imperialHighlight: readonly WhiskerSample[] = [
  [0.16, 0.344, 0.013, 0.015, 0.035],
  [0.245, 0.351, 0.028, 0.031, 0.048],
  [0.324, 0.386, 0.033, 0.034, 0.057],
  [0.372, 0.438, 0.016, 0.021, 0.078],
  [0.368, 0.475, 0.002, 0.004, 0.097],
];
/** The lighter strand over the walrus's lower edge. */
const walrusHighlight: readonly WhiskerSample[] = [
  [0.12, 0.365, 0.008, 0.014, 0.049],
  [0.177, 0.34, 0.012, 0.016, 0.057],
  [0.219, 0.299, 0.012, 0.016, 0.057],
  [0.253, 0.247, 0.004, 0.007, 0.049],
];

export function drawMustache(head: Object3D, id: string, color: Paint = brown): void {
  const shape = clipperShapes[id];
  if (shape) {
    foldedTrim(head, shape, color);
    return;
  }
  const samples = whiskerShapes[id];
  if (!samples) return;
  whiskerPair(head, samples, color);
  if (id === 'imperial') whiskerPair(head, imperialHighlight, pale(color, 0.025));
  else if (id === 'walrus') whiskerPair(head, walrusHighlight, pale(color, 0.035));
}
