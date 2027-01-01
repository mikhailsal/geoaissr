import { expect, test } from 'bun:test';
import type { RoundResultEntryView } from '../../shared/protocol.ts';
import { matchRecordSchema } from '../../shared/storage-schemas.ts';
import { makeRoom, makeSettings, makeTarget } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { buildMatchRecord } from './results.ts';
import { computeLobbySummary } from './seats.ts';
import type { RoomState, RoundArchiveRecord } from './types.ts';
import { projectView } from './view.ts';

function lobby(): RoomState {
  const settings = makeSettings({
    winCondition: 'damage',
    startingHealth: 100,
    pauseEveryRounds: 2,
  });
  return reduce(
    makeRoom({ settings }),
    {
      type: 'player_join',
      playerId: 'h',
      secret: 'private-seat-key',
      name: 'Host',
      color: 'p-1',
      isHost: true,
    },
    100,
  ).state;
}

test('damage requires a second seat; an enabled bot counts and both start with named full HP', () => {
  const room = lobby();
  const start = { type: 'start_match', playerId: 'h' } as const;
  expect(computeLobbySummary(room)).toMatchObject({ winCondition: 'damage', startingHealth: 100 });
  expect(projectView(room, 'h').startBlockedReasons.join(' ')).toContain('two participants');
  expect(reduce(room, start, 110).ack).toBe('invalid');
  const duo = reduce(room, { type: 'add_bot', playerId: 'h' }, 120).state;
  const bots = duo.settings.bots.map((bot) => ({ ...bot, enabled: false }));
  const disabled = { ...duo, settings: { ...duo.settings, bots } };
  expect(reduce(disabled, start, 130).ack).toBe('invalid');
  const loading = reduce(duo, start, 140).state;
  const view = projectView(loading, 'h');
  expect(view.phase).toBe('ROUND_LOADING');
  const bot = view.bots[0];
  if (!bot) throw new Error('Expected a bot');
  expect(view.damage).toHaveLength(2);
  expect(view.damage?.map((row) => row.id).sort()).toEqual(['h', bot.id].sort());
  for (const row of view.damage ?? []) {
    expect(row).toMatchObject({ health: 100, score: 0, damage: 0, rank: 1 });
  }
  const final = projectView({ ...loading, phase: 'FINAL', loadingOrActive: null }, 'h').final;
  expect(final?.completed).toBe(false);
  expect(final?.standings.map((row) => row.name).sort()).toEqual(['Host', bot.name].sort());
  expect(JSON.stringify(view)).not.toContain('private-seat-key');
});

function scoredRound(roundNumber: number, scores: Record<string, number>): RoundArchiveRecord {
  const entriesByParticipant: Record<string, RoundResultEntryView> = {};
  for (const [id, roundScore] of Object.entries(scores)) {
    entriesByParticipant[id] = {
      id,
      name: id,
      roundScore,
      totalScore: roundScore,
      lat: 1,
      lng: 2,
      distanceKm: 10,
      rank: 1,
      wins6h: 0,
      color: 'p-1',
      isAi: false,
      thumbs: [],
    };
  }
  return {
    roundNumber,
    target: makeTarget(roundNumber),
    entriesByParticipant,
    humanWaitMs: null,
    botTelemetry: [],
    humansMeanScore: 0,
    aiMeanScore: 0,
  };
}

function results(): RoomState {
  const last = scoredRound(4, { h: 0, b: 100, c: 3000, late: 4000 });
  return {
    ...lobby(),
    phase: 'ROUND_RESULTS',
    roundNumber: 4,
    damageIds: ['h', 'b', 'c'],
    playedRounds: [
      scoredRound(1, { h: 100, b: 90, c: 0 }),
      scoredRound(2, { h: 50, b: 50, c: 3000, late: 4000 }),
      scoredRound(3, { h: 0, b: 40, c: 3000, late: 4000 }),
      last,
    ],
    results: {
      roundNumber: 4,
      target: last.target,
      entries: Object.values(last.entriesByParticipant),
      completion: { finishedAt: 5000, confirmedIds: [] },
      readyIds: [],
      humanVsAi: { visible: false, humansRound: 0, aiRound: 0, humansTotal: 0, aiTotal: 0 },
    },
  };
}

test('block points include practice seats, but previous and current places use full HP prefixes', () => {
  const state = results();
  const view = projectView(state, 'h');
  expect(view.goalReached).toBe(true);
  expect(view.results?.matchStandings?.map((row) => row.id)).toEqual(['b', 'h', 'c', 'late']);
  const block = view.results?.block?.standings;
  expect(block?.map((row) => row.id)).toEqual(['late', 'c', 'b', 'h']);
  expect(block?.map((row) => row.blockScore)).toEqual([8000, 6000, 140, 0]);
  expect(block?.map((row) => row.previousRank)).toEqual([4, 3, 2, 1]);
  expect(block?.map((row) => row.overallRank)).toEqual([4, 3, 1, 2]);
  const hidden = projectView(
    { ...state, settings: { ...state.settings, showMatchStandings: false } },
    'h',
  );
  expect(hidden.results?.matchStandings).toBeUndefined();
  expect(hidden.results?.block?.standings).toBeUndefined();
  expect(hidden.damage).toEqual(view.damage);
});

test('hidden damage standings send only roster-ordered HP, losses and KOs until the final', () => {
  const state = results();
  const visible = projectView(state, 'h');
  expect(visible.results?.matchStandings?.find((row) => row.id === 'c')).toMatchObject({
    totalScore: 9000,
    contestScore: 0,
  });
  state.settings = { ...state.settings, showMatchStandings: false };
  for (const phase of ['ROUND_LOADING', 'ROUND_ACTIVE'] as const) {
    const live = { ...state, phase, results: null, playedRounds: state.playedRounds.slice(0, 3) };
    const wire: unknown = JSON.parse(JSON.stringify(projectView(live, 'guest').damage));
    expect(wire).toEqual([
      { id: 'h', health: 60, damage: 40 },
      { id: 'b', health: 90, damage: 0 },
      { id: 'c', health: 0, damage: 0, eliminatedRound: 1 },
    ]);
  }
  const hidden = projectView(state, 'h');
  const wire: unknown = JSON.parse(JSON.stringify(hidden.damage));
  expect(wire).toEqual([
    { id: 'h', health: 0, damage: 60, eliminatedRound: 4 },
    { id: 'b', health: 90, damage: 0 },
    { id: 'c', health: 0, damage: 0, eliminatedRound: 1 },
  ]);
  const final = projectView({ ...state, phase: 'FINAL', results: null }, 'h');
  expect(final.damage).toEqual(final.final?.damage);
  expect(final.final?.damage?.[0]).toMatchObject({ id: 'b', rank: 1, score: 280 });
});

test('damage ranks and frozen contest points survive archiving and viewing a previous final', () => {
  const state: RoomState = { ...results(), phase: 'FINAL', results: null };
  const view = projectView(state, 'h');
  const archive = matchRecordSchema.parse(buildMatchRecord(state, 6000));
  expect(archive).toMatchObject({
    winCondition: 'damage',
    completed: true,
    plannedRounds: 4,
    playedRounds: 4,
  });
  expect(archive.damage).toEqual(view.final?.damage);
  expect(archive.damage).toHaveLength(3);
  expect(archive.damage?.[0]).toMatchObject({ id: 'b', rank: 1, health: 90 });
  expect(archive.damage?.[2]).toMatchObject({ id: 'c', rank: 3, eliminatedRound: 1, score: 0 });
  expect(archive.participants.map(({ id, rank, totalScore }) => [id, rank, totalScore])).toEqual([
    ['b', 1, 280],
    ['h', 2, 150],
    ['c', 3, 9000],
    ['late', 4, 12000],
  ]);
  const room = lobby();
  const reader = room.players.h;
  if (!reader) throw new Error('Expected the host seat');
  const previous = projectView(
    {
      ...room,
      settings: makeSettings(),
      previousFinal: state,
      players: { h: { ...reader, finalViewerId: 'h' } },
    },
    'h',
  );
  expect(previous.winCondition).toBe('damage');
  expect(previous.damage).toEqual(archive.damage);
  expect(previous.final).toEqual(view.final);
});

test('a tied score needs another round and quota, regardless of dormant rounds count', () => {
  const state = results();
  state.settings = makeSettings({ winCondition: 'score', scoreTarget: 100, rounds: 1 });
  state.playedRounds = [scoredRound(1, { h: 120, b: 120 })];
  state.roundNumber = 1;
  state.quotaSummary = { ...state.quotaSummary, sufficient: false, exceedsMessage: 'Limit' };
  const view = projectView(state, 'h');
  expect(view).toMatchObject({ scoreTarget: 100, goalReached: false, quotaWarning: 'Limit' });
  expect(view.damage).toBeUndefined();
  expect(buildMatchRecord(state, 6000).completed).toBe(false);
  state.playedRounds.push(scoredRound(2, { h: 10, b: 0 }));
  state.roundNumber = 2;
  expect(projectView(state, 'h').goalReached).toBe(true);
  expect(projectView(state, 'h').quotaWarning).toBeUndefined();
  expect(buildMatchRecord(state, 7000)).toMatchObject({
    completed: true,
    plannedRounds: 2,
    playedRounds: 2,
  });
});
