import type { AvatarGesture } from '$shared/avatar';
import { smooth } from './curves';
import { nextSpin, spinDuration, spinMotion } from './spin';
import { gestureDuration, type OrbitGesture } from './types';

/** Stunts run as whole repetitions. Every other gesture except the spin is a held loop. */
export type Stunt = 'jump' | 'flip' | 'kick' | 'squat' | 'jacks';
export type Loop = Exclude<AvatarGesture, 'spin' | Stunt>;
export type Performed = Exclude<AvatarGesture, 'spin'>;

export interface Layer {
  kind: Performed;
  /** How much of the pose shows, from 0 to 1. */
  weight: number;
  /** Milliseconds since the performance began. Loops keep their rhythm across presses. */
  ms: number;
  /** Progress of a loop's entrance and of its exit, each from 0 to 1. */
  enter: number;
  exit: number;
  /** For a stunt: the repetition under way, counted from 0, and how many are queued. */
  rep: number;
  reps: number;
  armRelease?: number;
  /** Reduced motion: hold one calm pose instead of moving. */
  still: boolean;
}

export interface MotionSample {
  layers: Layer[];
  /** Turn of the whole figure about its vertical axis, in radians. */
  yaw: number;
  windup: number;
  drive: number;
}

const CROSSFADE = 240;
const QUEUED_REPS = 3;
const stunts = new Set<AvatarGesture>(['jump', 'flip', 'kick', 'squat', 'jacks']);

export const isStunt = (kind: AvatarGesture): kind is Stunt => stunts.has(kind);
const isLoop = (kind: AvatarGesture): kind is Loop => kind !== 'spin' && !isStunt(kind);

/** How long the legs take to slide into a split and back, in milliseconds. */
export const splitFades = { enter: 750, exit: 700 };
/**
 * Loops that leave the standing stance: down to the floor, or turned side-on. Each shapes
 * its own way there and back, in this many milliseconds, so its pose is never thinned out
 * by a weight: the legs of a split slide, a boxer hops round and brings the fists up.
 */
const shaped: Partial<Record<Loop, { enter: number; exit: number }>> = {
  split: splitFades,
  prisyadka: { enter: 620, exit: 680 },
  box: { enter: 560, exit: 420 },
};
export const shapesEntrance = (kind: Performed): boolean => kind in shaped;

/** A gesture that takes the figure off its stance returns to standing before the next one starts. */
const commits = (kind: AvatarGesture): boolean => !isLoop(kind) || kind in shaped;

function fades(kind: Loop): { enter: number; exit: number } {
  const duration = gestureDuration[kind];
  return shaped[kind] ?? { enter: 0.15 * duration, exit: 0.19 * duration };
}

const began = (g: OrbitGesture): number => g.since ?? g.at;
const loopEnd = (g: OrbitGesture): number => g.at + gestureDuration[g.kind];

function entered(g: OrbitGesture, kind: Loop, now: number): number {
  const { enter } = fades(kind);
  if (!g.resumed) return smooth((now - began(g)) / enter);
  return g.resumed.level + (1 - g.resumed.level) * smooth((now - g.resumed.at) / enter);
}

const remaining = (g: OrbitGesture, kind: Loop, now: number): number =>
  smooth((loopEnd(g) - now) / fades(kind).exit);

/** The moment the performance is over and the figure stands at rest. */
export function motionEnd(g: OrbitGesture): number {
  if (g.kind === 'spin') return g.at + spinDuration(g);
  if (isStunt(g.kind)) return began(g) + (g.reps ?? 1) * gestureDuration[g.kind];
  return loopEnd(g);
}

function withoutFrom(g: OrbitGesture): OrbitGesture {
  const { from: _, ...rest } = g;
  return rest;
}

/** A predecessor that is still fading under the same performance stays attached. */
function carried(previous: OrbitGesture, at: number): Pick<OrbitGesture, 'since' | 'from'> {
  const since = began(previous);
  return previous.from && at - since < CROSSFADE ? { since, from: previous.from } : { since };
}

// Share the authored release windows with the exercise and kick tracks.
export const armExit = { squat: 0.12, jacks: 0.06, kick: 0.18 };

/** A late repeat finishes the free hand's release before reaching again. */
export function freeArmTrack(layer: Layer, u: number, weight: number): number {
  const { kind, rep, armRelease } = layer;
  if (armRelease === undefined || (kind !== 'kick' && kind !== 'squat' && kind !== 'jacks')) {
    return weight;
  }
  if (armRelease === rep) return Math.min(weight, smooth((1 - u) / armExit[kind]));
  const enter = kind === 'kick' ? 0.16 : armExit[kind];
  return armRelease + 1 === rep ? Math.min(weight, smooth(u / enter)) : weight;
}

function continued(previous: OrbitGesture, at: number): OrbitGesture {
  const { kind } = previous;
  if (kind === 'spin') return { ...nextSpin(previous, at), ...carried(previous, at) };
  if (isStunt(kind)) {
    const progress = (at - began(previous)) / gestureDuration[kind];
    const done = Math.floor(progress);
    const reps = Math.min((previous.reps ?? 1) + 1, done + 1 + QUEUED_REPS);
    const gesture: OrbitGesture = { kind, at, reps, ...carried(previous, at) };
    if (kind === 'kick' || kind === 'squat' || kind === 'jacks') {
      const last = done + 1 === (previous.reps ?? 1);
      const leaving = progress - done > 1 - armExit[kind];
      gesture.armRelease = last && leaving ? done : previous.armRelease;
    }
    return gesture;
  }
  if (!isLoop(kind)) return previous;
  const left = remaining(previous, kind, at);
  const resumed = left < 1 ? { at, level: entered(previous, kind, at) * left } : previous.resumed;
  return { kind, at, ...carried(previous, at), ...(resumed ? { resumed } : {}) };
}

/** Let a committed performance reach its standing finish as soon as it can. */
function finishing(previous: OrbitGesture, at: number): OrbitGesture {
  const rest = withoutFrom(previous);
  const { kind } = rest;
  if (isStunt(kind)) {
    const duration = gestureDuration[kind];
    return { ...rest, reps: Math.floor((at - began(rest)) / duration) + 1 };
  }
  if (!isLoop(kind) || !shaped[kind]) return rest;
  // The figure starts back to standing at once, from wherever it is.
  const up = at + fades(kind).exit;
  return { ...rest, since: began(rest), at: Math.min(rest.at, up - gestureDuration[kind]) };
}

/** The performance with its turning taken out, for when the viewer turns the figure by hand. */
export function withoutTurning(g: OrbitGesture): OrbitGesture | null {
  // A spin that waits for a stunt, a split or a boxer leaves that one to finish.
  if (g.kind === 'spin') return g.from && commits(g.from.kind) ? g.from : null;
  return g.from?.kind === 'spin' ? withoutFrom(g) : g;
}

/**
 * The performance after a press of `kind` at time `at`. The same gesture continues: an emote
 * holds longer, a stunt queues another repetition, a spin gains speed. Another gesture
 * cross-fades from an emote, and waits for a stunt, a spin or a loop that left the standing
 * stance (a split, a squat dance, boxing) to return to it.
 */
export function nextMotion(
  previous: OrbitGesture | null | undefined,
  kind: AvatarGesture,
  at: number,
): OrbitGesture {
  if (!previous || at >= motionEnd(previous)) return { kind, at };
  if (at < previous.at) {
    // `previous` is still waiting for its own predecessor to land.
    const landing = previous.from;
    if (landing?.kind === kind) return nextMotion(landing, kind, at);
    return { kind, at: previous.at, ...(landing ? { from: landing } : {}) };
  }
  if (previous.kind === kind) return continued(previous, at);
  if (!commits(previous.kind)) return { kind, at, from: withoutFrom(previous) };
  const from = finishing(previous, at);
  return { kind, at: motionEnd(from), from };
}

function addLayer(sample: MotionSample, g: OrbitGesture, now: number, scale: number): void {
  if (now >= motionEnd(g) || scale <= 0) return;
  const { kind } = g;
  if (kind === 'spin') {
    const turn = spinMotion(g, now);
    sample.yaw += turn.angle;
    sample.windup = turn.windup;
    sample.drive = turn.drive;
    return;
  }
  const ms = now - began(g);
  if (!isLoop(kind)) {
    const reps = g.reps ?? 1;
    const rep = Math.min(reps - 1, Math.floor(ms / gestureDuration[kind]));
    const layer: Layer = { kind, weight: scale, ms, enter: 1, exit: 0, rep, reps, still: false };
    if (g.armRelease !== undefined) layer.armRelease = g.armRelease;
    sample.layers.push(layer);
    return;
  }
  const enter = entered(g, kind, now);
  const left = remaining(g, kind, now);
  const weight = shapesEntrance(kind) ? scale : enter * left * scale;
  sample.layers.push({ kind, weight, ms, enter, exit: 1 - left, rep: 0, reps: 1, still: false });
}

/** The gesture whose pose is on show: the predecessor until this one's turn comes. */
export function showing(g: OrbitGesture | null, now: number): OrbitGesture | null {
  if (!g || now >= motionEnd(g)) return null;
  return now < g.at ? (g.from ?? null) : g;
}

/** Reduced motion shows one representative pose for as long as the gesture lasts. */
function stillSample(g: OrbitGesture): MotionSample {
  if (g.kind === 'spin') return { layers: [], yaw: 0, windup: 0, drive: 0.6 };
  const ms = 0.45 * gestureDuration[g.kind];
  return {
    layers: [{ kind: g.kind, weight: 1, ms, enter: 1, exit: 0, rep: 0, reps: 1, still: true }],
    yaw: 0,
    windup: 0,
    drive: 0,
  };
}

/** What the figure is doing at `now`: the poses to mix and the turn of the whole figure. */
export function sampleMotion(g: OrbitGesture | null, now: number, reduced = false): MotionSample {
  const sample: MotionSample = { layers: [], yaw: 0, windup: 0, drive: 0 };
  if (!g || now >= motionEnd(g)) return sample;
  const waiting = now < g.at;
  if (reduced) {
    const shown = showing(g, now);
    return shown ? stillSample(shown) : sample;
  }
  if (g.from) {
    if (waiting) {
      addLayer(sample, g.from, now, 1);
      return sample;
    }
    if (!commits(g.from.kind))
      addLayer(sample, g.from, now, 1 - smooth((now - began(g)) / CROSSFADE));
  }
  if (!waiting) addLayer(sample, g, now, 1);
  return sample;
}
