import { buildQuotaMetric } from '../storage/quota.ts';
import { expect, test } from 'bun:test';
import {
  COUNTDOWN_MS,
  DISCONNECTED_GUEST_GRACE_MS,
  type HarnessCatalogEntry,
} from '../../shared/protocol.ts';
import {
  createDefaultSettings,
  matchRecordSchema,
  type SettingsFile,
} from '../../shared/storage-schemas.ts';
import { reduce } from './reduce.ts';
import { buildMatchRecord } from './results.ts';
import { projectView } from './view.ts';
import { createInitialRoomState, type RoomState, type RoundTarget } from './types.ts';

function makeSettings(overrides: Partial<SettingsFile> = {}): SettingsFile {
  return {
    ...createDefaultSettings(),
    map: 'standard',
    region: 'world',
    rounds: 2,
    roundDurationSec: 90,
    moveEnabled: true,
    aiWaitWindowSec: 30,
    showMatchStandings: true,
    pushEnabled: false,
    pushSeconds: 15,
    allowBotPush: true,
    bots: [],
    ...overrides,
  };
}

function makeHarnesses(): HarnessCatalogEntry[] {
  return [
    { id: 'claude', available: true, readsOwnerFiles: false, models: ['haiku', 'sonnet'] },
    { id: 'codex', available: true, readsOwnerFiles: false, models: ['gpt-6-luna'] },
    {
      id: 'agy',
      available: false,
      reason: 'не авторизован',
      readsOwnerFiles: true,
      models: ['gemini-3.8-flash-low'],
    },
  ];
}

function makeRoom(overrides: Partial<RoomState> = {}): RoomState {
  const base = createInitialRoomState({
    matchId: 'm1',
    fakeMode: false,
    settings: makeSettings(),
    quotaSummary: {
      metrics: {
        static: buildQuotaMetric(0, 8000),
        pano: buildQuotaMetric(0, 4000),
        map: buildQuotaMetric(0, 8000),
      },
      staticUsed: 0,
      staticCeiling: 8000,
      staticWorstCase: 10,
      panoUsed: 0,
      panoCeiling: 4000,
      panoWorstCase: 2,
      mapUsed: 0,
      mapCeiling: 8000,
      mapWorstCase: 2,
      needsResetConfirm: false,
      sufficient: true,
    },
    tunnel: { mode: 'local', status: 'local', inviteUrl: null, changedSinceStart: false },
    availableHarnesses: makeHarnesses(),
  });
  return { ...base, ...overrides };
}

function makeTarget(round = 1): RoundTarget {
  return {
    panoId: `pano-${round}`,
    lat: 55.75,
    lng: 37.61,
    countryId: round === 1 ? 'RUS' : '250',
    countryNameRu: round === 1 ? 'Россия' : 'Франция',
    map: 'standard',
    region: 'world',
    fakeSceneIndex: round - 1,
  };
}

function startActiveBotRound(settings: SettingsFile): RoomState {
  let state = makeRoom({ settings });
  state = reduce(
    state,
    { type: 'player_join', playerId: 'h', secret: 's1', name: 'Хост', color: 'p-1', isHost: true },
    100,
  ).state;
  state = reduce(state, { type: 'add_bot', playerId: 'h' }, 110).state;
  state = reduce(state, { type: 'start_match', playerId: 'h' }, 1000).state;
  state = reduce(
    state,
    {
      type: 'round_prepared',
      matchId: 'm1',
      gen: state.gen,
      roundNumber: 1,
      target: makeTarget(1),
    },
    1100,
  ).state;
  state = reduce(state, { type: 'pano_loaded', playerId: 'h', roundNumber: 1 }, 1200).state;
  return reduce(state, { type: 'countdown_done', matchId: 'm1', gen: state.gen }, 10_000).state;
}

test('addBot enforces >= 60s duration and max 3 bots', () => {
  let s = makeRoom({ settings: makeSettings({ roundDurationSec: 30 }) });
  s = reduce(
    s,
    { type: 'player_join', playerId: 'h', secret: 's', name: 'Хост', color: 'p-1', isHost: true },
    100,
  ).state;
  const r1 = reduce(s, { type: 'add_bot', playerId: 'h' }, 101);
  expect(r1.ack).toBe('ok');
  expect(r1.state.settings.bots.length).toBe(1);
  expect(r1.state.settings.roundDurationSec).toBe(60);
  expect(r1.state.settingsNotice).toBeDefined();

  s = reduce(r1.state, { type: 'add_bot', playerId: 'h' }, 102).state;
  s = reduce(s, { type: 'add_bot', playerId: 'h' }, 103).state;
  expect(s.settings.bots.length).toBe(3);
  const r4 = reduce(s, { type: 'add_bot', playerId: 'h' }, 104);
  expect(r4.ack).toBe('invalid');
  expect(r4.state.settings.bots.length).toBe(3);
});

test('non-host cannot mutate lobby or start match', () => {
  let s = makeRoom();
  s = reduce(
    s,
    { type: 'player_join', playerId: 'h', secret: 's1', name: 'Хост', color: 'p-1', isHost: true },
    100,
  ).state;
  s = reduce(
    s,
    {
      type: 'player_join',
      playerId: 'g',
      secret: 's2',
      name: 'Гость',
      color: 'p-2',
      isHost: false,
    },
    101,
  ).state;
  expect(reduce(s, { type: 'update_lobby', playerId: 'g', patch: { rounds: 5 } }, 102).ack).toBe(
    'forbidden',
  );
  const hostUpdate = reduce(
    s,
    {
      type: 'update_lobby',
      playerId: 'h',
      patch: { showMatchStandings: false, pushEnabled: true, pushSeconds: 7, allowBotPush: false },
    },
    103,
  );
  expect(hostUpdate.ack).toBe('ok');
  expect(hostUpdate.state.settings.showMatchStandings).toBe(false);
  expect(hostUpdate.state.settings.pushEnabled).toBe(true);
  expect(hostUpdate.state.settings.pushSeconds).toBe(7);
  expect(hostUpdate.state.settings.allowBotPush).toBe(false);
  expect(hostUpdate.effects).toEqual([
    { type: 'save_settings', settings: hostUpdate.state.settings },
  ]);
  expect(reduce(s, { type: 'start_match', playerId: 'g' }, 104).ack).toBe('forbidden');
});

test('loading waits for connected humans and the full audio intro before counting down', () => {
  let s = makeRoom();
  s = reduce(
    s,
    { type: 'player_join', playerId: 'h', secret: 's1', name: 'Хост', color: 'p-1', isHost: true },
    100,
  ).state;
  s = reduce(
    s,
    {
      type: 'player_join',
      playerId: 'g',
      secret: 's2',
      name: 'Гость',
      color: 'p-2',
      isHost: false,
    },
    101,
  ).state;
  s = reduce(s, { type: 'lobby_ready', playerId: 'g', gen: s.gen }, 1000).state;
  const start = reduce(s, { type: 'start_match', playerId: 'h' }, 1000);
  expect(start.ack).toBe('ok');
  expect(start.state.phase).toBe('ROUND_LOADING');

  const prep = reduce(
    start.state,
    {
      type: 'round_prepared',
      matchId: 'm1',
      gen: start.state.gen,
      roundNumber: 1,
      target: makeTarget(1),
    },
    1100,
  );
  expect(prep.effects.some((e) => e.type === 'schedule_countdown')).toBe(false);

  const p1 = reduce(prep.state, { type: 'pano_loaded', playerId: 'h', roundNumber: 1 }, 1200);
  expect(p1.effects.some((e) => e.type === 'schedule_countdown')).toBe(false);

  const p2 = reduce(p1.state, { type: 'pano_loaded', playerId: 'g', roundNumber: 1 }, 1300);
  const countdownStartsAt = 7_800;
  const countdownEndsAt = countdownStartsAt + COUNTDOWN_MS;
  expect(p2.state.loadingOrActive?.countdownStartsAt).toBe(countdownStartsAt);
  expect(p2.effects).toContainEqual({
    type: 'schedule_countdown',
    matchId: 'm1',
    gen: p2.state.gen,
    atMs: countdownEndsAt,
  });

  const active = reduce(
    p2.state,
    { type: 'countdown_done', matchId: 'm1', gen: p2.state.gen },
    countdownEndsAt,
  );
  expect(active.state.phase).toBe('ROUND_ACTIVE');
  expect(active.effects.some((e) => e.type === 'release_bot_observe')).toBe(true);
});

test('countdown starts immediately when panorama readiness follows the audio intro', () => {
  let s = makeRoom();
  s = reduce(
    s,
    { type: 'player_join', playerId: 'h', secret: 's1', name: 'Хост', color: 'p-1', isHost: true },
    100,
  ).state;
  s = reduce(s, { type: 'start_match', playerId: 'h' }, 1000).state;
  s = reduce(
    s,
    { type: 'round_prepared', matchId: 'm1', gen: s.gen, roundNumber: 1, target: makeTarget(1) },
    7000,
  ).state;

  const readyAt = 8_000;
  const ready = reduce(s, { type: 'pano_loaded', playerId: 'h', roundNumber: 1 }, readyAt);
  expect(ready.state.loadingOrActive?.countdownStartsAt).toBe(readyAt);
  expect(ready.effects).toContainEqual({
    type: 'schedule_countdown',
    matchId: 'm1',
    gen: s.gen,
    atMs: readyAt + COUNTDOWN_MS,
  });
});

test('stale gen timer ticks are dropped cleanly', () => {
  let s = makeRoom();
  s = reduce(
    s,
    { type: 'player_join', playerId: 'h', secret: 's1', name: 'Хост', color: 'p-1', isHost: true },
    100,
  ).state;
  s = reduce(s, { type: 'start_match', playerId: 'h' }, 1000).state;
  const staleGen = s.gen;
  s = reduce(
    s,
    { type: 'round_prepared', matchId: 'm1', gen: s.gen, roundNumber: 1, target: makeTarget(1) },
    1100,
  ).state;
  s = reduce(s, { type: 'pano_loaded', playerId: 'h', roundNumber: 1 }, 1200).state;
  s = reduce(s, { type: 'countdown_done', matchId: 'm1', gen: s.gen }, 4200).state;

  const staleTick = reduce(
    s,
    { type: 'pano_load_timeout', matchId: 'm1', gen: staleGen - 1 },
    5000,
  );
  expect(staleTick.state).toBe(s);
  const wrongMatch = reduce(
    s,
    { type: 'deadline_tick', matchId: 'other', gen: s.gen, kind: 'round' },
    5000,
  );
  expect(wrongMatch.state).toBe(s);
});

test('all humans confirmed with thinking bot waits at least 60s from start or aiWaitWindowSec', () => {
  const s = startActiveBotRound(makeSettings({ roundDurationSec: 120, aiWaitWindowSec: 15 }));

  const guess = reduce(
    s,
    { type: 'submit_guess', playerId: 'h', roundNumber: 1, lat: 55.7, lng: 37.6 },
    15_000,
  );
  expect(guess.ack).toBe('ok');
  expect(guess.state.phase).toBe('ROUND_ACTIVE');
  expect(guess.state.loadingOrActive?.endsAt).toBe(70_000);
  // Bots must read the shortened end, not their full slot budget.
  expect(guess.effects).toContainEqual({
    type: 'set_bot_round_deadline',
    matchId: 'm1',
    gen: guess.state.gen,
    roundNumber: 1,
    atMs: 70_000,
  });

  const botGuess = reduce(
    guess.state,
    {
      type: 'bot_guess_recorded',
      matchId: 'm1',
      gen: guess.state.gen,
      roundNumber: 1,
      botId: guess.state.settings.bots[0]?.id ?? '',
      guess: { lat: 55.8, lng: 37.5, explanation: 'Берёзы' },
    },
    20_000,
  );
  const botDone = reduce(
    botGuess.state,
    {
      type: 'bot_finished',
      matchId: 'm1',
      gen: botGuess.state.gen,
      roundNumber: 1,
      botId: botGuess.state.settings.bots[0]?.id ?? '',
      aborted: false,
      reason: 'done',
    },
    21_000,
  );
  expect(botDone.state.phase).toBe('ROUND_RESULTS');
  expect(botDone.state.results?.humanVsAi.visible).toBe(true);
});

test.each([
  { case: 'correct country', lng: 59.545, base: 2000, expected: 2600, enabled: true },
  { case: 'base above the cap', lng: 38.045, base: 4910, expected: 4910, enabled: true },
  { case: 'multiplied score above the cap', lng: 49, base: 3102, expected: 4000, enabled: true },
  { case: 'wrong country', lng: 30, base: 3634, expected: 3634, enabled: true },
  { case: 'mode off', lng: 59.545, base: 2000, expected: 2000, enabled: false },
  {
    case: 'bonus rounds to zero',
    lng: 59.545,
    base: 2000,
    expected: 2000,
    enabled: true,
    multiplier: 1.00001,
  },
  {
    case: 'cap above the base maximum',
    lng: 38.045,
    base: 4910,
    expected: 6000,
    enabled: true,
    cap: 6000,
  },
  {
    case: 'custom multiplier and cap',
    lng: 59.545,
    base: 2000,
    expected: 3000,
    enabled: true,
    multiplier: 2,
    cap: 3000,
  },
])('country bonus scores human guesses ($case)', (row) => {
  const { lng, base, expected, enabled, multiplier = 1.3, cap = 4000 } = row;
  const bonus = expected > base ? expected - base : undefined;
  const state = startActiveBotRound(
    makeSettings({
      countryBonusEnabled: enabled,
      countryMultiplier: multiplier,
      countryScoreCap: cap,
    }),
  );
  const botId = state.settings.bots[0]?.id ?? '';
  const round = { matchId: state.matchId, gen: state.gen, roundNumber: 1, botId };
  const lat = 55.75;
  const guessed = reduce(
    state,
    { type: 'bot_guess_recorded', ...round, guess: { lat, lng, explanation: 'Берёзы' } },
    15_000,
  ).state;
  const done = reduce(
    guessed,
    { type: 'bot_finished', ...round, aborted: false, reason: 'done' },
    16_000,
  ).state;
  const scored = reduce(
    done,
    { type: 'submit_guess', playerId: 'h', roundNumber: 1, lat, lng },
    17_000,
  ).state;
  expect(scored.results?.entries.find((e) => e.id === 'h')).toMatchObject({
    roundScore: expected,
    totalScore: expected,
    countryBonusPoints: bonus,
  });
  expect(scored.results?.entries.find((e) => e.id === botId)?.roundScore).toBe(base);
  expect(scored.results?.entries.find((e) => e.id === botId)?.countryBonusPoints).toBeUndefined();
  expect(scored.results?.humanVsAi).toMatchObject({ humansRound: expected, aiRound: base });

  const final = reduce(scored, { type: 'end_match', playerId: 'h' }, 18_000).state;
  const replay = projectView(final, 'h').final?.rounds[0];
  expect(replay?.entries.find(({ id }) => id === 'h')?.countryBonusPoints).toBe(bonus);
  const archived = matchRecordSchema.parse(buildMatchRecord(final, 18_000));
  expect(archived.roundGrowth).toBeUndefined();
  expect(archived.rounds[0]?.answers?.find(({ id }) => id === 'h')?.countryBonusPoints).toBe(
    bonus ?? 0,
  );
});

test('a human confirmation uses the configured push window and never extends the deadline', () => {
  const settings = makeSettings({ pushEnabled: true, pushSeconds: 7, allowBotPush: false });
  let s = makeRoom({ settings });
  s = reduce(
    s,
    { type: 'player_join', playerId: 'h', secret: 's1', name: 'Хост', color: 'p-1', isHost: true },
    100,
  ).state;
  s = reduce(
    s,
    {
      type: 'player_join',
      playerId: 'g',
      secret: 's2',
      name: 'Гость',
      color: 'p-2',
      isHost: false,
    },
    101,
  ).state;
  s = reduce(s, { type: 'lobby_ready', playerId: 'g', gen: s.gen }, 1000).state;
  s = reduce(s, { type: 'start_match', playerId: 'h' }, 1000).state;
  s = reduce(
    s,
    { type: 'round_prepared', matchId: 'm1', gen: s.gen, roundNumber: 1, target: makeTarget(1) },
    1100,
  ).state;
  s = reduce(s, { type: 'pano_loaded', playerId: 'h', roundNumber: 1 }, 1200).state;
  s = reduce(s, { type: 'pano_loaded', playerId: 'g', roundNumber: 1 }, 1201).state;
  s = reduce(s, { type: 'countdown_done', matchId: 'm1', gen: s.gen }, 10_000).state;

  const confirm = {
    type: 'submit_guess',
    playerId: 'h',
    roundNumber: 1,
    lat: 55.7,
    lng: 37.6,
  } as const;
  const late = reduce(s, confirm, 95_000);
  expect(late.state.loadingOrActive?.endsAt).toBe(100_000);
  expect(late.effects).toEqual([]);

  const first = reduce(s, confirm, 15_000);
  expect(first.state.loadingOrActive?.roundDeadlineAt).toBe(22_000);
  expect(first.state.loadingOrActive?.endsAt).toBe(22_000);
  expect(first.effects).toContainEqual({
    type: 'schedule_deadline',
    matchId: 'm1',
    gen: first.state.gen,
    kind: 'round',
    atMs: 22_000,
  });

  const later = reduce(
    first.state,
    { type: 'submit_guess', playerId: 'g', roundNumber: 1, lat: 55.8, lng: 37.7 },
    20_000,
  );
  expect(later.state.phase).toBe('ROUND_RESULTS');
  expect(later.effects.some((effect) => effect.type === 'schedule_deadline')).toBe(false);
});

test('only a finalized bot guess pushes; bot completion keeps the normal early-end behavior', () => {
  const settings = makeSettings({ pushEnabled: true, pushSeconds: 4, allowBotPush: true });
  const s = startActiveBotRound(settings);
  const botId = s.settings.bots[0]?.id ?? '';

  const botGuess = {
    type: 'bot_guess_recorded',
    matchId: 'm1',
    gen: s.gen,
    roundNumber: 1,
    botId,
    guess: { lat: 55.8, lng: 37.5, explanation: 'Итог' },
  } as const;
  const disabled = reduce(
    { ...s, settings: { ...s.settings, allowBotPush: false } },
    botGuess,
    15_000,
  );
  expect(disabled.state.loadingOrActive?.roundDeadlineAt).toBe(100_000);
  expect(disabled.effects).toEqual([]);

  const draft = reduce(s, { ...botGuess, finalized: false }, 15_000);
  expect(draft.state.loadingOrActive?.roundDeadlineAt).toBe(100_000);
  expect(draft.effects).toEqual([]);

  const final = reduce(draft.state, botGuess, 16_000);
  expect(final.state.phase).toBe('ROUND_ACTIVE');
  expect(final.state.loadingOrActive?.roundDeadlineAt).toBe(20_000);
  expect(final.effects).toContainEqual({
    type: 'set_bot_round_deadline',
    matchId: 'm1',
    gen: final.state.gen,
    roundNumber: 1,
    atMs: 20_000,
  });

  const human = reduce(
    final.state,
    { type: 'submit_guess', playerId: 'h', roundNumber: 1, lat: 55.7, lng: 37.6 },
    17_000,
  );
  expect(human.state.loadingOrActive?.endsAt).toBe(20_000);
  const finished = reduce(
    human.state,
    {
      type: 'bot_finished',
      matchId: 'm1',
      gen: human.state.gen,
      roundNumber: 1,
      botId,
      aborted: false,
      reason: 'done',
    },
    18_000,
  );
  expect(finished.state.phase).toBe('ROUND_RESULTS');
});

/** A two-human room on the results screen of round 1: host «h» answered, guest «g» joined after. */
function resultsRoomWithGuest(): RoomState {
  let s = makeRoom();
  s = reduce(
    s,
    { type: 'player_join', playerId: 'h', secret: 's1', name: 'Хост', color: 'p-1', isHost: true },
    100,
  ).state;
  s = reduce(s, { type: 'start_match', playerId: 'h' }, 1000).state;
  s = reduce(
    s,
    { type: 'round_prepared', matchId: 'm1', gen: s.gen, roundNumber: 1, target: makeTarget(1) },
    1100,
  ).state;
  s = reduce(s, { type: 'pano_loaded', playerId: 'h', roundNumber: 1 }, 1200).state;
  s = reduce(s, { type: 'countdown_done', matchId: 'm1', gen: s.gen }, 2000).state;
  const ended = reduce(
    s,
    { type: 'submit_guess', playerId: 'h', roundNumber: 1, lat: 55, lng: 37 },
    5000,
  );
  s = ended.state;
  expect(s.phase).toBe('ROUND_RESULTS');
  expect(ended.effects.some((e) => e.type.startsWith('schedule_results'))).toBe(false);

  return reduce(
    s,
    {
      type: 'player_join',
      playerId: 'g',
      secret: 's2',
      name: 'Гость',
      color: 'p-2',
      isHost: false,
    },
    6000,
  ).state;
}

test('round results stay until the host presses next; no auto-advance timer', () => {
  const guest = resultsRoomWithGuest();
  const byGuest = reduce(guest, { type: 'next_round', playerId: 'g', roundNumber: 1 }, 7000);
  expect(byGuest.ack).toBe('forbidden');
  expect(byGuest.state.phase).toBe('ROUND_RESULTS');

  // The guest has not pressed «Готов»: the host's plain click is refused until the host confirms.
  const plain = reduce(guest, { type: 'next_round', playerId: 'h', roundNumber: 1 }, 8000);
  expect(plain.ack).toBe('forbidden');
  expect(plain.state).toBe(guest);

  const byHost = reduce(
    guest,
    { type: 'next_round', playerId: 'h', roundNumber: 1, force: true },
    10 * 60_000,
  );
  expect(byHost.ack).toBe('ok');
  expect(byHost.state.phase).toBe('ROUND_LOADING');
});

// Value: protects=«Готов» marks a guest as ready for the host to see and does nothing else: it
// never moves the match on, the host cannot mark themselves, and a click for another round is
// dropped; fails_when=a guest's click starts the next round, or a stale click from the previous
// results screen marks the guest ready on the new one; why_new=the message is new; seam=none;
// no_claim=the host's confirmation dialog (browser test in web/tests/ready-next.spec.ts).
test('a guest marks themselves ready on the results screen without moving the match on', () => {
  let s = resultsRoomWithGuest();
  expect(projectView(s, 'g').results?.readyIds).toEqual([]);

  const ready = reduce(
    s,
    { type: 'ready_next', playerId: 'g', roundNumber: 1, matchId: 'm1' },
    7000,
  );
  expect(ready.ack).toBe('ok');
  expect(ready.effects).toEqual([]);
  s = ready.state;
  expect(s.phase).toBe('ROUND_RESULTS');
  expect(projectView(s, 'h').results?.readyIds).toEqual(['g']);

  const again = reduce(
    s,
    { type: 'ready_next', playerId: 'g', roundNumber: 1, matchId: 'm1' },
    7100,
  );
  expect(again.ack).toBe('ok');
  expect(again.state.results?.readyIds).toEqual(['g']);

  expect(
    reduce(s, { type: 'ready_next', playerId: 'h', roundNumber: 1, matchId: 'm1' }, 7200).ack,
  ).toBe('forbidden');
  expect(
    reduce(s, { type: 'ready_next', playerId: 'x', roundNumber: 1, matchId: 'm1' }, 7200).ack,
  ).toBe('forbidden');
  const stale = reduce(
    s,
    { type: 'ready_next', playerId: 'g', roundNumber: 2, matchId: 'm1' },
    7300,
  );
  expect(stale.ack).toBe('round_over');
  expect(stale.state.results?.readyIds).toEqual(['g']);

  // Everyone connected is ready: the host's plain click starts the next round.
  const go = reduce(s, { type: 'next_round', playerId: 'h', roundNumber: 1 }, 7400);
  expect(go.ack).toBe('ok');
  expect(go.state.phase).toBe('ROUND_LOADING');
});

// Value: protects=a ready click that arrives after the host has left the results screen is
// dropped; fails_when=a late click throws or changes the state of the next round; why_new=the test
// above stays on the live results screen; seam=none; no_claim=none beyond protects.
test('a «Готов» that arrives after the host moved on is dropped', () => {
  const room = resultsRoomWithGuest();
  // A click from the previous match is dropped even when the round number is the same.
  const old = reduce(
    room,
    { type: 'ready_next', playerId: 'g', roundNumber: 1, matchId: 'm0' },
    6900,
  );
  expect(old.ack).toBe('round_over');
  expect(old.state).toBe(room);

  const moved = reduce(
    room,
    { type: 'next_round', playerId: 'h', roundNumber: 1, force: true },
    7000,
  ).state;
  const late = reduce(
    moved,
    { type: 'ready_next', playerId: 'g', roundNumber: 1, matchId: 'm1' },
    7100,
  );
  expect(late.ack).toBe('round_over');
  expect(late.state).toBe(moved);
});

test('host and guest can each be first to leave without changing the other’s final screen', () => {
  const fin = reduce(resultsRoomWithGuest(), { type: 'end_match', playerId: 'h' }, 7000).state;
  expect(fin.phase).toBe('FINAL');

  for (const [first, other] of [
    ['h', 'g'],
    ['g', 'h'],
  ] as const) {
    const before = projectView(fin, other);
    const leave = { type: 'play_again', playerId: first, gen: fin.gen } as const;
    expect(reduce(fin, { ...leave, gen: fin.gen - 1 }, 7100).state).toBe(fin);
    expect(reduce(fin, { ...leave, playerId: 'x' }, 7100).ack).toBe('forbidden');

    const lobby = reduce(fin, leave, 7200);
    expect(lobby.ack).toBe('ok');
    expect(lobby.state.phase).toBe('LOBBY');
    expect(lobby.effects).not.toContainEqual({ type: 'clear_thumbs' });
    expect(lobby.state.players.h?.totalScore).toBe(0);
    expect(projectView(lobby.state, first)).toMatchObject({ phase: 'LOBBY', roundNumber: 0 });
    expect(projectView(lobby.state, first).players.find((p) => p.id === other)?.viewingFinal).toBe(
      true,
    );
    expect(projectView(lobby.state, other)).toMatchObject({
      phase: 'FINAL',
      gen: before.gen,
      roundNumber: before.roundNumber,
      final: before.final,
    });
    expect(reduce(lobby.state, leave, 7250).ack).toBe('invalid');
    expect(reduce(lobby.state, { ...leave, playerId: other, gen: lobby.state.gen }, 7250).ack).toBe(
      'invalid',
    );
    expect(reduce(lobby.state, { type: 'start_match', playerId: 'h' }, 7250).ack).toBe(
      first === 'h' ? 'forbidden' : 'invalid',
    );

    const both = reduce(lobby.state, { ...leave, playerId: other }, 7300);
    expect(both.ack).toBe('ok');
    expect(both.effects).toContainEqual({ type: 'clear_thumbs' });
    expect(both.state.previousFinal).toBeUndefined();
    expect(projectView(both.state, other).phase).toBe('LOBBY');
    expect(projectView(both.state, first).players.some((p) => p.viewingFinal)).toBe(false);
    const ready = reduce(
      both.state,
      { type: 'lobby_ready', playerId: 'g', gen: both.state.gen },
      7350,
    );
    expect(reduce(ready.state, { type: 'start_match', playerId: 'h' }, 7400).ack).toBe('ok');
  }
});

test('a confirmed start includes readers in the next match but never requires an offline guest', () => {
  const results = resultsRoomWithGuest();
  const last = { ...results, settings: { ...results.settings, rounds: 1 } };
  const final = reduce(
    last,
    { type: 'next_round', playerId: 'h', roundNumber: 1, force: true },
    7000,
  ).state;
  const lobby = reduce(final, { type: 'play_again', playerId: 'h', gen: final.gen }, 7100).state;
  expect(projectView(lobby, 'g').final?.playedRounds).toBe(1);
  const confirmedReaders = { gen: lobby.gen, playerIds: ['g'] };
  expect(reduce(lobby, { type: 'start_match', playerId: 'g', confirmedReaders }, 7200).ack).toBe(
    'forbidden',
  );
  const start = { type: 'start_match', playerId: 'h' } as const;
  expect(reduce(lobby, start, 7200).state).toBe(lobby);
  const next = reduce(lobby, { ...start, confirmedReaders }, 7200);
  expect(next.ack).toBe('ok');
  expect(next.state.previousFinal).toBeUndefined();
  expect(next.effects).toContainEqual({ type: 'clear_thumbs' });
  expect(projectView(next.state, 'g').phase).toBe('ROUND_LOADING');
  expect(next.state.loadingOrActive?.humanGuesses.g).toBeDefined();
  expect(reduce(next.state, { type: 'play_again', playerId: 'g', gen: final.gen }, 7300).ack).toBe(
    'invalid',
  );

  const disconnected = reduce(lobby, { type: 'player_disconnect', playerId: 'g' }, 7400).state;
  expect(reduce(disconnected, start, 7500).ack).toBe('ok');
  const reconnected = reduce(
    disconnected,
    { type: 'player_reconnect', playerId: 'g', isHost: false },
    7500,
  ).state;
  expect(projectView(reconnected, 'g')).toMatchObject({ phase: 'FINAL', gen: final.gen });
  expect(reduce(reconnected, start, 7600).ack).toBe('forbidden');
});

// Value: protects=confirmation covers only the readers shown on the current lobby;
// fails_when=a guest reconnecting after confirmation is pulled into the game unseen;
// why_new=the ordinary reconnect test only covers unconfirmed starts; seam=none;
// no_claim=transport delivery timing.
test('a newly connected reader must be included in the host’s confirmation', () => {
  const results = resultsRoomWithGuest();
  const final = reduce(results, { type: 'end_match', playerId: 'h' }, 7000).state;
  let state = reduce(
    final,
    {
      type: 'player_join',
      playerId: 'g2',
      secret: 's3',
      name: 'Лена',
      color: 'p-3',
      isHost: false,
    },
    7100,
  ).state;
  state = reduce(state, { type: 'player_disconnect', playerId: 'g2' }, 7200).state;
  const lobby = reduce(state, { type: 'play_again', playerId: 'h', gen: final.gen }, 7300).state;
  const start = { type: 'start_match', playerId: 'h' } as const;
  expect(
    reduce(lobby, { ...start, confirmedReaders: { gen: lobby.gen, playerIds: ['g'] } }, 7400).ack,
  ).toBe('ok');
  state = reduce(lobby, { type: 'player_reconnect', playerId: 'g2', isHost: false }, 7400).state;
  expect(
    reduce(state, { ...start, confirmedReaders: { gen: lobby.gen, playerIds: ['g'] } }, 7500),
  ).toMatchObject({ ack: 'forbidden', state });
  expect(
    reduce(
      state,
      { ...start, confirmedReaders: { gen: lobby.gen - 1, playerIds: ['g', 'g2'] } },
      7500,
    ).ack,
  ).toBe('invalid');
  expect(
    reduce(state, { ...start, confirmedReaders: { gen: lobby.gen, playerIds: ['g', 'g2'] } }, 7500)
      .ack,
  ).toBe('ok');
});

// Value: protects=only the matching archived game receives a late save failure, and readers
// keep its settings; fails_when=lobby edits or another write change old results; why_new=the
// final write test never opens a split lobby; seam=none; no_claim=no real filesystem errors.
test('readers retain match settings and only see an archive error for that final', () => {
  const final = reduce(resultsRoomWithGuest(), { type: 'end_match', playerId: 'h' }, 7000).state;
  const lobby = reduce(final, { type: 'play_again', playerId: 'h', gen: final.gen }, 7100).state;
  const rounds = final.settings.rounds + 1;
  const edited = reduce(
    lobby,
    { type: 'update_lobby', playerId: 'h', patch: { rounds } },
    7200,
  ).state;
  expect(projectView(edited, 'h').totalRounds).toBe(rounds);
  expect(projectView(edited, 'g').totalRounds).toBe(final.settings.rounds);
  expect(projectView(edited, 'g').final).toEqual(projectView(final, 'g').final);
  const failure = {
    type: 'match_write_result',
    ok: false,
    finalGen: final.gen,
    error: 'disk failure',
  } as const;
  const unrelated = reduce(edited, { ...failure, finalGen: final.gen - 1 }, 7300);
  expect(unrelated.state).toBe(edited);
  const failed = reduce(edited, failure, 7300).state;
  expect(projectView(failed, 'g').matchWriteError).toBe(failure.error);
});

test('last human disconnecting in ROUND_LOADING holds countdown and mapsError resets cleanly', () => {
  let s = makeRoom();
  s = reduce(
    s,
    { type: 'player_join', playerId: 'h', secret: 's1', name: 'Хост', color: 'p-1', isHost: true },
    100,
  ).state;

  s = reduce(s, { type: 'start_match', playerId: 'h' }, 1000).state;
  s = reduce(
    s,
    { type: 'round_prepared', matchId: 'm1', gen: s.gen, roundNumber: 1, target: makeTarget(1) },
    1100,
  ).state;
  s = reduce(
    s,
    { type: 'client_error', playerId: 'h', source: 'pano', code: 'ZERO_RESULTS', message: 'empty' },
    1150,
  ).state;
  expect(s.players.h?.mapsError).toContain('ZERO_RESULTS');

  const dc = reduce(s, { type: 'player_disconnect', playerId: 'h' }, 1200);
  expect(dc.effects.some((e) => e.type === 'schedule_countdown')).toBe(false);
  const to = reduce(
    dc.state,
    { type: 'pano_load_timeout', matchId: 'm1', gen: dc.state.gen },
    12_000,
  );
  expect(to.effects.some((e) => e.type === 'schedule_countdown')).toBe(false);

  const rec = reduce(to.state, { type: 'player_reconnect', playerId: 'h', isHost: true }, 12_100);
  expect(rec.effects.some((e) => e.type === 'schedule_countdown')).toBe(true);
  const loaded = reduce(
    rec.state,
    { type: 'pano_loaded', playerId: 'h', roundNumber: 1 },
    12_200,
  ).state;
  expect(loaded.players.h?.mapsError).toBeUndefined();

  let fin = reduce(
    loaded,
    { type: 'client_error', playerId: 'h', source: 'map', code: 'E', message: 'm' },
    12_300,
  ).state;
  fin = reduce(fin, { type: 'end_match', playerId: 'h' }, 12_400).state;
  fin = reduce(fin, { type: 'play_again', playerId: 'h', gen: fin.gen }, 12_500).state;
  expect(fin.players.h?.mapsError).toBeUndefined();
});

test('a disconnected lobby guest expires once after ten minutes', () => {
  let state = makeRoom();
  state = reduce(
    state,
    { type: 'player_join', playerId: 'h', secret: 'h', name: 'Хост', color: 'p-1', isHost: true },
    10,
  ).state;
  state = reduce(
    state,
    { type: 'player_join', playerId: 'g', secret: 'g', name: 'Гость', color: 'p-2', isHost: false },
    20,
  ).state;
  const tenMinutesAfterDisconnect = 100 + 10 * 60_000;
  const disconnected = reduce(state, { type: 'player_disconnect', playerId: 'g' }, 100);
  expect(disconnected.effects).toContainEqual({
    type: 'schedule_guest_seat_expiry',
    playerId: 'g',
    atMs: tenMinutesAfterDisconnect,
  });
  const early = reduce(
    disconnected.state,
    { type: 'expire_disconnected_guest', playerId: 'g' },
    tenMinutesAfterDisconnect - 1,
  );
  expect(early.state.players.g).toBeDefined();
  const expired = reduce(
    early.state,
    { type: 'expire_disconnected_guest', playerId: 'g' },
    tenMinutesAfterDisconnect,
  );
  expect(expired.state.players.g).toBeUndefined();
  expect(expired.state.playerOrder).toEqual(['h']);
  expect(
    reduce(expired.state, { type: 'expire_disconnected_guest', playerId: 'g' }, 999).state,
  ).toBe(expired.state);
});

test('reconnect keeps a guest seat and cancels its pending lobby expiry', () => {
  let state = makeRoom();
  state = reduce(
    state,
    { type: 'player_join', playerId: 'g', secret: 'g', name: 'Гость', color: 'p-2', isHost: false },
    10,
  ).state;
  state = reduce(state, { type: 'player_disconnect', playerId: 'g' }, 20).state;
  const reconnected = reduce(state, { type: 'player_reconnect', playerId: 'g', isHost: false }, 30);
  expect(reconnected.state.players.g?.connected).toBe(true);
  expect(reconnected.effects).toContainEqual({ type: 'cancel_guest_seat_expiry', playerId: 'g' });
  const lateExpiry = reduce(
    reconnected.state,
    { type: 'expire_disconnected_guest', playerId: 'g' },
    20 + DISCONNECTED_GUEST_GRACE_MS,
  );
  expect(lateExpiry.state.players.g).toBeDefined();
});

test('only the host can free an offline guest seat in the lobby', () => {
  let state = makeRoom();
  state = reduce(
    state,
    { type: 'player_join', playerId: 'h', secret: 'h', name: 'Хост', color: 'p-1', isHost: true },
    10,
  ).state;
  state = reduce(
    state,
    { type: 'player_join', playerId: 'g', secret: 'g', name: 'Гость', color: 'p-2', isHost: false },
    20,
  ).state;
  state = reduce(state, { type: 'player_disconnect', playerId: 'g' }, 30).state;
  expect(
    reduce(state, { type: 'release_guest_seat', playerId: 'g', targetPlayerId: 'g' }, 40).ack,
  ).toBe('forbidden');
  const released = reduce(
    state,
    { type: 'release_guest_seat', playerId: 'h', targetPlayerId: 'g' },
    40,
  );
  expect(released.ack).toBe('ok');
  expect(released.state.players.g).toBeUndefined();
  expect(released.effects).toContainEqual({ type: 'cancel_guest_seat_expiry', playerId: 'g' });
});

test('returning to the lobby preserves match seats only until their grace expires', () => {
  let state = makeRoom({ phase: 'FINAL' });
  state = reduce(
    state,
    { type: 'player_join', playerId: 'h', secret: 'h', name: 'Хост', color: 'p-1', isHost: true },
    10,
  ).state;
  state = reduce(
    state,
    { type: 'player_join', playerId: 'g', secret: 'g', name: 'Гость', color: 'p-2', isHost: false },
    20,
  ).state;
  state = reduce(state, { type: 'player_disconnect', playerId: 'g' }, 30).state;
  const lobby = reduce(state, { type: 'play_again', playerId: 'h', gen: state.gen }, 40);
  expect(lobby.state.players.g?.totalScore).toBe(0);
  expect(lobby.effects).toContainEqual({
    type: 'schedule_guest_seat_expiry',
    playerId: 'g',
    atMs: 30 + DISCONNECTED_GUEST_GRACE_MS,
  });
  const expiredLobby = reduce(
    lobby.state,
    { type: 'expire_disconnected_guest', playerId: 'g' },
    30 + DISCONNECTED_GUEST_GRACE_MS,
  );
  expect(expiredLobby.state.players.g).toBeUndefined();
  expect(expiredLobby.state.previousFinal).toBeUndefined();
  expect(expiredLobby.effects).toContainEqual({ type: 'clear_thumbs' });
});

function activateGuestTestRound(state: RoomState): RoomState {
  const { matchId, gen, roundNumber } = state;
  const now = roundNumber * 20_000;
  state = reduce(
    state,
    { type: 'round_prepared', matchId, gen, roundNumber, target: makeTarget(roundNumber) },
    now,
  ).state;
  for (const playerId of Object.keys(state.loadingOrActive?.humanGuesses ?? {}))
    state = reduce(state, { type: 'pano_loaded', playerId, roundNumber }, now + 100).state;
  return reduce(state, { type: 'countdown_done', matchId, gen }, now + 6000).state;
}

function activeRoomWithGuest(): RoomState {
  let state = makeRoom();
  for (const playerId of ['h', 'g'])
    state = reduce(
      state,
      {
        type: 'player_join',
        playerId,
        secret: playerId,
        name: playerId,
        color: 'p-1',
        isHost: playerId === 'h',
      },
      100,
    ).state;
  state = reduce(state, { type: 'lobby_ready', playerId: 'g', gen: state.gen }, 900).state;
  return activateGuestTestRound(reduce(state, { type: 'start_match', playerId: 'h' }, 1000).state);
}

// Value: protects=earned scores without future participation; fails_when=departures add phantom
// guesses or delay results; why_new=temporary disconnects retain seats; seam=none; no_claim=WS.
test('explicit departure keeps the earned answer but skips the next round', () => {
  let state = activeRoomWithGuest();
  const guess = { type: 'submit_guess', roundNumber: 1, lat: 55.75, lng: 37.61 } as const;
  state = reduce(state, { ...guess, playerId: 'g' }, 27000).state;
  state = reduce(
    state,
    { type: 'player_disconnect', playerId: 'g', explicitLeave: true },
    28000,
  ).state;
  expect(projectView(state, 'h').active?.playingHumanCount).toBe(1);
  state = reduce(state, { ...guess, playerId: 'h' }, 29000).state;
  const score = state.players.g?.totalScore;
  expect(score).toBeGreaterThan(0);
  state = reduce(state, { type: 'next_round', playerId: 'h', roundNumber: 1 }, 30000).state;
  expect(Object.keys(state.loadingOrActive?.humanGuesses ?? {})).toEqual(['h']);
  state = activateGuestTestRound(state);
  state = reduce(state, { ...guess, playerId: 'h', roundNumber: 2 }, 47000).state;
  expect(state.phase).toBe('ROUND_RESULTS');
  expect(state.playedRounds[1]?.entriesByParticipant.g).toBeUndefined();
  expect(state.players.g).toMatchObject({ totalScore: score, answeredRounds: 1 });
});

// Value: protects=last outstanding seat leaves; fails_when=waiting survives explicit exit or
// ends on network loss; why_new=exit follows confirmation; seam=none; no_claim=WS.
test('only explicit leave releases the last outstanding confirmation', () => {
  let state = reduce(
    activeRoomWithGuest(),
    { type: 'submit_guess', playerId: 'h', roundNumber: 1, lat: 55, lng: 37 },
    27000,
  ).state;
  state = reduce(state, { type: 'player_disconnect', playerId: 'g' }, 28000).state;
  expect(projectView(state, 'h').active?.playingHumanCount).toBe(2);
  state = reduce(
    state,
    { type: 'player_disconnect', playerId: 'g', explicitLeave: true },
    29000,
  ).state;
  expect(state.phase).toBe('ROUND_RESULTS');
});
