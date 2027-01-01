import { expect, test } from 'bun:test';
import { PARTICIPANT_COLOR_IDS, type ParticipantColorId } from '../../shared/colors.ts';
import { MAX_BOTS, MAX_HUMANS, MAX_PARTICIPANTS, MAX_SAVED_BOTS } from '../../shared/protocol.ts';
import { settingsFileSchema } from '../../shared/storage-schemas.ts';
import { makeRoom, makeTarget } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { computeFinalRankings } from './results.ts';
import { computeLobbySummary } from './seats.ts';
import type { RoomState } from './types.ts';
import { projectView } from './view.ts';

const start = { type: 'start_match', playerId: 'h' } as const;
const add = { type: 'add_bot', playerId: 'h' } as const;

function join(state: RoomState, id: string, color: ParticipantColorId = 'p-1') {
  return reduce(state, {
    type: 'player_join',
    playerId: id,
    name: id,
    secret: id,
    isHost: id === 'h',
    color,
  }).state;
}

function lobby(humans: number, bots: number) {
  let state = join(makeRoom(), 'h');
  for (let i = 1; i < humans; i++) state = join(state, `g${i}`);
  for (let i = 0; i < bots; i++) state = reduce(state, add).state;
  return state;
}

function toggle(state: RoomState, index: number, enabled: boolean) {
  const slot = state.settings.bots[index];
  if (!slot) throw new Error('missing slot');
  return reduce(state, { type: 'update_bot', playerId: 'h', botId: slot.id, patch: { enabled } });
}

function playingPalette(state: RoomState) {
  const view = projectView(state, 'h');
  return [
    ...view.players.map((player) => player.color),
    ...view.bots.filter((bot) => bot.enabled).map((bot) => bot.color),
  ];
}

test('storage allows twelve saved bots independently of playing seats', () => {
  expect([MAX_PARTICIPANTS, MAX_HUMANS, MAX_BOTS, MAX_SAVED_BOTS]).toEqual([12, 8, 11, 12]);
  expect(PARTICIPANT_COLOR_IDS).toHaveLength(MAX_PARTICIPANTS);
  const { settings } = lobby(1, 12);
  expect(settings.bots).toHaveLength(12);
  const saved = settingsFileSchema.parse(settings);
  expect(saved.bots.filter((bot) => bot.enabled)).toHaveLength(11);
  expect(saved.bots[11]?.enabled).toBe(false);
  const extra = { ...saved.bots[0], id: 'extra', enabled: false };
  expect(settingsFileSchema.safeParse({ ...saved, bots: [...saved.bots, extra] }).success).toBe(
    false,
  );
  const restored = join(makeRoom({ settings: saved }), 'h');
  expect(reduce(restored, start).ack).toBe('ok');
  const overfull = settingsFileSchema.parse({
    ...saved,
    bots: saved.bots.map((bot) => ({ ...bot, enabled: true })),
  });
  const blocked = join(makeRoom({ settings: overfull }), 'h');
  expect(reduce(blocked, start).ack).toBe('invalid');
  expect(reduce(toggle(blocked, 11, false).state, start).ack).toBe('ok');
});

test('human priority keeps selected bots, blocks the real start, and counts disconnected seats', () => {
  const full = lobby(1, 11);
  const over = join(full, 'guest', 'p-2');
  expect(over.settings.bots).toEqual(full.settings.bots);
  expect(projectView(over, 'h').startBlockedReasons).toEqual([
    'A match can have at most 12 participants. Disable 1 AI opponent.',
  ]);
  expect(reduce(over, start)).toEqual({ state: over, ack: 'invalid', effects: [] });
  const disconnected = reduce(over, { type: 'player_disconnect', playerId: 'guest' }).state;
  expect(reduce(disconnected, start).ack).toBe('invalid');
  const fixed = toggle(disconnected, 10, false).state;
  expect(toggle(fixed, 10, true)).toEqual({ state: fixed, ack: 'invalid', effects: [] });
  expect(projectView(fixed, 'h').startBlockedReasons).toEqual([]);
  expect(new Set(playingPalette(fixed)).size).toBe(12);
  expect(reduce(fixed, start).ack).toBe('ok');
  const left = reduce(disconnected, {
    type: 'player_disconnect',
    playerId: 'guest',
    explicitLeave: true,
  }).state;
  expect(reduce(left, start).ack).toBe('ok');
});

test('eight humans leave four playing slots: add and copy stay off and can swap in', () => {
  const full = lobby(8, 4);
  const appended = reduce(full, add);
  expect(appended.ack).toBe('ok');
  expect(appended.state.settings.bots[4]?.enabled).toBe(false);
  const source = full.settings.bots[0];
  if (!source) throw new Error('missing source');
  const copied = reduce(appended.state, { type: 'copy_bot', playerId: 'h', botId: source.id });
  expect(copied.ack).toBe('ok');
  expect(copied.state.settings.bots[5]?.enabled).toBe(false);
  expect(toggle(copied.state, 5, true).ack).toBe('invalid');
  const freed = toggle(copied.state, 0, false).state;
  expect(computeLobbySummary(freed).usedColors).toHaveLength(11);
  const swapped = toggle(freed, 5, true);
  expect(swapped.ack).toBe('ok');
  expect(new Set(playingPalette(swapped.state)).size).toBe(12);
  const result = reduce(swapped.state, {
    ...start,
    confirmedReaders: { gen: swapped.state.gen, playerIds: swapped.state.playerOrder.slice(1) },
  });
  expect(result.ack).toBe('ok');
  expect(Object.keys(result.state.loadingOrActive?.bots ?? {})).toHaveLength(4);
});

test('human and bot preferences survive collisions, toggling, and the return of a color', () => {
  const original = lobby(1, 2);
  const guest = join(original, 'guest', 'p-2');
  const duplicate = join(guest, 'other', 'p-2');
  const view = projectView(duplicate, 'h');
  expect(view.players[1]?.color).toBe('p-2');
  expect(view.players[2]?.preferredColor).toBe('p-2');
  expect(new Set(playingPalette(duplicate)).size).toBe(5);
  expect(duplicate.players.other?.color).toBe('p-2');
  expect(duplicate.settings.bots[0]?.color).toBe('p-2');
  expect(projectView(guest, 'h').bots[1]?.color).toBe('p-3');
  const off = toggle(guest, 0, false).state;
  expect(projectView(off, 'h').bots[0]?.color).toBe('p-2');
  expect(projectView(off, 'h').bots[0]?.preferredColor).toBeUndefined();
  const on = toggle(off, 0, true).state;
  expect(projectView(on, 'h').bots[0]?.color).toBe('p-4');
  const bot = projectView(on, 'h').bots[0];
  if (!bot) throw new Error('missing bot');
  expect(bot.preferredColor).toBe('p-2');
  const saved = reduce(on, {
    type: 'update_bot',
    playerId: 'h',
    botId: bot.id,
    patch: { color: bot.color },
  }).state;
  expect(saved.settings.bots[0]?.color).toBe('p-4');
  expect(projectView(saved, 'h').bots[0]?.preferredColor).toBeUndefined();
  const left = reduce(on, {
    type: 'player_disconnect',
    playerId: 'guest',
    explicitLeave: true,
  }).state;
  expect(playingPalette(left)).toEqual(playingPalette(original));
});

test('a full palette stays unique through round start, scoring and rankings with duplicate saved colors', () => {
  const state = lobby(1, 12);
  for (const bot of state.settings.bots) bot.color = 'p-1';
  expect(new Set(playingPalette(state)).size).toBe(12);
  let round = reduce(state, start, 1000).state;
  expect(round.phase).toBe('ROUND_LOADING');
  if (!round.loadingOrActive) throw new Error('missing round');
  const bots = Object.values(round.loadingOrActive.bots);
  expect(bots).toHaveLength(11);
  expect(bots.map((bot) => bot.color)).toEqual(playingPalette(state).slice(1));
  const matchId = round.matchId;
  round = reduce(
    round,
    { type: 'round_prepared', matchId, gen: round.gen, roundNumber: 1, target: makeTarget() },
    1100,
  ).state;
  round = reduce(round, { type: 'pano_loaded', playerId: 'h', roundNumber: 1 }, 1200).state;
  round = reduce(round, { type: 'countdown_done', matchId, gen: round.gen }, 10_800).state;
  expect(round.phase).toBe('ROUND_ACTIVE');
  const scored = reduce(
    round,
    { type: 'deadline_tick', matchId, gen: round.gen, kind: 'round' },
    101_800,
  ).state;
  expect(new Set(scored.results?.entries.map((entry) => entry.color)).size).toBe(12);
  expect(new Set(computeFinalRankings(scored).map(({ item }) => item.color)).size).toBe(12);
  expect(scored.settings.bots.every((bot) => bot.color === 'p-1')).toBe(true);
});

function fullAutomaticMatch() {
  const state = lobby(2, 10);
  state.settings.pauseEveryRounds = 0;
  const confirmedReaders = { gen: state.gen, playerIds: ['g1'] };
  return reduce(state, { ...start, confirmedReaders }, 1000).state;
}

function secondAutomaticRound() {
  let state = fullAutomaticMatch();
  const { matchId, gen } = state;
  state = reduce(
    state,
    { type: 'round_prepared', matchId, gen, roundNumber: 1, target: makeTarget() },
    1100,
  ).state;
  for (const playerId of ['h', 'g1'])
    state = reduce(state, { type: 'pano_loaded', playerId, roundNumber: 1 }, 1200).state;
  state = reduce(state, { type: 'countdown_done', matchId, gen }, 10_800).state;
  state = reduce(
    state,
    { type: 'submit_guess', playerId: 'g1', roundNumber: 1, lat: 55.75, lng: 37.61 },
    11_000,
  ).state;
  state = reduce(state, { type: 'deadline_tick', matchId, gen, kind: 'round' }, 101_800).state;
  return reduce(state, { type: 'deadline_tick', matchId, gen: state.gen, kind: 'results' }, 106_800)
    .state;
}

test('an automatic replacement wakes an empty full round without displacing a reconnect or earlier scores', () => {
  let state = secondAutomaticRound();
  const { matchId, gen, roundNumber } = state;
  expect(roundNumber).toBe(2);
  const first = state.playedRounds[0]?.entriesByParticipant.g1;
  expect(first?.roundScore).toBeGreaterThan(0);
  state = reduce(state, { type: 'player_disconnect', playerId: 'g1', explicitLeave: true }).state;
  state = reduce(state, { type: 'player_disconnect', playerId: 'h' }).state;
  const prepared = reduce(state, {
    type: 'round_prepared',
    matchId,
    gen,
    roundNumber,
    target: makeTarget(2),
  });
  expect(prepared.effects).toEqual([]);
  state = join(prepared.state, 'new');
  expect(state.players.new?.isSpectator).toBe(false);
  expect(state.players.g1?.isSpectator).toBe(true);
  expect(Object.keys(state.loadingOrActive?.humanGuesses ?? {})).toEqual(['h', 'new']);
  const ready = reduce(state, { type: 'pano_loaded', playerId: 'new', roundNumber });
  const timer = ready.effects.find((effect) => effect.type === 'schedule_countdown');
  if (!timer) throw new Error('The replacement must restart the countdown without the host');
  state = reduce(ready.state, { type: 'player_reconnect', playerId: 'h', isHost: true }).state;
  state = reduce(state, { type: 'pano_loaded', playerId: 'h', roundNumber }).state;
  state = reduce(state, { type: 'countdown_done', matchId, gen }, timer.atMs).state;
  expect(state.phase).toBe('ROUND_ACTIVE');
  const scored = reduce(
    state,
    { type: 'deadline_tick', matchId, gen, kind: 'round' },
    timer.atMs + 90_000,
  ).state;
  const entries = scored.results?.entries ?? [];
  expect(entries).toHaveLength(12);
  expect(new Set(entries.map((entry) => entry.color)).size).toBe(12);
  expect(
    entries
      .filter((entry) => !entry.isAi)
      .map((entry) => entry.id)
      .sort(),
  ).toEqual(['h', 'new']);
  expect(scored.playedRounds[0]?.entriesByParticipant.g1).toEqual(first);
  expect(scored.playedRounds[1]?.entriesByParticipant.g1).toBeUndefined();
  const departed = computeFinalRankings(scored).find(({ item }) => item.id === 'g1');
  expect(departed?.item.totalScore).toBe(first?.roundScore);
});

test('temporary disconnects reserve every full-round slot until a guest explicitly leaves', () => {
  let state = fullAutomaticMatch();
  for (const playerId of ['h', 'g1'])
    state = reduce(state, { type: 'player_disconnect', playerId }).state;
  state = join(state, 'new');
  expect(state.players.new?.isSpectator).toBe(true);
  expect(Object.keys(state.loadingOrActive?.humanGuesses ?? {})).toEqual(['h', 'g1']);
  state = reduce(state, { type: 'player_disconnect', playerId: 'g1', explicitLeave: true }).state;
  expect(state.players.new?.isSpectator).toBe(false);
  expect(Object.keys(state.loadingOrActive?.humanGuesses ?? {})).toEqual(['h', 'new']);
});
