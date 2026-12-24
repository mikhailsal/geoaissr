import { expect, test } from 'bun:test';
import { matchRecordSchema, type MatchRecord } from '../../shared/storage-schemas.ts';
import { computeWins6h } from '../engine/wins.ts';
import { matchOutcome } from './match-outcome.ts';
import { checkValue } from './preflight-schemas.ts';
import { getStatisticsMatch, getStatisticsOverview } from './statistics.ts';
import { player, record, viewer, type Participant } from './statistics-fixtures.ts';
import { matchKey, sharedMatches, subjectKey } from './statistics-sample.ts';

function replay(winner: 'live' | 'ai' | 'past' = 'past'): MatchRecord {
  const past: Participant = { ...player('past', '', viewer.nick), isGhost: true };
  delete past.profileId;
  const late: Participant = {
    ...past,
    id: 'late',
    totalScore: 0,
    answeredRounds: 0,
    totalDistanceKm: 0,
  };
  const bot: Participant = { ...player('ai', '', 'Модель'), isAi: true };
  delete bot.profileId;
  const seats = [player('live', viewer.profileId, viewer.nick), past, late, bot];
  for (const seat of seats) {
    seat.rank = seat.id === winner ? 1 : 2;
    if (seat.rank === 1) seat.totalScore = 5000;
  }
  const game = record('12', seats);
  game.ghostMode = true;
  for (const answer of game.rounds[0]?.answers ?? []) {
    if (answer.id === winner) answer.roundScore = 5000;
    if (answer.id === 'past') answer.ghost = { status: 'hit', camera: { mode: 'stationary' } };
    if (answer.id === 'late') {
      answer.ghost = { status: 'miss' };
      answer.lat = answer.lng = answer.distanceKm = null;
      answer.roundScore = 0;
      delete answer.correctCountry;
    }
  }
  return game;
}

function restart(game: MatchRecord) {
  const raw: unknown = JSON.parse(JSON.stringify(game));
  expect(checkValue('matches', raw)).toBe(true);
  return matchRecordSchema.parse(raw);
}

test('after restart only the live self and real AI have a sample; ghosts cannot grant history access', () => {
  const game = restart(replay());
  const records = [game];
  const id = matchKey(game);
  const summary = getStatisticsOverview(records, viewer, 'self', 0, { includeMatchMetrics: true });
  expect(summary?.players.map((p) => [p.name, p.games])).toEqual([
    [viewer.nick, 1],
    ['Модель', 1],
  ]);
  expect(summary?.matches).toHaveLength(1);
  expect(summary?.matches[0]?.ghostMode).toBe(true);
  expect(summary?.metrics.rounds).toBe(1);
  const bot = summary?.players.find((p) => p.isAi);
  if (!bot) throw new Error('Missing AI');
  expect(getStatisticsOverview(records, viewer, bot.id, 0)?.metrics.rounds).toBe(1);
  expect(summary?.comparisons?.map((row) => row.opponentId).sort()).toEqual(
    [bot.id, 'all', 'bots'].sort(),
  );
  for (const seat of game.participants.filter((p) => p.isGhost)) {
    expect(getStatisticsOverview(records, viewer, subjectKey(seat), 0)).toBeNull();
    expect(getStatisticsMatch(records, seat.id, id)).toBeNull();
  }
  expect(getStatisticsMatch(records, 'source', id)).toBeNull();
  const detail = getStatisticsMatch(records, viewer.profileId, id, {}, undefined, () => {
    throw new Error('No profile behind the winning replay seat');
  });
  expect(detail?.participants.filter((p) => p.isGhost)).toHaveLength(2);
  const answers = detail?.rounds[0]?.answers;
  expect(answers?.find((a) => a.id === 'past')?.ghost).toEqual({
    status: 'hit',
    camera: { mode: 'stationary' },
  });
  expect(answers?.find((a) => a.id === 'late')).toMatchObject({
    lat: null,
    lng: null,
    distanceKm: null,
    roundScore: 0,
    ghost: { status: 'miss' },
  });
  expect(JSON.stringify(detail)).not.toContain('profileId');
  expect(JSON.stringify(detail)).not.toContain('previous');
});

test('a former peer shares only the earlier live game, never the later replay', () => {
  const live = record('10', [
    player('old', viewer.profileId),
    player('former', 'source', viewer.nick),
  ]);
  const game = restart(replay());
  const records = [live, game];
  const peer = { ...viewer, profileId: 'source' };
  const summary = getStatisticsOverview(records, peer, 'self', 0);
  expect(summary?.metrics.rounds).toBe(1);
  expect(summary?.matches.map((m) => m.id)).toEqual([matchKey(live)]);
  expect(getStatisticsMatch(records, peer.profileId, matchKey(game))).toBeNull();
  expect(getStatisticsOverview(records, viewer, 'self', 0)?.modes).toHaveLength(2);
  expect(
    getStatisticsOverview(records, viewer, subjectKey(player('former', 'source')), 0)?.matches.map(
      (m) => m.id,
    ),
  ).toEqual([matchKey(live)]);
});

test('no match, win or recent win even for live and AI winners; ordinary victories survive', () => {
  const live = record('10', [
    player('old', viewer.profileId),
    { ...player('peer', 'source'), rank: 2 },
  ]);
  const options = { includeWinTable: true };
  const ordinary = getStatisticsOverview([live], viewer, 'self', 0, options);
  expect(ordinary?.winTable?.find((row) => row.isSelf)).toMatchObject({ games: 1, wins: 1 });
  for (const winner of ['live', 'past', 'ai'] as const) {
    const game = restart(replay(winner));
    const records = [live, game];
    expect(matchOutcome(game)).toMatchObject({ competitive: false, winner: undefined });
    const summary = getStatisticsOverview(records, viewer, 'self', 0, options);
    expect(summary?.winTable).toEqual(ordinary?.winTable);
    expect(summary?.winBreakdown).toEqual(ordinary?.winBreakdown);
    const wins = computeWins6h(records, Date.parse(game.endedAt), {});
    expect({ ...wins.byProfileId }).toEqual({ [viewer.profileId]: 1 });
    expect({ ...wins.byBotId }).toEqual({});
  }
});

test('reject records that could restore a missed marker or identify a replay seat', () => {
  const game = replay();
  const ghost = game.participants.find((row) => row.isGhost);
  const miss = game.rounds[0]?.answers?.find((answer) => answer.id === 'late');
  if (!ghost || !miss) throw new Error('Missing synthetic replay');
  ghost.profileId = 'source';
  expect(sharedMatches([game], 'source')).toHaveLength(0);
  expect(matchRecordSchema.safeParse(game).success).toBe(false);
  delete ghost.profileId;
  miss.lat = 47;
  expect(matchRecordSchema.safeParse(game).success).toBe(false);
  miss.lat = null;
  delete game.ghostMode;
  expect(matchRecordSchema.safeParse(game).success).toBe(false);
});
