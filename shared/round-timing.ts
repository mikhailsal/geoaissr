/** Minimum loading time for the complete loading-round.ogg phrase before counting. */
export const ROUND_INTRO_MS = 6_800;
/** The count before a round becomes active: 3, 2 and 1, a second each. */
export const COUNTDOWN_MS = 3_000;
export const PANO_LOAD_TIMEOUT_MS = 5_000;
/**
 * How long the timer shows zero before the server starts closing the round.
 */
export const LATE_PIN_GRACE_MS = 1_000;

export interface RoundCompletion {
  /** Server timestamp in milliseconds at which the round ended. */
  finishedAt: number;
  /** Players who confirmed a guess and bots that finished successfully. */
  confirmedIds: string[];
}

/**
 * The numeral the round count shows `elapsedMs` after it started: 3, 2 and 1 for a second each,
 * then 0 from the moment the round is due until it arrives. Null before the count starts. The
 * count sound beeps on the same seconds, the fourth time with the 0.
 */
export function countNumeral(elapsedMs: number, countdownMs = COUNTDOWN_MS): number | null {
  if (elapsedMs < 0) return null;
  return Math.max(0, Math.ceil((countdownMs - elapsedMs) / 1000));
}
