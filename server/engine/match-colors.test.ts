import { expect, test } from 'bun:test';
import type { ParticipantColorId } from '../../shared/colors.ts';
import { makeRoom, makeTarget } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { buildMatchRecord } from './results.ts';
import type { RoomState } from './types.ts';
import { projectView } from './view.ts';

function join(state: RoomState, playerId: string, color: ParticipantColorId) {
  return reduce(state, {
    type: 'player_join',
    playerId,
    color,
    name: playerId,
    secret: playerId,
    isHost: playerId === 'h',
  }).state;
}

function startRound(state: RoomState) {
  const { matchId, gen, roundNumber } = state;
  const now = roundNumber * 110_000;
  state = reduce(
    state,
    {
      type: 'round_prepared',
      matchId,
      gen,
      roundNumber,
      target: makeTarget(roundNumber),
    },
    now,
  ).state;
  for (const playerId of Object.keys(state.loadingOrActive?.humanGuesses ?? {})) {
    state = reduce(state, { type: 'pano_loaded', playerId, roundNumber }, now + 100).state;
  }
  return reduce(state, { type: 'countdown_done', matchId, gen }, now + 10_000).state;
}

function firstRound(botCount: number) {
  let state = join(makeRoom(), 'h', 'p-1');
  for (let i = 0; i < botCount; i++)
    state = reduce(state, { type: 'add_bot', playerId: 'h' }).state;
  state = join(state, 'guest', 'p-2');
  const confirmedReaders = { gen: state.gen, playerIds: ['guest'] };
  const loading = reduce(state, { type: 'start_match', playerId: 'h', confirmedReaders }, 109_000);
  return startRound(loading.state);
}

function score(state: RoomState) {
  const { matchId, gen, roundNumber } = state;
  return reduce(
    state,
    { type: 'deadline_tick', matchId, gen, kind: 'round' },
    roundNumber * 110_000 + 101_000,
  ).state;
}

function advance(state: RoomState) {
  const { roundNumber } = state;
  return reduce(
    state,
    { type: 'next_round', playerId: 'h', roundNumber, force: true },
    roundNumber * 110_000 + 102_000,
  ).state;
}

function leave(state: RoomState, playerId = 'guest') {
  return reduce(state, { type: 'player_disconnect', playerId, explicitLeave: true }).state;
}

function colors(entries: readonly { id: string; color: ParticipantColorId }[]) {
  return Object.fromEntries(entries.map(({ id, color }) => [id, color]));
}

test('a collision, late spectators and a scored departure keep one palette through replay and storage', () => {
  const round = firstRound(1);
  const bot = round.settings.bots[0];
  if (!bot) throw new Error('missing bot');
  expect(bot.color).toBe('p-2');
  const watching = join(round, 'late', 'p-3');
  const active = projectView(watching, 'late');
  expect(active.viewerIsSpectator).toBe(true);
  expect(active.bots[0]?.color).toBe('p-3');
  expect(active.players.find((p) => p.id === 'late')).toMatchObject({
    color: 'p-4',
    preferredColor: 'p-3',
  });

  const first = join(leave(score(watching)), 'replacement', 'p-2');
  const results = projectView(first, 'h');
  const original = { h: 'p-1', guest: 'p-2', [bot.id]: 'p-3' } as const;
  const expected = { ...original, late: 'p-4', replacement: 'p-5' } as const;
  expect(colors(results.results?.entries ?? [])).toEqual(original);
  expect(colors([...results.players, ...results.bots])).toEqual(expected);

  const second = score(startRound(advance(first)));
  const current = { h: 'p-1', [bot.id]: 'p-3', late: 'p-4', replacement: 'p-5' } as const;
  expect(colors(second.results?.entries ?? [])).toEqual(current);
  const finished = advance(second);
  const view = projectView(finished, 'h');
  expect(colors([...view.players, ...view.bots])).toEqual(expected);
  expect(colors(view.final?.standings ?? [])).toEqual(expected);
  expect(view.final?.rounds.map((r) => colors(r.entries))).toEqual([original, current]);
  expect(colors(buildMatchRecord(finished, 323_000).participants)).toEqual(expected);
  expect(finished.settings.bots[0]?.color).toBe('p-2');
  expect(finished.players.late?.color).toBe('p-3');
  expect(finished.players.replacement?.color).toBe('p-2');

  const lobby = reduce(finished, { type: 'play_again', playerId: 'h', gen: finished.gen }).state;
  expect(projectView(lobby, 'late').bots[0]?.color).toBe('p-3');
});

test('a full second round reuses only the departed guest’s color', () => {
  const waiting = join(leave(firstRound(10)), 'new', 'p-12');
  expect(colors(projectView(waiting, 'new').players).new).toBe('p-2');
  const first = score(waiting);
  const bot = first.settings.bots[0];
  if (!bot) throw new Error('missing bot');
  const before = colors(first.results?.entries ?? []);
  expect(before[bot.id]).toBe('p-12');
  const second = score(startRound(advance(first)));
  const after = colors(second.results?.entries ?? []);
  expect(new Set(Object.values(after)).size).toBe(12);
  expect(after.new).toBe(before.guest);
  expect(after[bot.id]).toBe(before[bot.id]);
  expect(after.guest).toBeUndefined();
  expect(colors(buildMatchRecord(second, 323_000).participants)).toEqual({ ...before, new: 'p-2' });
});

test('ending before a newcomer scores keeps the same color in the record and final', () => {
  const loading = advance(join(score(firstRound(1)), 'late', 'p-3'));
  expect(colors(projectView(loading, 'h').players).late).toBe('p-4');
  const ended = reduce(loading, { type: 'end_match', playerId: 'h' }, 213_000);
  const archive = ended.effects.find((effect) => effect.type === 'append_match_record');
  if (!archive) throw new Error('missing match record');
  const standingColors = colors(projectView(ended.state, 'h').final?.standings ?? []);
  expect(standingColors.late).toBe('p-4');
  expect(colors(buildMatchRecord(archive.match, archive.endedAt).participants)).toEqual(
    standingColors,
  );

  const watching = join(ended.state, 'spectator', 'p-4');
  const final = projectView(watching, 'spectator');
  expect(final.viewerIsSpectator).toBe(true);
  expect(colors(final.players).spectator).toBe('p-5');
  expect(colors(final.final?.standings ?? [])).toEqual(standingColors);

  const lobby = reduce(watching, { type: 'play_again', playerId: 'h', gen: watching.gen }).state;
  expect(colors(projectView(lobby, 'h').players).spectator).toBe('p-4');
  expect(colors(projectView(lobby, 'late').final?.standings ?? [])).toEqual(standingColors);

  const updated = reduce(watching, {
    type: 'update_profile',
    playerId: 'late',
    nick: 'late',
    color: 'p-6',
  }).state;
  expect(updated.players.late?.color).toBe('p-6');
  expect(colors(projectView(updated, 'late').final?.standings ?? [])).toEqual(standingColors);
  const reopened = reduce(updated, { type: 'play_again', playerId: 'h', gen: updated.gen }).state;
  expect(colors(projectView(reopened, 'h').players).late).toBe('p-6');
  expect(colors(projectView(reopened, 'late').final?.standings ?? [])).toEqual(standingColors);
});

test('a newcomer who leaves before scoring retains the assigned color in every final', () => {
  const loading = advance(join(score(firstRound(1)), 'late', 'p-3'));
  const departed = leave(loading, 'late');
  const before = projectView(departed, 'h');
  const expected = colors([...before.players, ...before.bots]);
  expect(expected.late).toBe('p-4');
  const ended = reduce(departed, { type: 'end_match', playerId: 'h' }, 213_000);
  const archive = ended.effects.find((effect) => effect.type === 'append_match_record');
  if (!archive) throw new Error('missing match record');
  expect(colors(buildMatchRecord(archive.match, archive.endedAt).participants)).toEqual(expected);
  expect(ended.state.players.late?.color).toBe('p-3');
  expect(colors(projectView(ended.state, 'h').final?.standings ?? [])).toEqual(expected);

  const watching = join(ended.state, 'spectator', 'p-4');
  const final = projectView(watching, 'spectator');
  expect(colors(final.players).spectator).toBe('p-5');
  expect(colors(final.final?.standings ?? [])).toEqual(expected);
  const lobby = reduce(watching, { type: 'play_again', playerId: 'h', gen: watching.gen }).state;
  expect(lobby.players.late).toBeUndefined();
  expect(colors(projectView(lobby, 'guest').final?.standings ?? [])).toEqual(expected);
});
