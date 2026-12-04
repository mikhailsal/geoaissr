import type { OrbitRig } from '@geoaissr/orbit-rig';
import { Animator, type Framing, type Performance } from './animator';

const animators = new WeakMap<OrbitRig, Animator>();

/**
 * Pose the rig for wall-clock time `now` (ms) and idle time `seconds`. Returns the room the
 * camera has to give the figure; the object is reused by the next call for the same rig.
 */
export function poseRig(rig: OrbitRig, state: Performance, now: number, seconds: number): Framing {
  let animator = animators.get(rig);
  if (!animator) {
    animator = new Animator(rig);
    animators.set(rig, animator);
  }
  return animator.pose(state, now, seconds);
}
