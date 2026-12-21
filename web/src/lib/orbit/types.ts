import type { AvatarAppearance, AvatarGesture } from '$shared/avatar';

export interface OrbitGesture {
  kind: AvatarGesture;
  /** Local time in milliseconds since epoch at which this press takes effect. */
  at: number;
  /** Initial conditions for a boosted turn. */
  spinStartAngle?: number;
  spinStartSpeed?: number;
  spinDistance?: number;
  /** When this unbroken performance of `kind` began. Repeated presses keep it. */
  since?: number;
  /** A fading emote that was pressed again grows back from this strength. */
  resumed?: { at: number; level: number };
  /** Repetitions queued for a stunt, counted from `since`. */
  reps?: number;
  /** Repetition whose arm release was already under way when another was queued. */
  armRelease?: number;
  /** The performance this one takes over from. It never carries a `from` of its own. */
  from?: OrbitGesture;
}

/** One press of each gesture, in milliseconds. For a stunt this is one repetition. */
export const gestureDuration: Record<AvatarGesture, number> = {
  spin: 740,
  wave: 2500,
  gg: 2200,
  laugh: 2300,
  cheer: 2600,
  think: 2700,
  joy: 2500,
  cool: 2400,
  clap: 2400,
  box: 3200,
  jump: 900,
  flip: 1300,
  kick: 1150,
  split: 3400,
  dance: 3600,
  squat: 1300,
  jacks: 1500,
  prisyadka: 3600,
};

export interface StageState {
  appearance: AvatarAppearance;
  gesture: OrbitGesture | null;
  /** Resting stage direction and the user's chosen turn, in radians. */
  yaw: number;
  gazeX: number;
  gazeY: number;
  width: number;
  height: number;
  visible: boolean;
  reduced: boolean;
}

export type StageMessage = { id: number; revision: number; state: StageState | null };
export type Surface = HTMLCanvasElement | OffscreenCanvas;
export type Paint = (id: number, revision: number, image: Surface, renderer: string) => void;
