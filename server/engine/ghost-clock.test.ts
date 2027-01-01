import { expect, spyOn, test } from 'bun:test';
import { PARTICIPANT_COLOR_IDS } from '../../shared/colors.ts';
import { LATE_PIN_GRACE_MS } from '../../shared/round-timing.ts';
import { advanceGhosts, resolveGhosts } from './ghost-clock.ts';
import type { GhostAttempt } from './ghost-pool.ts';
import { reduce } from './reduce.ts';
import { makeRoom, makeSettings, makeTarget } from './reduce-test-fixtures.ts';
import { createLoadingStateForRound } from './round.ts';
import { createRoomShell } from './shell.ts';
import type { RoomState } from './types.ts';

// Value: protects=single push clock, strict cutoff, early finish, AI waiting and evidence;
// fails_when=using callback arrival, rounded seconds, or the shorter wait to score;
// seam=synthetic frozen draw and injected epoch; no_claim=pool eligibility or provider timing.
const start = 123_456;
const pin = { lat: 55.75, lng: 37.625 };
const submit = { type: 'submit_guess', playerId: 'h', roundNumber: 1, ...pin } as const;
type Times = Record<string, number | 'automatic' | 'unknown'>;

function attempt(time: Times[string]): GhostAttempt {
  const base = { pin, camera: { mode: 'moving' } } as const;
  if (time === 'unknown') return base;
  if (time === 'automatic') return { ...base, outcome: 'automatic' };
  return { ...base, outcome: 'confirmed', elapsedMs: time };
}

function loading(times: Times, withBot = false): RoomState {
  const settings = makeSettings({ pushEnabled: true, pauseEveryRounds: 1 });
  let state = reduce(
    makeRoom({ settings }),
    {
      type: 'player_join',
      playerId: 'h',
      secret: 'secret',
      isHost: true,
      name: 'Host',
      color: 'p-1',
    },
    100,
  ).state;
  if (withBot) state = reduce(state, { type: 'add_bot', playerId: 'h' }, 110).state;
  state = createLoadingStateForRound(state, 1, 200).nextState;
  const target = makeTarget();
  const opening = { heading: 0, pitch: 0, horizontalFov: 180 };
  if (!state.loadingOrActive) throw new Error('expected loading round');
  return {
    ...state,
    settings: { ...state.settings, map: 'dejavu' },
    loadingOrActive: { ...state.loadingOrActive, target: { ...target, opening } },
    ghostMode: true,
    ghosts: Object.keys(times).map((id, i) => ({
      id,
      name: id,
      isGhost: true,
      color: PARTICIPANT_COLOR_IDS[i + 2] ?? 'p-12',
    })),
    ghostDraw: {
      candidate: { ...target, opening, key: 'test', previousByProfile: {} },
      bySeat: new Map(Object.entries(times).map(([id, time]) => [id, attempt(time)])),
    },
  };
}

function countdown({ matchId, gen }: RoomState) {
  return { type: 'countdown_done', matchId, gen } as const;
}
function begin(state: RoomState) {
  return reduce(state, countdown(state), start);
}
function tick({ matchId, gen, roundNumber }: RoomState, index = 0) {
  return { type: 'ghost_tick', matchId, gen, roundNumber, index } as const;
}
function finish({ matchId, gen }: RoomState, kind: 'wait' | 'round' = 'round') {
  return { type: 'deadline_tick', matchId, gen, kind } as const;
}
function answer(state: RoomState, id: string) {
  return state.playedRounds[0]?.entriesByParticipant[id];
}
function damage(state: RoomState, ids: string[], eliminated: string[]): RoomState {
  return {
    ...state,
    settings: { ...state.settings, winCondition: 'damage' },
    damageIds: ids,
    damageForfeits: Object.fromEntries(eliminated.map((id) => [id, { roundNumber: 1 }])),
  };
}

test('the idle clock arms one event, drains simultaneous records in order and ignores stale callbacks', () => {
  const { state, effects } = begin(loading({ late: 40_000, b: 17_000, a: 17_000, c: 25_000 }));
  const event = tick(state);
  const timer = { ...event, type: 'schedule_ghost', atMs: start + 17_000 } as const;
  expect(effects.filter((e) => e.type === 'schedule_ghost')).toEqual([timer]);
  expect(reduce(state, event, start + 16_999)).toEqual({ state, effects: [timer] });
  for (const stale of [{ matchId: 'old' }, { gen: 0 }, { roundNumber: 2 }, { index: 1 }]) {
    expect(reduce(state, { ...event, ...stale }, start + 27_000)).toEqual({ state, effects: [] });
  }
  const cut = reduce(state, event, start + 22_000);
  expect(cut.state.loadingOrActive).toMatchObject({
    ghostIndex: 2,
    ghostPushAt: start + 17_000,
    roundDeadlineAt: start + 32_000,
    endsAt: start + 32_000,
  });
  expect(cut.effects).toEqual([
    {
      type: 'schedule_deadline',
      matchId: state.matchId,
      gen: state.gen,
      kind: 'round',
      atMs: start + 32_000,
    },
    {
      type: 'set_bot_round_deadline',
      matchId: state.matchId,
      gen: state.gen,
      roundNumber: 1,
      atMs: start + 32_000,
    },
    { ...timer, index: 2, atMs: start + 25_000 },
  ]);
  expect(reduce(cut.state, event, start + 29_000)).toEqual({ state: cut.state, effects: [] });
  const next = reduce(cut.state, tick(state, 2), start + 40_000);
  expect(next.effects).toEqual([]);
  expect(next.state.loadingOrActive).toMatchObject({
    ghostIndex: 3,
    ghostPushAt: start + 17_000,
    endsAt: start + 32_000,
  });
  const scored = reduce(next.state, finish(state), start + 41_000).state;
  for (const id of ['a', 'b', 'c']) expect(answer(scored, id)?.ghost?.status).toBe('hit');
  expect(answer(scored, 'late')?.ghost).toEqual({ status: 'miss' });
  expect(reduce(scored, tick(state, 3), start + 50_000)).toEqual({ state: scored, effects: [] });
});

test('a sole live answer at 10 s immediately scores only ghosts strictly before 25 s', () => {
  const { state } = begin(loading({ just: 24_999, tie: 25_000, late: 40_000, auto: 'automatic' }));
  const scored = reduce(state, submit, start + 10_000);
  expect(scored.state.phase).toBe('ROUND_RESULTS');
  expect(
    scored.effects.some(
      (e) =>
        e.type === 'schedule_ghost' ||
        e.type === 'schedule_deadline' ||
        e.type === 'set_bot_round_deadline',
    ),
  ).toBe(false);
  expect(answer(scored.state, 'just')).toMatchObject({
    ...pin,
    ghost: { status: 'hit', elapsedMs: 24_999 },
  });
  for (const id of ['tie', 'late', 'auto']) {
    expect(answer(scored.state, id)).toMatchObject({
      lat: null,
      lng: null,
      distanceKm: null,
      roundScore: 0,
    });
    expect(answer(scored.state, id)?.ghost).toEqual({ status: 'miss' });
  }
});

test('late callbacks cannot rescue a live confirmation at the shortened deadline or lose a grace pin', () => {
  const { state } = begin(loading({ first: 17_000, edge: 32_000 }, true));
  const accepted = reduce(state, submit, start + 31_999).state.loadingOrActive;
  expect(accepted?.humanGuesses.h).toMatchObject({ confirmed: true, clockShortened: true });
  expect(accepted?.roundDeadlineAt).toBe(start + 32_000);
  const late = reduce(state, submit, start + 32_000);
  expect(late.state.loadingOrActive?.humanGuesses.h).toMatchObject({ confirmed: false, pin });
  expect(late.state.phase).toBe('ROUND_ACTIVE');
  const scored = reduce(late.state, finish(state), start + 33_000).state;
  expect(answer(scored, 'h')).toMatchObject(pin);
  expect(answer(scored, 'edge')?.ghost).toEqual({ status: 'miss' });
  const early = reduce(state, submit, start + 10_000).state.loadingOrActive;
  expect(early?.humanGuesses.h).toMatchObject({ confirmed: true, clockShortened: false });
  expect(early?.roundDeadlineAt).toBe(start + 25_000);
});

test('push disabled replays verified and untimed pins without timers, notices or artificial waiting', () => {
  const room = loading({ old: 'unknown', first: 0, auto: 'automatic' });
  room.settings.pushEnabled = false;
  const { state, effects } = begin(room);
  expect(effects.some((e) => e.type === 'schedule_ghost')).toBe(false);
  expect(state.loadingOrActive?.endsAt).toBe(start + 90_000);
  expect(state.loadingOrActive?.ghostPushAt).toBeUndefined();
  const result = reduce(state, submit, start + 1).state;
  expect(answer(result, 'old')).toMatchObject({ ...pin, ghost: { status: 'hit' } });
  expect(answer(result, 'old')?.ghost?.outcome).toBeUndefined();
  expect(answer(result, 'auto')?.ghost?.outcome).toBe('automatic');
  expect(answer(result, 'first')?.ghost?.elapsedMs).toBe(0);
});

test('zero-delay and tied live events use the frozen active epoch before the real confirmation', () => {
  const { state, effects } = begin(loading({ atStart: 0, late: 15_000 }));
  expect(effects.filter((e) => e.type === 'schedule_deadline')).toHaveLength(1);
  expect(state.loadingOrActive).toMatchObject({ ghostPushAt: start, endsAt: start + 15_000 });
  expect(resolveGhosts(state).get('late')).toEqual({ pin: null, ghost: { status: 'miss' } });
  const tie = begin(loading({ same: 10_000 }, true)).state;
  const submitted = reduce(tie, submit, start + 10_000).state;
  expect(submitted.loadingOrActive?.humanGuesses.h?.clockShortened).toBe(true);
  expect(submitted.loadingOrActive?.ghostPushAt).toBe(start + 10_000);
});

test('only surviving seats push: eliminated and points-only ghosts still score', () => {
  const room = damage(
    loading({ dead: 500, practice: 1000, live: 20_000, late: 35_000 }),
    ['dead', 'h', 'live', 'late'],
    ['dead', 'h'],
  );
  const { state } = begin(room);
  const first = reduce(state, tick(state), start + 2_000);
  expect(first.state.loadingOrActive?.endsAt).toBe(start + 90_000);
  expect(first.state.loadingOrActive?.ghostPushAt).toBeUndefined();
  const virtual = advanceGhosts(first.state, Infinity, true);
  expect(virtual.state.loadingOrActive?.roundDeadlineAt).toBe(start + 35_000);
  expect(virtual.effects).toEqual([]);
  const scored = reduce(first.state, submit, start + 3_000).state;
  for (const id of ['dead', 'practice', 'live'])
    expect(answer(scored, id)?.ghost?.status).toBe('hit');
  expect(answer(scored, 'late')?.ghost).toEqual({ status: 'miss' });
});

function waitRoom(times: Times) {
  const room = loading(times, true);
  const ids = ['h', ...room.settings.bots.map((b) => b.id), ...Object.keys(times)];
  const { state } = begin(damage(room, ids, ['h']));
  const waiting = reduce(state, submit, start + 10_000).state;
  expect(waiting.loadingOrActive).toMatchObject({
    roundDeadlineAt: start + 90_000,
    endsAt: start + 60_000,
  });
  return waiting;
}

test('the 60 s AI wait allows a 75 s ghost and a verified 90 s auto without waiting for them', () => {
  const state = waitRoom({ slow: 75_000, auto: 'automatic' });
  const scored = reduce(state, finish(state, 'wait'), start + 60_000);
  expect(scored.state.phase).toBe('ROUND_RESULTS');
  expect(answer(scored.state, 'slow')?.ghost).toMatchObject({ status: 'hit', elapsedMs: 75_000 });
  expect(answer(scored.state, 'auto')?.ghost).toMatchObject({
    status: 'hit',
    outcome: 'automatic',
  });
  expect(
    scored.effects.some((e) => e.type === 'schedule_ghost' || e.type === 'set_bot_round_deadline'),
  ).toBe(false);
  const earlier = waitRoom({ slow: 74_999, auto: 'automatic' });
  const cut = reduce(earlier, finish(earlier, 'wait'), start + 60_000).state;
  expect(answer(cut, 'auto')?.ghost).toEqual({ status: 'miss' });
});

test('a push above the wait cap only cuts virtual time; below it also reschedules the wait', () => {
  const state = waitRoom({ before: 50_000, after: 66_000 });
  const cut = reduce(state, tick(state), start + 50_000);
  expect(cut.effects).toEqual([]);
  expect(cut.state.loadingOrActive?.ghostPushAt).toBeUndefined();
  expect(cut.state.loadingOrActive).toMatchObject({
    roundDeadlineAt: start + 65_000,
    endsAt: start + 60_000,
  });
  expect(resolveGhosts(cut.state).get('after')?.ghost).toEqual({ status: 'miss' });
  const other = waitRoom({ early: 35_000 });
  const visible = reduce(other, tick(other), start + 35_000);
  expect(visible.state.loadingOrActive?.ghostPushAt).toBe(start + 35_000);
  expect(visible.effects).toMatchObject([
    { type: 'schedule_deadline', kind: 'wait', atMs: start + 50_000 },
    { type: 'set_bot_round_deadline', atMs: start + 50_000 },
  ]);
});

test('only a surviving AI final with permission cuts the virtual window during real waiting', () => {
  const state = waitRoom({ before: 64_999, tie: 65_000 });
  const botId = state.settings.bots[0]?.id ?? '';
  const event = {
    type: 'bot_guess_recorded',
    matchId: state.matchId,
    gen: state.gen,
    roundNumber: 1,
    botId,
    guess: { ...pin, explanation: 'Summary' },
  } as const;
  const now = start + 50_000;
  const draft = reduce(state, { ...event, finalized: false }, now - 1);
  expect(draft.state.loadingOrActive?.roundDeadlineAt).toBe(start + 90_000);
  const disabled = { ...state, settings: { ...state.settings, allowBotPush: false } };
  const eliminated = damage(state, state.damageIds ?? [], ['h', botId]);
  for (const room of [disabled, eliminated]) {
    const next = reduce(room, event, now);
    expect(next.state.loadingOrActive?.roundDeadlineAt).toBe(start + 90_000);
    expect(resolveGhosts(next.state).get('tie')?.ghost.status).toBe('hit');
  }
  const cut = reduce(draft.state, event, now);
  expect(cut.state.loadingOrActive).toMatchObject({
    roundDeadlineAt: start + 65_000,
    endsAt: start + 60_000,
  });
  expect(cut.effects).toEqual([]);
  const done = reduce(
    cut.state,
    {
      type: 'bot_finished',
      matchId: state.matchId,
      gen: state.gen,
      roundNumber: 1,
      botId,
      aborted: false,
      reason: 'done',
    },
    now + 1,
  ).state;
  expect(done.phase).toBe('ROUND_RESULTS');
  expect(answer(done, 'before')?.ghost?.status).toBe('hit');
  expect(answer(done, 'tie')?.ghost).toEqual({ status: 'miss' });
});

function clockShell(room: RoomState, now: () => number) {
  const versions: number[] = [];
  const deadlines: number[] = [];
  const collected: number[] = [];
  const shell = createRoomShell(room, {
    now,
    onStateChange: (_state, version) => versions.push(version),
    saveSettings: () => undefined,
    confirmQuotaReset: () => Promise.resolve(room.quotaSummary),
    prepareRound: () => Promise.resolve(makeTarget()),
    startBotProcesses: () => {},
    releaseBotObserve: () => {},
    stopBotProcess: () => {},
    stopAllBots: () => {},
    clearRoundImages: () => {},
    clearThumbs: () => {},
    appendMatchRecord: () => Promise.resolve(),
    logRoundEnd: () => {},
    collectRoundPins: (gen) => {
      collected.push(gen);
      return undefined;
    },
    setBotRoundDeadline: (_match, _gen, _round, at) => deadlines.push(at),
  });
  const pending = new Map<number, () => void>();
  const timer = spyOn(globalThis, 'setTimeout').mockImplementation(((
    fire: () => void,
    delay: number,
  ) => {
    pending.set(delay, fire);
    return 10_000 + pending.size;
  }) as unknown as typeof setTimeout);
  return { shell, pending, timer, deadlines, collected, versions };
}

// Value: protects=idle wakeups and separate deadline timer; fails_when=ghost timer replaces
// round collection or discloses a non-pushing action; seam=captured callbacks; no_claim=real delays.
test('idle shell publishes one cut, preserves grace and socket collection, and retires old callbacks', () => {
  const room = loading({ first: 17_000, second: 23_000 });
  let now = start;
  const { shell, pending, timer, deadlines, collected } = clockShell(room, () => now);
  try {
    shell.dispatch(countdown(room));
    const version = shell.getVersion();
    now += 17_000;
    pending.get(17_000)?.();
    expect(shell.getVersion()).toBe(version + 1);
    expect(deadlines).toEqual([start + 32_000]);
    expect(shell.getView('h').active?.ghostPushAt).toBe(now);
    now += 6_000;
    expect(pending.has(6_000)).toBe(true);
    pending.get(6_000)?.();
    pending.get(17_000)?.();
    pending.get(90_000 + LATE_PIN_GRACE_MS)?.();
    expect(shell.getVersion()).toBe(version + 1);
    expect(collected).toEqual([]);
    now = start + 32_000 + LATE_PIN_GRACE_MS;
    pending.get(15_000 + LATE_PIN_GRACE_MS)?.();
    expect(collected).toEqual([room.gen]);
    expect(shell.getState().phase).toBe('ROUND_RESULTS');
    shell.dispose();
    pending.get(17_000)?.();
    expect(deadlines).toEqual([start + 32_000]);
  } finally {
    timer.mockRestore();
    shell.dispose();
  }
});

// Value: protects=private wakeups during unrelated events; fails_when=the cursor alone
// changes a socket version; seam=late callback and rejected pin; no_claim=transport timing.
test('a rejected command drains late ghosts silently unless the visible deadline changed', () => {
  const room = loading({ first: 17_000, second: 23_000, third: 24_000 });
  let now = start;
  const { shell, pending, timer, versions } = clockShell(room, () => now);
  const rejected = { ...submit, type: 'set_pin', roundNumber: 2 } as const;
  try {
    shell.dispatch(countdown(room));
    now += 17_000;
    expect(shell.dispatch(rejected)).toBe('round_over');
    expect(shell.getView('h').active?.endsAt).toBe(start + 32_000);
    const version = shell.getVersion();
    const count = versions.length;
    const late = pending.get(6_000);
    expect(late).toBeDefined();
    now += 6_000;
    expect(shell.dispatch(rejected)).toBe('round_over');
    expect(shell.getState().loadingOrActive?.ghostIndex).toBe(2);
    late?.();
    expect(shell.getState().loadingOrActive?.ghostIndex).toBe(2);
    expect(shell.getVersion()).toBe(version);
    expect(versions).toHaveLength(count);
    now += 1_000;
    expect(shell.dispatch({ ...submit, type: 'set_pin' })).toBe('ok');
    expect(shell.getState().loadingOrActive?.ghostIndex).toBe(3);
    expect(shell.getVersion()).toBe(version + 1);
    expect(versions).toHaveLength(count + 1);
  } finally {
    timer.mockRestore();
    shell.dispose();
  }
});

function exposed(room: RoomState) {
  const player = room.players.h;
  if (!player) throw new Error('missing host');
  const { state } = begin({ ...room, players: { h: { ...player, profileId: 'profile' } } });
  return reduce(
    state,
    {
      type: 'view_rendered',
      matchId: state.matchId,
      gen: state.gen,
      roundNumber: 1,
      playerId: 'h',
      heading: 0,
      pitch: 0,
      horizontalFov: 180,
    },
    start + 1,
  ).state;
}

// Value: protects=PR1 answer-time evidence across push, reclaim, grace and fresh rounds;
// fails_when=own push disqualifies, prior cut vanishes or a grace edit proves an automatic pin;
// seam=archive after reducer events; no_claim=real panorama exposure or network delivery.
test('the last live push affects ghosts but not its own archived allowance', () => {
  const state = exposed(loading({ early: 17_000, late: 40_000 }));
  for (const [time, clockShortened] of [
    [10_000, false],
    [17_001, true],
  ] as const) {
    const scored = reduce(state, submit, start + time).state;
    expect(answer(scored, 'late')?.ghost).toEqual({ status: 'miss' });
    expect(scored.playedRounds[0]?.privateOpening?.attempts).toMatchObject([
      { id: 'h', outcome: 'confirmed', elapsedMs: time, clockShortened },
    ]);
  }
});

test('reclaim keeps a ghost cut and original pin time; grace edits and new rounds reset evidence', () => {
  const state = exposed(loading({ first: 17_000 }));
  const pinned = reduce(state, { ...submit, type: 'set_pin' }, start + 2_000).state;
  const reclaimed = reduce(
    pinned,
    {
      type: 'player_reclaim_nick',
      playerId: 'new',
      oldPlayerId: 'h',
      newSecret: 'new-secret',
      profileId: 'profile',
      isHost: true,
    },
    start + 18_000,
  ).state;
  expect(reclaimed.loadingOrActive).toMatchObject({ ghostIndex: 1, endsAt: start + 32_000 });
  expect(reduce(reclaimed, tick(state), start + 19_000)).toEqual({ state: reclaimed, effects: [] });
  for (const [lat, atTimeout] of [
    [pin.lat, true],
    [50, false],
  ] as const) {
    const late = reduce(reclaimed, { ...submit, playerId: 'new', lat }, start + 32_001).state;
    const scored = reduce(late, finish(late), start + 32_000 + LATE_PIN_GRACE_MS).state;
    expect(scored.playedRounds[0]?.privateOpening?.attempts).toMatchObject([
      { id: 'new', outcome: 'unconfirmed', clockShortened: true, atTimeout },
    ]);
    const next = createLoadingStateForRound(scored, 2, start + 40_000).nextState;
    expect(next.loadingOrActive?.humanGuesses.new).toEqual({
      pin: null,
      confirmed: false,
      confirmedAt: null,
    });
    expect(next.loadingOrActive?.ghostIndex).toBeUndefined();
    expect(next.loadingOrActive?.ghostPushAt).toBeUndefined();
    expect(reduce(next, tick(state), start + 42_000)).toEqual({ state: next, effects: [] });
  }
});

test('AI wait and later virtual pushes never rewrite a live confirmation snapshot', () => {
  const room = loading({ slow: 74_999, auto: 'automatic' }, true);
  const botId = room.settings.bots[0]?.id ?? '';
  const state = exposed(damage(room, ['h', botId, 'slow', 'auto'], ['h']));
  const waiting = reduce(state, submit, start + 10_000).state;
  expect(waiting.loadingOrActive).toMatchObject({
    endsAt: start + 60_000,
    roundDeadlineAt: start + 90_000,
  });
  const scored = reduce(waiting, finish(waiting, 'wait'), start + 60_000).state;
  expect(answer(scored, 'auto')?.ghost).toEqual({ status: 'miss' });
  expect(scored.playedRounds[0]?.privateOpening?.attempts).toMatchObject([
    { id: 'h', outcome: 'confirmed', elapsedMs: 10_000, clockShortened: false },
  ]);
});
