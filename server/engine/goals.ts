import {
  evaluateGoal,
  isDynamicGoal,
  type GoalProgress,
  type GoalRound,
} from '../../shared/match-goals.ts';
import { roundScoreMaximum } from '../../shared/score.ts';
import { memoProgress, memoScoreScan } from './goal-memo.ts';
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
  return memoProgress(state, () => {
    const rounds =
      settings.winCondition === 'damage'
        ? damageRounds(state)
        : playedRounds.map(({ roundNumber, entriesByParticipant }) => ({
            roundNumber,
            entries: Object.values(entriesByParticipant),
          }));
    return evaluateGoal(settings, rounds);
  });
}

/** A safety stop is not a win. Keep completion false in the final and archive. */
export function scoreLimitNotice(
  state: FinalMatchState,
  progress: GoalProgress,
): string | undefined {
  if (progress.complete || !isDynamicGoal(state.settings)) return;
  if (state.roundNumber > state.playedRounds.length) return;
  const maximum = roundScoreMaximum({ ...state.settings, roundNumber: state.roundNumber + 1 });
  // With nondecreasing round maxima, ordinary games need no extra history scan.
  if (maximum * (state.roundNumber + 1) <= Number.MAX_SAFE_INTEGER) return;
  const safeTotal = Number.MAX_SAFE_INTEGER - maximum;
  const notice =
    'В следующем раунде счёт может превысить предел точности. Матч завершится без победителя.';
  const { humans, ai } = state.humanVsAiTotal;
  if (humans > safeTotal || ai > safeTotal) return notice;

  // Include practice points after a KO and late arrivals, not just the damage roster.
  return memoScoreScan(state.playedRounds, safeTotal, () => {
    const totals = new Map<string, number>();
    for (const round of state.playedRounds) {
      for (const { id, roundScore } of Object.values(round.entriesByParticipant)) {
        const total = (totals.get(id) ?? 0) + roundScore;
        if (total > safeTotal) return notice;
        totals.set(id, total);
      }
    }
  });
}

export function isLastRound(state: FinalMatchState): boolean {
  const progress = matchProgress(state);
  return progress.complete || scoreLimitNotice(state, progress) !== undefined;
}

export function isSurvivor(progress: GoalProgress, id: string): boolean {
  return progress.damage?.some((seat) => seat.id === id && seat.health > 0) ?? false;
}

/** Called on the reducer's fresh copy only for an explicit leave, not a disconnect. */
export function forfeitDamage(state: RoomState, id: string): void {
  if (
    state.settings.winCondition !== 'damage' ||
    state.phase === 'LOBBY' ||
    state.phase === 'FINAL'
  )
    return;
  const progress = matchProgress(state);
  if (progress.complete || scoreLimitNotice(state, progress)) return;
  if (!isSurvivor(progress, id)) return;
  state.damageForfeits = {
    ...state.damageForfeits,
    [id]: { roundNumber: state.roundNumber, after: state.phase === 'ROUND_RESULTS' },
  };
}
