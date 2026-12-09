import type { Vector3 } from 'three';
import type { Vec3 } from '../kit';

/** A point the caller may still nudge, as the scalp helpers hand it out. */
export type Point = [number, number, number];

export const clip = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

export function smooth(low: number, high: number, value: number): number {
  const u = clip((value - low) / (high - low), 0, 1);
  return u * u * (3 - 2 * u);
}

export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export const toVec3 = (v: Vector3): Vec3 => [v.x, v.y, v.z];
