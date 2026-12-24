import type { MatchGoalResult } from '../../../shared/storage-schemas';
import { goalFields, isDynamicGoal } from '../../../shared/match-goals';
import type { FinalEntryView } from '$shared/protocol';
import type { StatisticsMatchDetail, StatisticsRound } from '$shared/statistics';
import { compareRoundEntries } from '../../../shared/score';
import { archivedBonusDisplay, type CountryBonusDisplay } from './country-bonus';

// Six-hour win counts only describe the live game.
export type ResultStanding = Omit<FinalEntryView, 'wins6h' | 'perRound'> & {
  wins6h?: number;
  perRound: (FinalEntryView['perRound'][number] & { inspectable?: boolean })[];
};

export type RoundLabel = Pick<StatisticsRound, 'roundNumber' | 'countryNameRu' | 'camera'>;

export interface MatchResults extends MatchGoalResult {
  playedRounds: number;
  plannedRounds: number;
  standings: ResultStanding[];
  rounds: (RoundLabel & {
    entries: ({ id: string; rank?: number } & CountryBonusDisplay)[];
  })[];
}

export function matchWinners<T extends { rank: number; id: string }>(
  match: MatchGoalResult & { standings: T[]; playedRounds: number },
): T[] {
  if (match.playedRounds === 0 || (isDynamicGoal(match) && !match.completed)) return [];
  const leaders = match.standings.filter((row) => row.rank === 1);
  if (match.winCondition === 'score' && leaders.length !== 1) return [];
  if (match.winCondition !== 'damage') return leaders;
  const survivors = match.damage?.filter((seat) => seat.health > 0);
  if (survivors?.length !== 1) return [];
  return leaders.filter((row) => row.id === survivors[0]?.id);
}

function archivedRound(round: StatisticsRound, match: StatisticsMatchDetail) {
  const complete = round.hasArchivedAnswers && !round.missingScoreIds?.length;
  const answers = round.answers.flatMap((answer) => {
    const player = match.participants.find((p) => p.id === answer.id);
    if (!player) return [];
    return [
      {
        ...answer,
        name: player.name,
        ...archivedBonusDisplay(answer, player.isAi, match.region, match.countryBonus),
      },
    ];
  });
  return {
    ...round,
    entries: answers.sort(compareRoundEntries).map((answer, i) => ({
      ...answer,
      rank: complete ? i + 1 : undefined,
    })),
  };
}

export function archivedResults(match: StatisticsMatchDetail) {
  const rounds = match.rounds.map((round) => archivedRound(round, match));
  // Archived totals and places remain authoritative even if individual answers were lost.
  const standings = [...match.participants]
    .sort((a, b) => a.rank - b.rank)
    .map((player) => ({
      ...player,
      perRound: rounds.map(({ roundNumber, entries }) => {
        const answer = entries.find((a) => a.id === player.id);
        return {
          roundNumber,
          played: answer?.distanceKm != null,
          score: answer?.roundScore ?? null,
          distanceKm: answer?.distanceKm ?? null,
          inspectable: Boolean(answer?.bot || answer?.explanation),
        };
      }),
    }));
  return {
    ...goalFields(match),
    completed: match.completed,
    damage: match.damage,
    playedRounds: match.playedRounds,
    plannedRounds: match.plannedRounds,
    rounds,
    standings,
  };
}
