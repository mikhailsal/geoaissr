import type { Section } from '../shapes';

/** The sections of the torso the bomber and the tech jacket are built on. */
export const TORSO_ROWS: readonly Section[] = [
  [-0.022, 0.304, 0.192],
  [0.003, 0.34, 0.211],
  [0.083, 0.364, 0.225],
  [0.211, 0.384, 0.238],
  [0.437, 0.402, 0.243],
  [0.617, 0.404, 0.235],
  [0.72, 0.378, 0.219],
  [0.795, 0.323, 0.199],
  [0.855, 0.202, 0.157],
  [0.861, 0.166, 0.135],
];
/** Half of the front opening at each of `TORSO_ROWS`. */
export const TORSO_GAP: readonly number[] = [
  0.4, 0.42, 0.42, 0.39, 0.32, 0.33, 0.39, 0.53, 0.7, 0.73,
];
