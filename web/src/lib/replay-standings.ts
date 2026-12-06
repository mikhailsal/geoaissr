import { rankStandings, type StandingMetrics } from '../../../shared/score';

interface ReplayRoundScores {
  roundNumber: number;
  entries: readonly { id: string; roundScore: number; distanceKm: number | null }[];
  hasArchivedAnswers?: boolean;
  missingScoreIds?: readonly string[];
}

export interface ReplayStanding {
  totalScore: number;
  rank: number | null;
  rankChange: number | null;
}

export type ReplayStandings = ReadonlyMap<number, ReadonlyMap<string, ReplayStanding>>;

export function orderReplayEntries<T extends { id: string }>(
  entries: readonly T[],
  standings: ReadonlyMap<string, ReplayStanding> | undefined,
): T[] {
  return [...entries].sort((a, b) => {
    const first = standings?.get(a.id);
    const second = standings?.get(b.id);
    return (
      (second?.totalScore ?? -1) - (first?.totalScore ?? -1) ||
      (first?.rank ?? 0) - (second?.rank ?? 0)
    );
  });
}

export function buildReplayStandings(
  rounds: readonly ReplayRoundScores[],
  participantIds: readonly string[],
): ReplayStandings {
  const standings = new Map<number, ReadonlyMap<string, ReplayStanding>>();
  const totals = new Map<string, StandingMetrics>();
  const missingScores = new Set<string>();

  for (const round of [...rounds].sort((a, b) => a.roundNumber - b.roundNumber)) {
    // A missing round prevents exact running totals from this point on.
    if (round.roundNumber !== standings.size + 1) break;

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

    const previous = standings.get(round.roundNumber - 1);
    const canRank = missingScores.size === 0;
    standings.set(
      round.roundNumber,
      new Map(
        rankStandings([...totals.values()]).map(({ item, rank }) => {
          const previousRank = previous?.get(item.id)?.rank ?? null;
          return [
            item.id,
            {
              totalScore: item.totalScore,
              rank: canRank ? rank : null,
              rankChange: canRank && previousRank !== null ? previousRank - rank : null,
            },
          ];
        }),
      ),
    );
  }
  return standings;
}
