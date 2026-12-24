import {
  evaluateGoal,
  isDynamicGoal,
  type GoalProgress,
  type GoalRound,
} from '../../shared/match-goals.ts';
import type { FinalMatchState, RoomState, RoundArchiveRecord } from './types.ts';

function damageRounds(state: FinalMatchState): GoalRound[] {
  const { damageIds, damageForfeits, playedRounds, roundNumber } = state;
  const ids = damageIds ?? Object.keys(playedRounds[0]?.entriesByParticipant ?? {});
  const forfeits = damageForfeits ? Object.entries(damageForfeits) : [];

  function round(number: number, archive?: RoundArchiveRecord): GoalRound {
    const forfeitIds: string[] = [];
    const postForfeitIds: string[] = [];
    for (const [id, leave] of forfeits) {
      if (leave.roundNumber !== number) continue;
      if (leave.after) postForfeitIds.push(id);
      else forfeitIds.push(id);
    }
    return {
      roundNumber: number,
      entries: ids.map((id) => ({
        id,
        roundScore: archive?.entriesByParticipant[id]?.roundScore ?? 0,
      })),
      forfeitIds,
      postForfeitIds,
    };
  }

  const rounds = playedRounds.map((archive) => round(archive.roundNumber, archive));
  // A zero-point projection seeds starting HP and makes a pending KO visible
  // without scoring live guesses or adding an unplayed round to the archive.
  if (
    roundNumber > playedRounds.length &&
    (!playedRounds.length || forfeits.some(([, leave]) => leave.roundNumber === roundNumber))
  ) {
    rounds.push(round(roundNumber));
  }
  return rounds;
}

/** Derive the same outcome for a live match, its archive and a retained final. */
export function matchProgress(state: FinalMatchState): GoalProgress {
  const { settings, playedRounds } = state;
  if (!isDynamicGoal(settings)) return { complete: playedRounds.length >= settings.rounds };
  const rounds =
    settings.winCondition === 'damage'
      ? damageRounds(state)
      : playedRounds.map(({ roundNumber, entriesByParticipant }) => ({
          roundNumber,
          entries: Object.values(entriesByParticipant),
        }));
  return evaluateGoal(settings, rounds);
}

export function isLastRound(state: FinalMatchState): boolean {
  return matchProgress(state).complete;
}

/** Called on the reducer's fresh copy only for an explicit leave, not a disconnect. */
export function forfeitDamage(state: RoomState, id: string): void {
  if (
    state.settings.winCondition !== 'damage' ||
    state.phase === 'LOBBY' ||
    state.phase === 'FINAL'
  )
    return;
  const { complete, damage } = matchProgress(state);
  if (complete || !damage?.some((seat) => seat.id === id && seat.health > 0)) return;
  state.damageForfeits = {
    ...state.damageForfeits,
    [id]: { roundNumber: state.roundNumber, after: state.phase === 'ROUND_RESULTS' },
  };
}
