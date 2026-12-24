import {
  createDamageReplay,
  rankForGoal,
  type DamageStanding,
  type GoalRound,
  type GoalProgress,
} from '../../../shared/match-goals';
import type { StandingMetrics } from '../../../shared/score';
import type { MatchGoalSettings } from '../../../shared/storage-schemas';

interface ReplayRoundScores {
  roundNumber: number;
  entries: readonly { id: string; roundScore: number; distanceKm: number | null }[];
  hasArchivedAnswers?: boolean;
  missingScoreIds?: readonly string[];
}

type ReplayGoal = MatchGoalSettings & { damage?: readonly DamageStanding[] };

export interface ReplayStanding {
  totalScore: number;
  rank: number | null;
  rankChange: number | null;
  damage?: DamageStanding;
  outOfContest?: boolean;
}

export type ReplayStandings = ReadonlyMap<number, ReadonlyMap<string, ReplayStanding>>;

export function orderReplayEntries<T extends { id: string }>(
  entries: readonly T[],
  standings: ReadonlyMap<string, ReplayStanding> | undefined,
): T[] {
  return [...entries].sort((a, b) => {
    const first = standings?.get(a.id);
    const second = standings?.get(b.id);
    if (first?.damage || second?.damage) {
      return (first?.rank ?? Infinity) - (second?.rank ?? Infinity);
    }
    return (
      (second?.totalScore ?? -1) - (first?.totalScore ?? -1) ||
      (first?.rank ?? 0) - (second?.rank ?? 0)
    );
  });
}

function addRound(
  round: ReplayRoundScores,
  participantIds: readonly string[],
  totals: Map<string, StandingMetrics>,
  missingScores: Set<string>,
): void {
  // Older archives may contain bot telemetry without the human answers.
  const missingIds =
    round.hasArchivedAnswers === false
      ? participantIds.filter((id) => !round.entries.some((entry) => entry.id === id))
      : (round.missingScoreIds ?? []);
  for (const id of missingIds) {
    missingScores.add(id);
    totals.delete(id);
  }
  for (const { id, roundScore, distanceKm } of round.entries) {
    if (missingScores.has(id)) continue;
    const previous = totals.get(id);
    totals.set(id, {
      id,
      totalScore: (previous?.totalScore ?? 0) + roundScore,
      answeredRounds: (previous?.answeredRounds ?? 0) + Number(distanceKm !== null),
      totalAnsweredDistanceKm: (previous?.totalAnsweredDistanceKm ?? 0) + (distanceKm ?? 0),
    });
  }
}

function damageRound(round: ReplayRoundScores, roster: readonly DamageStanding[]): GoalRound {
  const { roundNumber, entries } = round;
  const scores = new Map(entries.map(({ id, roundScore }) => [id, roundScore]));
  const forfeits = roster.filter((seat) => seat.forfeitedRound === roundNumber);
  return {
    roundNumber,
    entries: roster.map(({ id }) => ({ id, roundScore: scores.get(id) ?? 0 })),
    forfeitIds: forfeits.filter((seat) => !seat.forfeitedAfter).map(({ id }) => id),
    postForfeitIds: forfeits.filter((seat) => seat.forfeitedAfter).map(({ id }) => id),
  };
}

export function buildReplayStandings(
  rounds: readonly ReplayRoundScores[],
  participantIds: readonly string[],
  goal: ReplayGoal = {},
): ReplayStandings {
  const standings = new Map<number, ReadonlyMap<string, ReplayStanding>>();
  const totals = new Map<string, StandingMetrics>();
  const missingScores = new Set<string>();
  const damageMode = goal.winCondition === 'damage';
  const roster = damageMode ? goal.damage : undefined;
  const advanceDamage = damageMode ? createDamageReplay(goal) : undefined;
  // The opening scores may include replacements or omit a contestant who already left.
  for (const { id } of roster ?? []) {
    totals.set(id, { id, totalScore: 0, answeredRounds: 0, totalAnsweredDistanceKm: 0 });
  }

  for (const round of [...rounds].sort((a, b) => a.roundNumber - b.roundNumber)) {
    // A missing round prevents exact running totals from this point on.
    if (round.roundNumber !== standings.size + 1) break;
    addRound(round, participantIds, totals, missingScores);
    const previous = standings.get(round.roundNumber - 1);
    const canRank = missingScores.size === 0;
    let progress: GoalProgress = { complete: false };
    if (advanceDamage && canRank) {
      progress = advanceDamage(roster ? damageRound(round, roster) : round);
    }
    const current = new Map<string, ReplayStanding>();
    for (const row of rankForGoal([...totals.values()], progress)) {
      const { item } = row;
      const seat = progress.damage?.find(({ id }) => id === item.id);
      const rank = canRank && (!damageMode || seat) ? row.rank : null;
      const previousRank = previous?.get(item.id)?.rank ?? null;
      const standing: ReplayStanding = {
        totalScore: item.totalScore,
        rank,
        rankChange: rank !== null && previousRank !== null ? previousRank - rank : null,
      };
      if (seat) standing.damage = seat;
      else if (progress.damage) standing.outOfContest = true;
      current.set(item.id, standing);
    }
    standings.set(round.roundNumber, current);
  }
  return standings;
}
