import { expect, test } from 'bun:test';
import { lobbySettingsPatchSchema } from '../../shared/lobby-messages.ts';
import {
  createDefaultSettings,
  MAX_MATCH_ROUNDS,
  settingsFileSchema,
} from '../../shared/storage-schemas.ts';
import type { BotAccounting } from '../../shared/bot-results.ts';
import type { QuotaSummaryView } from '../../shared/protocol.ts';
import { buildQuotaMetric } from '../storage/quota.ts';
import { reduce } from './reduce.ts';
import { createInitialRoomState, type BotGuessData, type RoomState } from './types.ts';
import { projectFinalBotCard, projectView } from './view.ts';

const TARGET = {
  panoId: 'transparency-pano',
  lat: 48.85,
  lng: 2.35,
  countryId: '250',
  countryNameRu: 'Франция',
  map: 'standard' as const,
  region: 'world' as const,
  fakeSceneIndex: 0,
};
const USAGE = { inputTokens: 440, outputTokens: 20, cachedInputTokens: 70, totalTokens: 460 };

function present<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Required fixture value is absent');
  return value;
}

function quota(): QuotaSummaryView {
  return {
    metrics: {
      static: buildQuotaMetric(0, 8000),
      pano: buildQuotaMetric(0, 4000),
      map: buildQuotaMetric(0, 8000),
    },
    staticUsed: 0,
    staticCeiling: 8000,
    staticWorstCase: 20,
    panoUsed: 0,
    panoCeiling: 4000,
    panoWorstCase: 4,
    mapUsed: 0,
    mapCeiling: 8000,
    mapWorstCase: 4,
    needsResetConfirm: false,
    sufficient: true,
  };
}

function lobbyRoom(pauseEveryRounds = 1, rounds = 2): RoomState {
  let state = createInitialRoomState({
    matchId: 'transparency-match',
    fakeMode: true,
    settings: { ...createDefaultSettings(), rounds, pauseEveryRounds },
    quotaSummary: quota(),
    tunnel: { mode: 'local', status: 'local', inviteUrl: null, changedSinceStart: false },
    availableHarnesses: [
      { id: 'claude', available: true, readsOwnerFiles: false, models: ['haiku'] },
    ],
  });
  state = reduce(
    state,
    {
      type: 'player_join',
      playerId: 'host',
      secret: 'h',
      name: 'Хост',
      color: 'p-1',
      isHost: true,
    },
    100,
  ).state;
  state = reduce(
    state,
    {
      type: 'player_join',
      playerId: 'guest',
      secret: 'g',
      name: 'Гость',
      color: 'p-2',
      isHost: false,
    },
    101,
  ).state;
  return reduce(state, { type: 'add_bot', playerId: 'host' }, 102).state;
}

function loadingRoom(pauseEveryRounds: number, rounds: number): RoomState {
  let state = lobbyRoom(pauseEveryRounds, rounds);
  state = reduce(state, { type: 'lobby_ready', playerId: 'guest', gen: state.gen }, 1000).state;
  state = reduce(state, { type: 'start_match', playerId: 'host' }, 1000).state;
  state = reduce(
    state,
    {
      type: 'round_prepared',
      matchId: state.matchId,
      gen: state.gen,
      roundNumber: 1,
      target: TARGET,
    },
    1100,
  ).state;
  state = reduce(state, { type: 'pano_loaded', playerId: 'host', roundNumber: 1 }, 1200).state;
  state = reduce(state, { type: 'pano_loaded', playerId: 'guest', roundNumber: 1 }, 1201).state;
  return state;
}

function activeRoom(pauseEveryRounds = 1, rounds = 2): RoomState {
  const state = loadingRoom(pauseEveryRounds, rounds);
  return reduce(state, { type: 'countdown_done', matchId: state.matchId, gen: state.gen }, 4201)
    .state;
}

function botId(state: RoomState): string {
  return present(state.settings.bots[0]).id;
}

function guess(state: RoomState, value: BotGuessData, finalized = false): RoomState {
  return reduce(
    state,
    {
      type: 'bot_guess_recorded',
      matchId: state.matchId,
      gen: state.gen,
      roundNumber: state.roundNumber,
      botId: botId(state),
      guess: value,
      finalized,
    },
    5000,
  ).state;
}

function finish(state: RoomState): RoomState {
  return reduce(
    state,
    { type: 'deadline_tick', matchId: state.matchId, gen: state.gen, kind: 'round' },
    150_000,
  ).state;
}

function accounting(
  state: RoomState,
  fields: BotAccounting,
  gen = state.gen,
  roundNumber = state.roundNumber,
): RoomState {
  return reduce(state, {
    type: 'bot_accounting',
    matchId: state.matchId,
    gen,
    roundNumber,
    botId: botId(state),
    accounting: fields,
  }).state;
}

function botResult(state: RoomState) {
  return present(present(state.results).entries.find((entry) => entry.isAi));
}

// protects=latest draft survives a full paid-step budget and scores at the deadline; fails_when=draft ends thinking or an older checkpoint is scored; no_claim=does not exercise CLI generation of a draft
test('draft checkpoints remain active and the latest draft is scored on timeout', () => {
  let state = activeRoom();
  state = guess(state, { lat: 0, lng: 0, explanation: 'early' });
  const latest = {
    lat: TARGET.lat,
    lng: TARGET.lng,
    explanation: '',
    summary: 'Париж',
  };
  state = guess(state, latest);
  state = reduce(state, {
    type: 'bot_turns_updated',
    matchId: state.matchId,
    gen: state.gen,
    roundNumber: 1,
    botId: botId(state),
    turnsUsed: present(state.settings.bots[0]).moveLimit,
  }).state;
  expect(state.phase).toBe('ROUND_ACTIVE');
  expect(present(present(state.loadingOrActive).bots[botId(state)]).status).toBe('thinking');
  const entry = botResult(finish(state));
  expect(entry.roundScore).toBe(5000);
  expect(entry.usedDraft).toBe(true);
  expect(entry.journal?.summary).toBe('Париж');
});

// protects=final overrides a draft and cannot be overwritten while terminal process accounting drains; fails_when=later draft/final changes the submitted coordinates; no_claim=does not prove process exit timing
test('final guesses take precedence and freeze subsequent submissions', () => {
  let state = guess(activeRoom(), { lat: 0, lng: 0, explanation: 'draft' });
  state = guess(
    state,
    { lat: TARGET.lat, lng: TARGET.lng, explanation: '', summary: 'Final' },
    true,
  );
  const late = guess(state, { lat: -30, lng: -70, explanation: 'late' });
  expect(late).toBe(state);
  expect(guess(state, { lat: -30, lng: -70, explanation: 'late final' }, true)).toBe(state);
  expect(present(present(state.loadingOrActive).bots[botId(state)]).status).toBe('thinking');
  expect(botResult(finish(state))).toMatchObject({
    lat: TARGET.lat,
    roundScore: 5000,
    usedDraft: false,
    journal: { summary: 'Final' },
  });
});

// protects=clean/error exits and bot-budget expiry preserve draft fallback and no-guess still scores zero; fails_when=abort discards the checkpoint or invents a guess; no_claim=does not launch an actual CLI
test('exit and bot-budget paths preserve a draft without inventing one', () => {
  for (const ending of ['exit', 'error', 'budget'] as const) {
    let state = guess(activeRoom(), {
      lat: TARGET.lat,
      lng: TARGET.lng,
      explanation: 'checkpoint',
    });
    const identity = { matchId: state.matchId, gen: state.gen, botId: botId(state) };
    state =
      ending === 'budget'
        ? reduce(state, { type: 'deadline_tick', ...identity, kind: 'bot_budget' }, 65_000).state
        : reduce(
            state,
            {
              type: 'bot_finished',
              ...identity,
              roundNumber: 1,
              aborted: ending === 'error',
              reason: ending,
            },
            6000,
          ).state;
    expect(botResult(finish(state))).toMatchObject({
      lat: TARGET.lat,
      usedDraft: true,
      roundScore: 5000,
    });
  }
  expect(botResult(finish(activeRoom()))).toMatchObject({
    lat: null,
    lng: null,
    roundScore: 0,
    usedDraft: false,
  });
});

// protects=reasoning/accounting stay private during play and are projected to host and guest after scoring; fails_when=active views leak clues or result views omit metrics; no_claim=does not test WebSocket serialization
test('structured reasoning and usage are visible only after the round', () => {
  let state = guess(activeRoom(), {
    lat: TARGET.lat,
    lng: TARGET.lng,
    explanation: '',
    summary: 'unreleased-reasoning',
  });
  state = accounting(state, { tokenUsage: USAGE, costUsd: null });
  for (const id of ['host', 'guest']) {
    const active = JSON.stringify(projectView(state, id));
    expect(active).not.toContain('unreleased-reasoning');
    expect(active).not.toContain('inputTokens');
  }
  const results = finish(state);
  for (const id of ['host', 'guest']) {
    const entry = present(present(projectView(results, id).results).entries.find((e) => e.isAi));
    expect(entry).toMatchObject({
      journal: { summary: 'unreleased-reasoning' },
      tokenUsage: USAGE,
      costUsd: null,
      usedDraft: true,
    });
  }
});

// protects=late pricing enriches its immutable result/archive after generation advances, and remains available in Final; fails_when=round completion drops prices or a later round is overwritten; no_claim=does not fetch OpenRouter
test('late accounting updates its archived round across results and the next round', () => {
  const active = accounting(
    guess(activeRoom(), { lat: TARGET.lat, lng: TARGET.lng, explanation: 'answer' }, true),
    { tokenUsage: USAGE, costUsd: null },
  );
  const original = finish(active);
  const priced = accounting(
    original,
    { costUsd: 0.004, matchedModelId: 'anthropic/claude-haiku', isApproximateMatch: true },
    active.gen,
    1,
  );
  expect(botResult(original).costUsd).toBeNull();
  expect(botResult(priced)).toMatchObject({ costUsd: 0.004, tokenUsage: USAGE, roundScore: 5000 });
  expect(present(present(priced.playedRounds[0]).entriesByParticipant[botId(priced)]).costUsd).toBe(
    0.004,
  );
  const next = reduce(
    priced,
    { type: 'next_round', playerId: 'host', roundNumber: 1, force: true },
    151_000,
  ).state;
  const late = accounting(next, { costUsd: 0.006 }, active.gen, 1);
  expect(present(present(late.loadingOrActive).bots[botId(late)]).costUsd).toBeUndefined();
  const final = reduce(late, { type: 'end_match', playerId: 'host' }, 152_000).state;
  const standing = present(
    present(projectView(final, 'guest').final).standings.find((entry) => entry.isAi),
  );
  expect(projectFinalBotCard(final, 'host', final.gen, 1, standing.id)?.costUsd).toBe(0.006);
  expect(projectView(final, 'host').final?.rounds[0]?.entries.find((e) => e.isAi)?.costUsd).toBe(
    0.006,
  );
});

// protects=accounting identities bind match, round generation and AI participant; fails_when=stale callbacks mutate newer state or human entries; no_claim=does not validate provider counter syntax
test('stale, unknown and human accounting updates are rejected', () => {
  const active = activeRoom();
  const event = {
    type: 'bot_accounting' as const,
    matchId: active.matchId,
    gen: active.gen,
    roundNumber: 1,
    botId: botId(active),
    accounting: { tokenUsage: USAGE, costUsd: 2 },
  };
  expect(reduce(active, { ...event, gen: active.gen - 1 }).state).toBe(active);
  expect(reduce(active, { ...event, matchId: 'another-match' }).state).toBe(active);
  expect(reduce(active, { ...event, botId: 'unknown' }).state).toBe(active);
  const results = finish(active);
  expect(reduce(results, { ...event, gen: active.gen - 1 }).state).toBe(results);
  expect(reduce(results, { ...event, botId: 'host' }).state).toBe(results);
  const newMatch = { ...results, matchId: 'new-match' };
  expect(reduce(newMatch, event).state).toBe(newMatch);
});

// protects=older direct engine guess events retain final semantics; fails_when=missing optional finalized accidentally becomes a draft; no_claim=does not validate legacy MCP input
test('legacy engine guess events are treated as final', () => {
  const state = activeRoom();
  const final = reduce(state, {
    type: 'bot_guess_recorded',
    matchId: state.matchId,
    gen: state.gen,
    roundNumber: 1,
    botId: botId(state),
    guess: { lat: TARGET.lat, lng: TARGET.lng, explanation: 'legacy' },
  }).state;
  expect(botResult(finish(final)).usedDraft).toBe(false);
  expect(guess(final, { lat: 0, lng: 0, explanation: 'late draft' })).toBe(final);
});

test('a worse final pin produces feedback only for the player who moved it', () => {
  let state = activeRoom();
  const step = (event: Parameters<typeof reduce>[1], now: number) => {
    state = reduce(state, event, now).state;
  };
  step(
    { type: 'set_pin', playerId: 'host', roundNumber: 1, lat: TARGET.lat, lng: TARGET.lng },
    7_000,
  );
  step({ type: 'submit_guess', playerId: 'host', roundNumber: 1, lat: 0, lng: 0 }, 7_100);
  step({ type: 'deadline_tick', matchId: state.matchId, gen: state.gen, kind: 'round' }, 140_000);
  const feedback = projectView(state, 'host').results?.myPinFeedback;
  expect(feedback?.bestEarlierGain).toBeGreaterThan(0);
  expect(feedback?.pointsChange).toBe(-(feedback?.bestEarlierGain ?? 0));
  expect(projectView(state, 'guest').results?.myPinFeedback).toBeUndefined();
  step({ type: 'end_match', playerId: 'host' }, 141_000);
  const own = projectView(state, 'host').final?.rounds[0]?.entries.find(({ id }) => id === 'host');
  const other = projectView(state, 'guest').final?.rounds[0]?.entries.find(
    ({ id }) => id === 'host',
  );
  expect(own?.pinFeedback).toEqual(feedback);
  expect(other?.pinFeedback).toBeUndefined();
});

test('automatic results advance with a disconnected guest but ignore stale timers', () => {
  let state = activeRoom(0);
  state = reduce(state, { type: 'player_disconnect', playerId: 'guest' }, 7_000).state;
  const completed = reduce(
    state,
    { type: 'deadline_tick', matchId: state.matchId, gen: state.gen, kind: 'round' },
    140_000,
  );
  const { matchId, gen } = completed.state;
  const tick = { type: 'deadline_tick', matchId, gen, kind: 'results' } as const;
  expect(completed.state.results?.autoAdvance).toBe(true);
  expect(completed.effects).toContainEqual({ type: 'schedule_results_advance', matchId, gen });
  expect(reduce(completed.state, { ...tick, gen: gen - 1 }, 145_000).state).toBe(completed.state);
  expect(reduce(completed.state, { ...tick, matchId: 'old-match' }, 145_000).state).toBe(
    completed.state,
  );
  expect(
    reduce(completed.state, { type: 'next_round', playerId: 'host', roundNumber: 1 }, 144_999).ack,
  ).toBe('forbidden');
  const next = reduce(completed.state, tick, 145_000).state;
  expect(next.phase).toBe('ROUND_LOADING');
  expect(next.roundNumber).toBe(2);
});

// Value: protects=the final automatic preview writes exactly one match;
// fails_when=a manual command bypasses the preview or a repeated deadline writes again;
// why_new=the intermediate-round test never writes an archive; seam=none;
// no_claim=does not exercise the file writer or wall-clock timer.
test('the final automatic preview cannot be bypassed and archives once', () => {
  const results = disconnectBoth(finish(activeRoom(0, 1)));
  const { matchId, gen } = results;
  const tick = { type: 'deadline_tick', matchId, gen, kind: 'results' } as const;
  expect(
    reduce(results, { type: 'next_round', playerId: 'host', roundNumber: 1, force: true }, 153_000)
      .ack,
  ).toBe('forbidden');
  expect(
    reduce(results, { type: 'ready_next', playerId: 'guest', roundNumber: 1, matchId }, 153_000)
      .ack,
  ).toBe('forbidden');
  const final = reduce(results, tick, 155_000);
  expect(final.state.phase).toBe('FINAL');
  expect(final.effects).toEqual([
    { type: 'append_match_record', match: results, endedAt: 155_000 },
  ]);
  expect(reduce(final.state, tick, 155_100)).toMatchObject({ state: final.state, effects: [] });
});

// Value: protects=exact block totals, cumulative rank changes and owner-only replay data;
// fails_when=block ranks include the wrong rounds, use block totals as overall totals, or expose peer feedback;
// why_new=the browser flow only saw the first block; seam=none;
// no_claim=does not check browser rendering of rank changes.
test('the second block shows its own rounds and scores and the change in overall places', () => {
  const state = finish(activeRoom(2, 4));
  const base = present(state.playedRounds[0]);
  const host = present(base.entriesByParticipant.host);
  const guest = present(base.entriesByParticipant.guest);
  const feedback = { pointsChange: -60, bestEarlierGain: 60 };
  const playedRounds = [
    [1200, 600],
    [800, 400],
    [500, 1200],
    [500, 1300],
  ].map(([h, g], index) => ({
    ...base,
    roundNumber: index + 1,
    entriesByParticipant: {
      host: { ...host, roundScore: present(h) },
      guest: { ...guest, roundScore: present(g) },
    },
    humanPinFeedback: { host: feedback },
  }));
  const current = { ...state, roundNumber: 4, playedRounds };
  const block = present(projectView(current, 'host').results?.block);
  expect(block.rounds.map(({ roundNumber }) => roundNumber)).toEqual([3, 4]);
  expect(block.standings).toEqual([
    { id: 'guest', name: 'Гость', blockScore: 2500, blockRank: 1, overallRank: 1, previousRank: 2 },
    { id: 'host', name: 'Хост', blockScore: 1000, blockRank: 2, overallRank: 2, previousRank: 1 },
  ]);
  expect(block.rounds[0]?.entries.find(({ id }) => id === 'host')?.pinFeedback).toEqual(feedback);
  const hidden = projectView(
    { ...current, settings: { ...current.settings, showMatchStandings: false } },
    'guest',
  );
  const hiddenBlock = present(hidden.results?.block);
  expect(hidden.results?.matchStandings).toBeUndefined();
  expect(hiddenBlock.standings).toBeUndefined();
  expect(hiddenBlock.rounds.map(({ roundNumber }) => roundNumber)).toEqual([3, 4]);
  const guestReplay = present(projectView(current, 'guest').results?.block);
  expect(
    guestReplay.rounds
      .flatMap(({ entries }) => entries)
      .every(({ pinFeedback }) => pinFeedback === undefined),
  ).toBe(true);
});

// Value: protects=old settings stay manual and only the host can save a valid pacing interval;
// fails_when=legacy defaults change, invalid increments parse, or shrinking the match keeps an impossible block;
// why_new=the browser selects a preset but never shrinks the lobby or reloads a legacy file; seam=none;
// no_claim=does not exercise the settings dialog or filesystem.
test('legacy pacing is manual and the host block interval cannot outlive a shorter match', () => {
  const legacy: Partial<ReturnType<typeof createDefaultSettings>> = createDefaultSettings();
  delete legacy.pauseEveryRounds;
  expect(settingsFileSchema.parse(legacy).pauseEveryRounds).toBe(1);
  for (const invalid of [-1, 1.5, MAX_MATCH_ROUNDS + 1]) {
    expect(lobbySettingsPatchSchema.safeParse({ pauseEveryRounds: invalid }).success).toBe(false);
  }
  const state = lobbyRoom(4, 5);
  const update = { type: 'update_lobby', playerId: 'guest', patch: { rounds: 2 } } as const;
  expect(reduce(state, update, 500)).toMatchObject({ state, effects: [], ack: 'forbidden' });
  const shorter = reduce(state, { ...update, playerId: 'host' }, 500);
  expect(shorter.state.settings).toMatchObject({ rounds: 2, pauseEveryRounds: 2 });
  expect(shorter.effects).toContainEqual({
    type: 'save_settings',
    settings: shorter.state.settings,
  });
});

// Value: protects=ready marks belong to the connected guest and are reset for the next lobby;
// fails_when=stale or disconnected clicks set a mark, duplicates append, or old marks unblock a new match;
// why_new=browser tests exercise only the success transition and host prompt; seam=none;
// no_claim=does not exercise delivery or acknowledgement retries over the socket.
test('lobby ready is scoped to the current lobby, connected guest, and generation', () => {
  const lobby = lobbyRoom();
  const ready = { type: 'lobby_ready', playerId: 'guest', gen: lobby.gen } as const;
  expect(reduce(lobby, { ...ready, gen: ready.gen + 1 }, 500).ack).toBe('invalid');
  expect(reduce(lobby, { ...ready, playerId: 'host' }, 500).ack).toBe('forbidden');
  const disconnected = reduce(lobby, { type: 'player_disconnect', playerId: 'guest' }, 500).state;
  expect(reduce(disconnected, ready, 600).ack).toBe('forbidden');
  const marked = reduce(lobby, ready, 500);
  expect(projectView(marked.state, 'host').lobbyReadyIds).toEqual(['guest']);
  expect(reduce(marked.state, ready, 501).state).toBe(marked.state);
  const active = activeRoom();
  expect(reduce(active, { ...ready, gen: active.gen }, 7000).ack).toBe('invalid');
  const final = reduce(finish(active), { type: 'end_match', playerId: 'host' }, 151_000).state;
  const next = reduce(
    final,
    { type: 'play_again', playerId: 'host', gen: final.gen },
    152_000,
  ).state;
  expect(projectView(next, 'host').lobbyReadyIds).toBeUndefined();
  expect(reduce(next, { ...ready, gen: next.gen }, 153_000).ack).toBe('forbidden');
});

function disconnectBoth(state: RoomState): RoomState {
  return ['host', 'guest'].reduce(
    (current, playerId) => reduce(current, { type: 'player_disconnect', playerId }, 151_000).state,
    state,
  );
}

// Value: protects=an empty room avoids preparation but a connected next-round player wakes it;
// fails_when=a true empty room starts another round or a mid-match guest cannot start the next one;
// why_new=the earlier disconnect test leaves the host connected; seam=none;
// no_claim=asserts engine effects, not live quota usage.
test('automatic pacing waits for a next-round player and resumes on join or reconnect', () => {
  const results = disconnectBoth(finish(activeRoom(0)));
  const tick = {
    type: 'deadline_tick',
    matchId: results.matchId,
    gen: results.gen,
    kind: 'results',
  } as const;
  const waiting = reduce(results, tick, 155_000);
  expect(waiting.effects).toEqual([]);
  expect(waiting.state).toMatchObject({
    phase: 'ROUND_RESULTS',
    results: { autoAdvance: true, awaitingPlayers: true },
  });
  const join = {
    type: 'player_join',
    playerId: 'new',
    secret: 'test',
    name: 'Гость',
    color: 'p-3',
    isHost: false,
  } as const;
  const early = reduce(results, join, 154_000);
  expect(early.state.phase).toBe('ROUND_RESULTS');
  expect(early.state.players.new?.isSpectator).toBe(true);
  expect(early.effects.some(({ type }) => type === 'prepare_round')).toBe(false);
  const onTime = reduce(early.state, tick, 155_000);
  const late = reduce(waiting.state, join, 156_000);
  for (const next of [onTime, late]) {
    expect(next.state).toMatchObject({ phase: 'ROUND_LOADING', roundNumber: 2, results: null });
    expect(next.state.players.new?.isSpectator).toBe(false);
    expect(next.effects.filter(({ type }) => type === 'prepare_round')).toHaveLength(1);
    expect(reduce(next.state, tick, 158_000).effects).toEqual([]);
  }
  const reconnect = { type: 'player_reconnect', playerId: 'guest', isHost: false } as const;
  expect(reduce(results, reconnect, 154_000).state.phase).toBe('ROUND_RESULTS');
  const resumed = reduce(waiting.state, reconnect, 157_000);
  expect(resumed.state).toMatchObject({ phase: 'ROUND_LOADING', roundNumber: 2, results: null });
  expect(resumed.effects.filter(({ type }) => type === 'prepare_round')).toHaveLength(1);
  expect(resumed.effects).toContainEqual({ type: 'cancel_guest_seat_expiry', playerId: 'guest' });
});

// Value: protects=private diagnostics and bot explanations are available only from the authorized block and generation;
// fails_when=an old, active, unrelated, or unjoined request yields a card or a guest sees host diagnostics;
// why_new=the final lookup tests do not open cards at an intermediate block boundary; seam=none;
// no_claim=the separate browser test covers the request and focus interaction.
test('block bot cards are scoped to the completed block and viewer', () => {
  const results = finish(
    guess(
      activeRoom(2, 4),
      { lat: TARGET.lat, lng: TARGET.lng, explanation: 'block answer' },
      true,
    ),
  );
  const bot = botId(results);
  const original = present(results.playedRounds[0]);
  const entry = {
    ...present(original.entriesByParticipant[bot]),
    diagnosticsTail: 'host diagnostics',
  };
  const round = {
    ...original,
    entriesByParticipant: { ...original.entriesByParticipant, [bot]: entry },
  };
  const block = {
    ...results,
    roundNumber: 4,
    playedRounds: [1, 2, 3, 4].map((roundNumber) => ({ ...round, roundNumber })),
  };
  expect(projectFinalBotCard(block, 'host', block.gen, 3, bot)).toMatchObject({
    explanation: 'block answer',
    diagnosticsTail: 'host diagnostics',
  });
  const guest = projectFinalBotCard(block, 'guest', block.gen, 3, bot);
  expect(guest?.explanation).toBe('block answer');
  expect(guest?.diagnosticsTail).toBeUndefined();
  expect(projectFinalBotCard(block, 'guest', block.gen, 2, bot)).toBeNull();
  expect(projectFinalBotCard(block, 'guest', block.gen - 1, 3, bot)).toBeNull();
  expect(projectFinalBotCard(block, 'missing', block.gen, 3, bot)).toBeNull();
  expect(projectFinalBotCard(block, 'guest', block.gen, 3, 'host')).toBeNull();
  expect(
    projectFinalBotCard({ ...block, phase: 'ROUND_ACTIVE' }, 'guest', block.gen, 3, bot),
  ).toBeNull();
});

// Value: protects=an automatic countdown cannot score an unplayed round before anyone returns;
// fails_when=disconnecting during the countdown starts scoring or a returning player cannot restart it;
// why_new=the empty-room results test only covers the stage before preparation; seam=none.
test('an automatic countdown pauses if the last player leaves and restarts on a return', () => {
  const loading = loadingRoom(0, 2);
  const done = { type: 'countdown_done', matchId: loading.matchId, gen: loading.gen } as const;
  expect(typeof loading.loadingOrActive?.countdownStartsAt).toBe('number');
  const empty = ['host', 'guest'].reduce(
    (state, playerId) => reduce(state, { type: 'player_disconnect', playerId }, 2700).state,
    loading,
  );
  const waiting = reduce(empty, done, 4201);
  expect(waiting.effects).toEqual([]);
  expect(waiting.state).toMatchObject({
    phase: 'ROUND_LOADING',
    loadingOrActive: { countdownStartsAt: null },
  });
  const resumed = reduce(
    empty,
    { type: 'player_reconnect', playerId: 'guest', isHost: false },
    4200,
  );
  expect(resumed.state.players.guest?.panoLoaded).toBe(false);
  expect(resumed.state.loadingOrActive?.countdownStartsAt).toBeNull();
  expect(resumed.effects).toContainEqual({ ...done, type: 'schedule_pano_timeout', atMs: 9200 });
  expect(reduce(resumed.state, done, 4201).effects).toEqual([]);
  const loaded = reduce(
    resumed.state,
    { type: 'pano_loaded', playerId: 'guest', roundNumber: 1 },
    4800,
  );
  const timer = loaded.effects.find(({ type }) => type === 'schedule_countdown');
  if (timer?.type !== 'schedule_countdown') throw new Error('Expected a restarted countdown');
  const started = reduce(loaded.state, done, timer.atMs);
  expect(started.effects.some(({ type }) => type === 'release_bot_observe')).toBe(true);
  expect(started.state.phase).toBe('ROUND_ACTIVE');
  expect(started.effects.slice(0, 2).map(({ type }) => type)).toEqual([
    'start_bot_processes',
    'release_bot_observe',
  ]);

  const replacement = {
    type: 'player_join',
    playerId: 'new',
    secret: 'test',
    name: 'Новый',
    color: 'p-3',
    isHost: false,
  } as const;
  verifyReplacementCountdown(waiting.state, replacement, done);
});

function verifyReplacementCountdown(
  loading: RoomState,
  replacement: Extract<Parameters<typeof reduce>[1], { type: 'player_join' }>,
  done: Extract<Parameters<typeof reduce>[1], { type: 'countdown_done' }>,
): void {
  const joined = reduce(loading, replacement, 4800);
  expect(joined.state.players.new?.isSpectator).toBe(false);
  expect(joined.state.loadingOrActive?.humanGuesses.new).toMatchObject({
    pin: null,
    confirmed: false,
  });
  expect(joined.state.loadingOrActive?.countdownStartsAt).toBeNull();
  expect(joined.effects).toEqual([{ ...done, type: 'schedule_pano_timeout', atMs: 9800 }]);
  const fallback = reduce(joined.state, { ...done, type: 'pano_load_timeout' }, 9800);
  const timer = fallback.effects[0];
  if (timer?.type !== 'schedule_countdown') throw new Error('Expected a fresh countdown');
  expect(timer.atMs).toBeGreaterThan(9800);
  expect(reduce(fallback.state, done, timer.atMs).state.phase).toBe('ROUND_ACTIVE');
}

// Value: protects=connected co-hosts reading the final are included in the start confirmation;
// fails_when=host roles bypass a final reader or a co-host in the lobby must mark ready;
// why_new=other reader cases use a guest seat; seam=none.
test('a co-host still reading results must be confirmed before starting', () => {
  const final = reduce(finish(activeRoom()), { type: 'end_match', playerId: 'host' }, 151000).state;
  const cohost = reduce(
    final,
    { type: 'player_reconnect', playerId: 'guest', isHost: true },
    151050,
  ).state;
  const leave = { type: 'play_again', gen: final.gen } as const;
  const lobby = reduce(cohost, { ...leave, playerId: 'host' }, 151100).state;
  const start = { type: 'start_match', playerId: 'host' } as const;
  expect(projectView(lobby, 'guest').phase).toBe('FINAL');
  expect(reduce(lobby, { ...start, legacyLobby: true }, 151200).ack).toBe('forbidden');
  expect(reduce(lobby, start, 151200)).toMatchObject({ state: lobby, ack: 'forbidden' });
  expect(
    reduce(lobby, { ...start, confirmedReaders: { gen: lobby.gen, playerIds: ['guest'] } }, 151200)
      .ack,
  ).toBe('ok');
  const bothReturned = reduce(lobby, { ...leave, playerId: 'guest' }, 151200).state;
  expect(reduce(bothReturned, start, 151300).ack).toBe('ok');
});

// Value: protects=late preparation in an empty room starts neither bots nor the panorama wait;
// fails_when=a returning player inherits a timeout that ran while nobody was present;
// why_new=existing coverage disconnects after preparation; seam=none.
test('automatic preparation completed in an empty room gives arrivals a fresh wait', () => {
  const lobby = lobbyRoom(0);
  const ready = reduce(lobby, { type: 'lobby_ready', playerId: 'guest', gen: lobby.gen }).state;
  const loading = reduce(ready, { type: 'start_match', playerId: 'host' }, 1000).state;
  const empty = disconnectBoth(loading);
  const prepared = reduce(
    empty,
    {
      type: 'round_prepared',
      matchId: loading.matchId,
      gen: loading.gen,
      roundNumber: 1,
      target: TARGET,
    },
    155000,
  );
  expect(prepared.effects).toEqual([]);
  const back = reduce(
    prepared.state,
    { type: 'player_reconnect', playerId: 'guest', isHost: false },
    200000,
  );
  expect(back.state.loadingOrActive?.countdownStartsAt).toBeNull();
  expect(back.effects.some((e) => e.type === 'schedule_pano_timeout' && e.atMs === 205000)).toBe(
    true,
  );
});

// Value: protects=an unconfirmed player can return before the normal round deadline;
// fails_when=automatic pacing also ends a live round when a player drops their connection;
// why_new=other pacing tests start after the live round; seam=none.
test('automatic pacing leaves the active-round deadline unchanged for a disconnected player', () => {
  for (const mode of [0, 1, 2]) {
    const active = guess(activeRoom(mode), { lat: 0, lng: 0, explanation: 'Final' }, true);
    const botDone = reduce(
      active,
      {
        type: 'bot_finished',
        matchId: active.matchId,
        gen: active.gen,
        roundNumber: 1,
        botId: botId(active),
        aborted: false,
        reason: 'complete',
      },
      6000,
    ).state;
    const guessed = reduce(
      botDone,
      { type: 'submit_guess', playerId: 'host', roundNumber: 1, lat: 0, lng: 0 },
      7100,
    );
    expect(guessed.state.phase).toBe('ROUND_ACTIVE');
    const offline = reduce(guessed.state, { type: 'player_disconnect', playerId: 'guest' }, 7200);
    expect(offline.state.phase).toBe('ROUND_ACTIVE');
    expect(offline.state.loadingOrActive?.endsAt).toBe(guessed.state.loadingOrActive?.endsAt);
    const back = reduce(
      offline.state,
      { type: 'player_reconnect', playerId: 'guest', isHost: false },
      7300,
    );
    expect(back.state.loadingOrActive?.humanGuesses.guest?.confirmed).toBe(false);
  }
});

// Value: protects=an unconfirmed seat can reconnect without inheriting a bot-only deadline;
// fails_when=disconnecting is treated as a confirmation that shortens the human clock;
// why_new=the early finish test uses a bot that already exited; seam=none.
test('an offline unconfirmed player does not start the shorter wait for bots', () => {
  const state = activeRoom(0);
  const guessed = reduce(
    state,
    { type: 'submit_guess', playerId: 'host', roundNumber: 1, lat: 0, lng: 0 },
    7100,
  ).state;
  const offline = reduce(guessed, { type: 'player_disconnect', playerId: 'guest' }, 7200);
  expect(offline.effects).toEqual([]);
  const back = reduce(
    offline.state,
    { type: 'player_reconnect', playerId: 'guest', isHost: false },
    7300,
  );
  expect(back.state.loadingOrActive).toMatchObject({
    allHumansConfirmedAt: null,
    endsAt: state.loadingOrActive?.roundDeadlineAt,
  });
});

// Value: protects=the start command from a legacy host does not require the new lobby ready toggle;
// fails_when=the legacy start is rejected or a modern unconfirmed start succeeds; seam=none;
// why_new=the existing confirmation case covers a previous-match reader, not an ordinary guest.
test('legacy host commands preserve the previous start rule for ordinary lobby guests', () => {
  const state = lobbyRoom();
  const start = { type: 'start_match', playerId: 'host' } as const;
  expect(reduce(state, start, 1000).ack).toBe('forbidden');
  expect(reduce(state, { ...start, legacyLobby: true }, 1000).ack).toBe('ok');
  expect(reduce(state, { ...start, playerId: 'guest', legacyLobby: true }, 1000).ack).toBe(
    'forbidden',
  );
});

// Value: protects=automatic resume sizes the next still from the reconnecting tab, never its stale seat;
// fails_when=reconnect applies the viewport after preparing the round or carries forward a missing report; seam=reducer arrival.
test('NMPZ automatic results resume with the reconnecting tab’s current viewport', () => {
  const finished = finish(activeRoom(0));
  const sized = reduce(
    finished,
    {
      type: 'player_viewport',
      playerId: 'guest',
      viewport: { width: 640, height: 360 },
    },
    150_000,
  ).state;
  const disconnected = disconnectBoth({ ...sized, settings: { ...sized.settings, nmpz: true } });
  expect(disconnected.players.guest?.viewport).toEqual({ width: 640, height: 360 });
  const waiting = reduce(
    disconnected,
    {
      type: 'deadline_tick',
      kind: 'results',
      matchId: disconnected.matchId,
      gen: disconnected.gen,
    },
    155_000,
  ).state;
  expect(waiting.results?.awaitingPlayers).toBe(true);
  const event = { type: 'player_reconnect', playerId: 'guest', isHost: false } as const;
  const resumed = reduce(waiting, { ...event, viewport: { width: 240, height: 200 } }, 158_000);
  expect(resumed.state).toMatchObject({ phase: 'ROUND_LOADING', roundNumber: 2 });
  expect(resumed.effects.find((effect) => effect.type === 'prepare_round')).toMatchObject({
    nmpzSize: { width: 240, height: 135 },
  });
  const noReport = reduce(waiting, event, 158_000);
  expect(noReport.state.players.guest?.viewport).toBeUndefined();
  expect(noReport.effects.find((effect) => effect.type === 'prepare_round')).toMatchObject({
    nmpzSize: { width: 320, height: 180 },
  });
});
