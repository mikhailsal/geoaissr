import {
  goalFields,
  isDynamicGoal,
  rankForGoal,
  type GoalProgress,
} from '../../shared/match-goals.ts';
import { rankStandings } from '../../shared/score.ts';
import { matchProgress } from './goals.ts';
import { playingColors } from './seats.ts';
import type { FinalMatchState, RoomState } from './types.ts';

interface AggregatedParticipant {
  id: string;
  name: string;
  color: RoomState['players'][string]['color'];
  isAi: boolean;
  isGhost?: true;
  totalScore: number;
  answeredRounds: number;
  totalAnsweredDistanceKm: number;
}

function participants(state: FinalMatchState, damage?: GoalProgress['damage']) {
  // The first result block has no previous standings, even for frozen replay seats.
  if (!state.playerOrder.length && !state.playedRounds.length && !state.roundNumber) return [];
  // The host can end a round before a newly seated human has a scored entry.
  const colors = playingColors(state);
  const agg = new Map<string, AggregatedParticipant>();
  for (const id of state.playerOrder) {
    const p = state.players[id];
    if (!p || (p.isSpectator && !damage?.some((row) => row.id === id))) continue;
    agg.set(p.id, {
      id: p.id,
      name: p.name,
      color: colors.humans.get(id) ?? p.color,
      isAi: false,
      totalScore: 0,
      answeredRounds: 0,
      totalAnsweredDistanceKm: 0,
    });
  }
  for (const { id, name, color } of state.ghosts ?? []) {
    agg.set(id, {
      id,
      name,
      color,
      isAi: false,
      isGhost: true,
      totalScore: 0,
      answeredRounds: 0,
      totalAnsweredDistanceKm: 0,
    });
  }
  // An interrupted opening round can leave starting bots without any scored entries.
  for (const bot of state.settings.bots) {
    if (!damage?.some((row) => row.id === bot.id)) continue;
    agg.set(bot.id, {
      id: bot.id,
      name: bot.name,
      color: colors.bots.get(bot.id) ?? bot.color,
      isAi: true,
      totalScore: 0,
      answeredRounds: 0,
      totalAnsweredDistanceKm: 0,
    });
  }
  for (const round of state.playedRounds) {
    for (const [id, entry] of Object.entries(round.entriesByParticipant)) {
      const cur = agg.get(id) ?? {
        id,
        name: entry.name,
        color: entry.color,
        isAi: entry.isAi,
        ...(entry.isGhost && { isGhost: entry.isGhost }),
        totalScore: 0,
        answeredRounds: 0,
        totalAnsweredDistanceKm: 0,
      };
      agg.set(id, {
        ...cur,
        color: entry.color,
        totalScore: cur.totalScore + entry.roundScore,
        answeredRounds: cur.answeredRounds + (entry.distanceKm !== null ? 1 : 0),
        totalAnsweredDistanceKm: cur.totalAnsweredDistanceKm + (entry.distanceKm ?? 0),
      });
    }
  }
  return [...agg.values()];
}

export function computeFinalRankings(state: FinalMatchState, progress = matchProgress(state)) {
  return rankForGoal(participants(state, progress.damage), progress);
}

/** Block points are always classic, even while the overall match ranks by HP. */
export function blockRankings(state: FinalMatchState, playedRounds: RoomState['playedRounds']) {
  return rankStandings(participants({ ...state, playerOrder: [], playedRounds }));
}

/** Keep the legacy numeric fields without treating them as dynamic finish conditions. */
export function finalGoalFields(state: FinalMatchState, progress: GoalProgress) {
  const playedRounds = state.playedRounds.length;
  const dynamic = isDynamicGoal(state.settings);
  return {
    ...goalFields(state.settings),
    playedRounds,
    plannedRounds: dynamic ? Math.max(1, playedRounds) : state.settings.rounds,
    ...(dynamic && { completed: progress.complete }),
    ...(state.stopReason && { completed: false, stopReason: state.stopReason }),
    ...(progress.damage && { damage: progress.damage }),
  };
}
