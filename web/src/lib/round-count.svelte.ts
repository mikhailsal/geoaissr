import { untrack } from 'svelte';
import type { ClientViewState } from '../../../shared/protocol';
import { COUNTDOWN_MS, countNumeral } from '../../../shared/round-timing';

/**
 * How long the shutter stays closed on the 0 after the round is due. The round is due on the fourth
 * beep of the count sound, and the round-start sound, which begins when the round arrives, is at
 * its loudest about this long after it begins: the leaves part on it, one beat after the 0.
 */
const ZERO_HOLD_MS = 300;

/**
 * The round count on the shutter: its numeral, changed on the second, and whether the shutter is
 * still held closed on the 0 after the round arrived. The count sound beeps on the second and the
 * store clock ticks four times a second, too coarse to keep a numeral with its beep, so the count
 * sets its own timer for each change.
 */
export function roundCount(
  view: () => ClientViewState | null,
  serverNow: () => number,
): { readonly numeral: number | null; readonly held: boolean } {
  let numeral = $state<number | null>(null);
  /** The round whose shutter has already been let go. */
  let released = $state<string | null>(null);
  /** When the round being counted in is due; the active view no longer says it. */
  let due: { round: string; at: number } | null = null;

  const held = $derived.by(() => {
    const v = view();
    if (!v) return false;
    const round = `${v.matchId}:${String(v.roundNumber)}`;
    if (v.phase === 'ROUND_LOADING') {
      const startsAt = v.loading?.countdownStartsAt ?? null;
      due = startsAt === null ? null : { round, at: startsAt + COUNTDOWN_MS };
      return false;
    }
    if (v.phase !== 'ROUND_ACTIVE' || due?.round !== round || released === round) return false;
    return untrack(serverNow) < due.at + ZERO_HOLD_MS;
  });

  $effect(() => {
    const startsAt = view()?.loading?.countdownStartsAt ?? null;
    if (startsAt === null) {
      numeral = null;
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const step = (): void => {
      const elapsedMs = untrack(serverNow) - startsAt;
      numeral = countNumeral(elapsedMs);
      if (elapsedMs >= COUNTDOWN_MS) return;
      // A timer may fire a little early; the next step then waits out the rest.
      timer = setTimeout(step, elapsedMs < 0 ? -elapsedMs : 1000 - (elapsedMs % 1000));
    };
    step();
    return () => {
      clearTimeout(timer);
    };
  });

  $effect(() => {
    if (!held || !due) return;
    const round = due.round;
    // Never longer than the hold itself: a clock corrected backwards as the round arrives would
    // otherwise keep the shutter closed, and the map under it idle, for as long as the correction.
    const waitMs = Math.min(ZERO_HOLD_MS, due.at + ZERO_HOLD_MS - untrack(serverNow));
    const timer = setTimeout(
      () => {
        released = round;
      },
      Math.max(0, waitMs),
    );
    return () => {
      clearTimeout(timer);
    };
  });

  return {
    get numeral() {
      return held ? 0 : numeral;
    },
    get held() {
      return held;
    },
  };
}
