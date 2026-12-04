import { Box3, Vector3, type Mesh, type OrthographicCamera } from 'three';
import type { OrbitRig } from '@geoaissr/orbit-rig';
import { AVATAR_GESTURES, type AvatarGesture } from '../../../../shared/avatar';
import type { Framing } from './animator';
import { hullsUnder, isMesh } from './hull';
import { poseRig } from './pose';
import { isAcrobatic, type Acrobatic } from './stunts';
import { gestureDuration, type OrbitGesture } from './types';

/** The camera looks slightly down, so parts behind the figure appear higher on screen. */
const TILT = 1.03 / 9.3;
/** Room kept around the standing figure, and the smaller room a passing stunt may fill. */
const HEADROOM = 1.13;
const STUNT_HEADROOM = 1.08;
const STUNT_MARGIN = 1.04;
const spread = (from: number, to: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) => from + ((i + 0.5) / count) * (to - from));

/** Moments of one press worth measuring, in milliseconds from its start. */
function moments(kind: AvatarGesture): number[] {
  const duration = gestureDuration[kind];
  if (isAcrobatic(kind)) return spread(0, duration, 26);
  if (kind === 'dance') return spread(0, duration, 14);
  return [0.08, 0.2, 0.4, 0.6, 0.8, 0.92].map((progress) => progress * duration);
}

interface Extent {
  top: number;
  radius: number;
}

export interface Room {
  width: number;
  height: number;
}

/** The room a character needs on its plinth. */
export interface RigFrame extends Room {
  /** Every standing gesture fits in `width` and `height` at any facing. */
  bottom: number;
  /** The room a stunt needs while it carries the whole figure, once it has been measured. */
  stunts: Partial<Record<Acrobatic, Room>>;
}

const hullsByRig = new WeakMap<OrbitRig, Map<Mesh, Float32Array>>();

/**
 * Grows `into` by the turned bounding box of every part. The bound is loose, and the lobby
 * is laid out around the size it gives a standing figure.
 */
function growByBoxes(rig: OrbitRig, into: Extent): void {
  const box = new Box3();
  rig.root.traverseVisible((part) => {
    if (!isMesh(part) || !part.geometry.boundingBox) return;
    box.copy(part.geometry.boundingBox).applyMatrix4(part.matrixWorld);
    into.top = Math.max(into.top, box.max.y);
    const reach = Math.hypot(Math.max(-box.min.x, box.max.x), Math.max(-box.min.z, box.max.z));
    into.radius = Math.max(into.radius, reach);
  });
}

/** Grows `into` by the parts themselves. A `planar` figure keeps the facing it is posed in. */
function growByHulls(rig: OrbitRig, into: Extent, planar: boolean): void {
  let hulls = hullsByRig.get(rig);
  if (!hulls) hullsByRig.set(rig, (hulls = hullsUnder(rig.root)));
  const point = new Vector3();
  rig.root.traverseVisible((part) => {
    const points = isMesh(part) ? hulls.get(part) : undefined;
    if (!points) return;
    for (let i = 0; i < points.length; i += 3) {
      point.fromArray(points, i).applyMatrix4(part.matrixWorld);
      // A held view may be its mirror or the one from behind, so depth counts both ways.
      const depth = planar ? -Math.abs(point.z) : point.z;
      into.top = Math.max(into.top, point.y - TILT * depth);
      const reach = planar ? Math.abs(point.x) : Math.hypot(point.x, point.z);
      into.radius = Math.max(into.radius, reach);
    }
  });
}

const pose = (rig: OrbitRig, kind: AvatarGesture | null, ms: number, seconds: number): Framing =>
  poseRig(
    rig,
    { gesture: kind && { kind, at: 0 }, yaw: 0, gazeX: 0, gazeY: 0, reduced: false },
    ms,
    seconds,
  );

/**
 * Measures the standing figure through every gesture that keeps it on its feet. Keeping one
 * frame for all of them prevents the camera zooming when a gesture plays or the rig turns.
 */
export function measureRig(rig: OrbitRig): RigFrame {
  const resting = new Box3().setFromObject(rig.root);
  const standing: Extent = { top: resting.max.y, radius: 0 };
  let sample = 1;
  for (const gesture of AVATAR_GESTURES) {
    if (isAcrobatic(gesture)) continue;
    for (const ms of moments(gesture)) {
      pose(rig, gesture, ms, sample++);
      // The radius covers every facing, so a spin is measured without its turn.
      rig.root.rotation.y = 0;
      rig.root.updateMatrixWorld(true);
      growByBoxes(rig, standing);
    }
  }
  pose(rig, null, 0, 0);
  const bottom = resting.min.y;
  return { width: standing.radius * 2, height: standing.top - bottom, bottom, stunts: {} };
}

/**
 * Measures the room of every stunt in a performance that the frame does not know yet. Call
 * it before posing the frame to draw: measuring poses the rig.
 */
export function measureStunts(rig: OrbitRig, frame: RigFrame, gesture: OrbitGesture | null): void {
  for (let g = gesture ?? undefined; g; g = g.from) {
    const { kind } = g;
    if (!isAcrobatic(kind) || frame.stunts[kind]) continue;
    const room: Extent = { top: -Infinity, radius: 0 };
    let sample = 1;
    for (const ms of moments(kind)) {
      const framing = pose(rig, kind, ms, sample++);
      rig.root.updateMatrixWorld(true);
      growByHulls(rig, room, framing.tipped && framing.hold > 0.999);
    }
    pose(rig, null, 0, 0);
    frame.stunts[kind] = { width: room.radius * 2, height: room.top - frame.bottom };
  }
}

/**
 * Frames the standing figure with the same margins whatever it does, so a gesture never
 * zooms the card. A stunt that needs more room pulls the camera back while it lasts.
 */
export function frameCamera(
  camera: OrthographicCamera,
  model: RigFrame,
  aspect: number,
  framing?: Framing,
): void {
  let span = Math.max(model.height * HEADROOM, model.width / aspect);
  const room = framing?.stunt && framing.hold > 0 ? model.stunts[framing.stunt] : undefined;
  if (room && framing) {
    const needed = Math.max(room.height * STUNT_HEADROOM, (room.width * STUNT_MARGIN) / aspect);
    span += Math.max(0, needed - span) * framing.hold;
  }
  // Anchor feet to the CSS plinth, even in narrow cards and for petite builds.
  const focus = model.bottom + span * 0.45;
  camera.left = -span * aspect * 0.5;
  camera.right = -camera.left;
  camera.top = span * 0.5;
  camera.bottom = -camera.top;
  camera.position.set(0, focus + 1.03, 9.3);
  camera.lookAt(0, focus, 0);
  camera.updateProjectionMatrix();
}
