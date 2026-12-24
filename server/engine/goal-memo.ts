import type { GoalProgress } from '../../shared/match-goals.ts';
import type { FinalMatchState } from './types.ts';

type History = FinalMatchState['playedRounds'];

// Scoring and seat reclaim replace the history, while live updates share it.
// Keep one snapshot per history, never the room, its viewers or live guesses.
function byHistory<T>() {
  const cache = new WeakMap<History, { inputs: unknown[]; value: T }>();
  return (rounds: History, inputs: unknown[], compute: () => T): T => {
    const previous = cache.get(rounds);
    if (previous && inputs.every((input, index) => input === previous.inputs[index])) {
      return previous.value;
    }
    const value = compute();
    cache.set(rounds, { inputs, value });
    return value;
  };
}

const progress = byHistory<GoalProgress>();
const safety = byHistory<string | undefined>();

export function memoProgress(state: FinalMatchState, compute: () => GoalProgress): GoalProgress {
  const { playedRounds, settings, damageIds, damageForfeits, roundNumber } = state;
  // Roster and forfeit replacements can change pending KOs before the next score.
  return progress(
    playedRounds,
    [
      playedRounds.length,
      playedRounds.at(-1),
      roundNumber,
      'phase' in state ? state.phase : undefined,
      damageIds,
      damageForfeits,
      settings.winCondition,
      settings.startingHealth,
      settings.scoreTarget,
    ],
    compute,
  );
}

export function memoScoreScan(
  rounds: History,
  safeTotal: number,
  compute: () => string | undefined,
) {
  return safety(rounds, [rounds.length, rounds.at(-1), safeTotal], compute);
}
