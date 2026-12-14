import type { Group } from 'three';

export interface OrbitArm {
  /** -1 for the arm at negative x, 1 for the arm at positive x. */
  s: number;
  upper: Group;
  lower: Group;
  wrist: Group;
  fingers: Group;
  thumb: Group;
  /** A boxing glove over the hand. Hidden until the stage animator shows it. */
  glove: Group;
}

export interface OrbitLeg {
  s: number;
  upper: Group;
  knee: Group;
  ankle: Group;
}

export interface OrbitEye {
  s: number;
  eye: Group;
  x: number;
  y: number;
  z: number;
}

/** The joints of an assembled character. The stage animator drives them directly. */
export interface OrbitBindings {
  movement: Group;
  chest: Group;
  /** Outer cloth in chest space, separate from the shirt. */
  poncho: Group | null;
  head: Group;
  eyes: OrbitEye[];
  brows: Group[];
  smile: Group;
  mouth: Group;
  /** Sunglasses for the "cool" gesture of a figure that wears no eyewear. */
  performanceShades: Group | null;
  arms: OrbitArm[];
  pelvis: Group;
  /**
   * The hanging part of a skirt, or null for other clothes. Its `userData.skirt.ribs` are
   * points on the waist and on the hem at even angles around the figure, starting in front.
   */
  skirt: Group | null;
  legs: OrbitLeg[];
}

export interface OrbitRig {
  root: Group;
  bindings: OrbitBindings;
  dispose(): void;
}

/** Adds details to a head before its parts are merged; `faceZ` is the face surface. */
export type HeadDecorator = (head: Group, faceZ: (x: number, y: number) => number) => void;
