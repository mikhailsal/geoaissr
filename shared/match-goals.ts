import { rankStandings, type RankedStanding, type StandingMetrics } from './score.ts';
import {
  DEFAULT_SCORE_TARGET,
  DEFAULT_STARTING_HEALTH,
  type MatchGoalSettings,
} from './storage-schemas.ts';

export interface GoalRound {
  roundNumber: number;
  /** Printed points, after all bonuses and growth. The first round seeds the HP roster. */
  entries: readonly { id: string; roundScore: number }[];
  forfeitIds?: readonly string[];
  postForfeitIds?: readonly string[];
}

export interface DamageStanding {
  id: string;
  health: number;
  /** HP lost to the last round's attack, excluding any overkill. */
  damage: number;
  eliminatedRound?: number;
  forfeitedRound?: number;
  forfeitedAfter?: boolean;
  /** Contest points freeze at elimination; the ordinary scoreboard keeps counting. */
  score: number;
  rank: number;
}

export interface GoalProgress {
  complete: boolean;
  damage?: DamageStanding[];
}

export function isDynamicGoal(settings: MatchGoalSettings): boolean {
  return settings.winCondition === 'score' || settings.winCondition === 'damage';
}

/** Project only public goal settings, retaining both saved values when changing modes. */
export function goalFields(settings: MatchGoalSettings): MatchGoalSettings {
  const { winCondition, scoreTarget, startingHealth } = settings;
  if (winCondition === undefined && scoreTarget === undefined && startingHealth === undefined) {
    return {};
  }
  return {
    winCondition: winCondition ?? 'rounds',
    scoreTarget: scoreTarget ?? DEFAULT_SCORE_TARGET,
    startingHealth: startingHealth ?? DEFAULT_STARTING_HEALTH,
  };
}

export function isCompletedMatch(
  match: MatchGoalSettings & { completed?: boolean; playedRounds: number; plannedRounds: number },
): boolean {
  return isDynamicGoal(match)
    ? match.completed === true
    : match.playedRounds === match.plannedRounds;
}

export function evaluateGoal(
  settings: MatchGoalSettings & { rounds?: number },
  rounds: readonly GoalRound[],
): GoalProgress {
  if (settings.winCondition === 'damage') {
    return evaluateDamage(settings.startingHealth ?? DEFAULT_STARTING_HEALTH, rounds);
  }
  if (settings.winCondition === 'score') {
    return { complete: reachedTarget(settings.scoreTarget ?? DEFAULT_SCORE_TARGET, rounds) };
  }
  return { complete: settings.rounds !== undefined && rounds.length >= settings.rounds };
}

function reachedTarget(target: number, rounds: readonly GoalRound[]): boolean {
  const totals = new Map<string, number>();
  for (const { entries } of rounds) {
    for (const { id, roundScore } of entries) {
      totals.set(id, (totals.get(id) ?? 0) + roundScore);
    }
  }
  const best = Math.max(0, ...totals.values());
  return best >= target && [...totals.values()].filter((total) => total === best).length === 1;
}

function forfeit(player: DamageStanding, round: number, after: boolean): void {
  player.health = 0;
  player.eliminatedRound = round;
  player.forfeitedRound = round;
  if (after) player.forfeitedAfter = true;
}

function applyDamageRound(players: DamageStanding[], round: GoalRound): void {
  const { roundNumber, entries, forfeitIds, postForfeitIds } = round;
  for (const player of players) {
    player.damage = 0;
    if (player.health > 0 && forfeitIds?.includes(player.id)) forfeit(player, roundNumber, false);
  }
  const alive = players.filter((player) => player.health > 0);
  const points = new Map(entries.map(({ id, roundScore }) => [id, roundScore]));
  const best = Math.max(0, ...alive.map(({ id }) => points.get(id) ?? 0));
  for (const player of alive) {
    const score = points.get(player.id) ?? 0;
    player.score += score;
    player.damage = Math.min(player.health, best - score);
    player.health -= player.damage;
    if (player.health === 0) player.eliminatedRound = roundNumber;
  }
  if (!postForfeitIds) return;
  const survivors = alive.filter((player) => player.health > 0);
  if (survivors.length <= 1) return;
  for (const player of survivors) {
    if (postForfeitIds.includes(player.id)) forfeit(player, roundNumber, true);
  }
}

// A leave during results must not change places already published for attack KOs.
function eliminationPhase(player: DamageStanding): number {
  if (player.forfeitedRound === undefined) return 0;
  return player.forfeitedAfter ? 1 : -1;
}

function compareDamage(a: DamageStanding, b: DamageStanding): number {
  return (
    b.health - a.health ||
    (b.eliminatedRound ?? 0) - (a.eliminatedRound ?? 0) ||
    eliminationPhase(b) - eliminationPhase(a) ||
    b.score - a.score
  );
}

function evaluateDamage(health: number, rounds: readonly GoalRound[]): GoalProgress {
  const players = damageRoster(health, rounds[0]);
  for (const round of rounds) applyDamageRound(players, round);
  return rankDamage(players);
}

/** Advance once per archived round, keeping earlier snapshots and roster tie order intact. */
export function createDamageReplay(
  settings: MatchGoalSettings,
): (round: GoalRound) => GoalProgress {
  const health = settings.startingHealth ?? DEFAULT_STARTING_HEALTH;
  let players: DamageStanding[] | undefined;
  return (round) => {
    players ??= damageRoster(health, round);
    applyDamageRound(players, round);
    return rankDamage(players.map((player) => ({ ...player })));
  };
}

function damageRoster(health: number, first: GoalRound | undefined): DamageStanding[] {
  return (first?.entries ?? []).map(({ id }) => ({
    id,
    health,
    damage: 0,
    score: 0,
    rank: 1,
  }));
}

function rankDamage(players: DamageStanding[]): GoalProgress {
  players.sort(compareDamage);
  players.forEach((player, index) => {
    const previous = players[index - 1];
    player.rank = previous && compareDamage(previous, player) === 0 ? previous.rank : index + 1;
  });
  return {
    complete: players.length >= 2 && players.filter((player) => player.health > 0).length === 1,
    damage: players,
  };
}

export function rankForGoal<T extends StandingMetrics>(
  items: readonly T[],
  progress: GoalProgress,
): RankedStanding<T>[] {
  if (!progress.damage) return rankStandings(items);
  const remaining = new Map(items.map((item) => [item.id, item]));
  const ranked: RankedStanding<T>[] = [];
  for (const { id, rank } of progress.damage) {
    const item = remaining.get(id);
    if (item) ranked.push({ item, rank });
    remaining.delete(id);
  }
  // Practice players keep their ordinary scores, but never take a contest place.
  for (const { item } of rankStandings([...remaining.values()])) {
    ranked.push({ item, rank: progress.damage.length + 1 });
  }
  return ranked;
}
