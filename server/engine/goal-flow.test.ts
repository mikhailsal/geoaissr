import { expect, test } from 'bun:test';
import { lobbySettingsPatchSchema, type LobbySettingsPatch } from '../../shared/protocol.ts';
import { settingsFileSchema, type SettingsFile } from '../../shared/storage-schemas.ts';
import { matchProgress } from './goals.ts';
import { makeQuotaSummary } from './quota-test-fixture.ts';
import { makeRoom, makeSettings, makeTarget } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { buildMatchRecord } from './results.ts';
import { createRoomShell } from './shell.ts';
import type { EngineEvent, ReduceOutput, RoomState } from './types.ts';
import { projectView } from './view.ts';

function join(state: RoomState, playerId: string): RoomState {
  return reduce(
    state,
    {
      type: 'player_join',
      playerId,
      secret: playerId,
      name: playerId,
      color: playerId === 'h' ? 'p-1' : playerId === 'g' ? 'p-2' : 'p-3',
      isHost: playerId === 'h',
    },
    10,
  ).state;
}

function lobby(settings: Partial<SettingsFile> = {}): RoomState {
  const room = makeRoom({
    settings: makeSettings({
      rounds: 1,
      pauseEveryRounds: 1,
      roundGrowthEnabled: false,
      countryBonusEnabled: false,
      winCondition: 'damage',
      startingHealth: 8000,
      ...settings,
    }),
  });
  return join(join(room, 'h'), 'g');
}

function start(state: RoomState) {
  const next = reduce(state, { type: 'start_match', playerId: 'h', legacyLobby: true }, 100).state;
  expect(next.phase).toBe('ROUND_LOADING');
  return next;
}

function activate(state: RoomState) {
  const { matchId, gen, roundNumber } = state;
  const target = makeTarget(roundNumber);
  state = reduce(state, { type: 'round_prepared', matchId, gen, roundNumber, target }, 200).state;
  for (const playerId of state.playerOrder) {
    state = reduce(state, { type: 'pano_loaded', playerId, roundNumber }, 300).state;
  }
  state = reduce(state, { type: 'countdown_done', matchId, gen }, 10_000).state;
  expect(state.phase).toBe('ROUND_ACTIVE');
  return state;
}

function guess(state: RoomState, playerId: string, exact = true): EngineEvent {
  const { lat, lng } = makeTarget(state.roundNumber);
  return {
    type: 'submit_guess',
    playerId,
    roundNumber: state.roundNumber,
    lat: exact ? lat : -lat,
    lng: exact ? lng : lng - 180,
  };
}

function play(state: RoomState, exact: string[]) {
  state = activate(state);
  for (const playerId of state.playerOrder) {
    if (state.players[playerId]?.leftRoom) continue;
    const answer = reduce(state, guess(state, playerId, exact.includes(playerId)), 11_000);
    expect(answer.ack).toBe('ok');
    state = answer.state;
  }
  expect(state.phase).toBe('ROUND_RESULTS');
  return state;
}

function advance(state: RoomState): EngineEvent {
  return state.results?.autoAdvance
    ? { type: 'deadline_tick', matchId: state.matchId, gen: state.gen, kind: 'results' }
    : { type: 'next_round', playerId: 'h', roundNumber: state.roundNumber, force: true };
}

function next(state: RoomState) {
  return reduce(state, advance(state), 20_000).state;
}

function disconnect(state: RoomState, playerId: string, explicitLeave = false) {
  return reduce(state, { type: 'player_disconnect', playerId, explicitLeave }, 12_000).state;
}

test('a bot can fill the second damage seat and launches with equal HP', () => {
  const alone = join(makeRoom({ settings: lobby().settings }), 'h');
  expect(reduce(alone, { type: 'start_match', playerId: 'h' }, 100).ack).toBe('invalid');
  const withBot = reduce(alone, { type: 'add_bot', playerId: 'h' }, 110).state;
  const game = start(withBot);
  const [bot] = withBot.settings.bots;
  if (!bot) throw new Error('Expected a bot in the second damage seat');
  expect(game.damageIds).toEqual(['h', bot.id]);
  expect(matchProgress(game).damage?.map((seat) => seat.health)).toEqual([8000, 8000]);
});

function updateLobby(state: RoomState, patch: LobbySettingsPatch): RoomState {
  const updated = reduce(state, { type: 'update_lobby', playerId: 'h', patch }, 20);
  expect(updated.ack).toBe('ok');
  return updated.state;
}

test('damage starts at 10,000 HP and applies the default 5% growth once in round two', () => {
  const regular = join(join(makeRoom(), 'h'), 'g');
  const damage = updateLobby(regular, { winCondition: 'damage' });
  expect(projectView(damage, 'g')).not.toHaveProperty('otherGoalGrowth');
  expect(projectView(damage, 'g')).toMatchObject({
    startingHealth: 10_000,
    scoreTarget: 25_000,
    roundGrowthEnabled: true,
    roundGrowthPercent: 5,
    roundGrowthStartRound: 2,
  });
  const tied = play(start(damage), ['h', 'g']);
  const second = play(next(tied), ['h']);
  expect(matchProgress(second).damage?.find((p) => p.id === 'g')).toMatchObject({
    damage: 5250,
    health: 4750,
  });
});

test('damage growth does not enable growth in legacy or score games and stays private', () => {
  const regular = join(makeRoom(), 'h');
  const damage = updateLobby(regular, { winCondition: 'damage' });
  expect(damage.settings.otherGoalGrowth?.roundGrowthEnabled).toBe(false);
  expect(projectView(damage, 'h')).not.toHaveProperty('otherGoalGrowth');
  expect(lobbySettingsPatchSchema.parse({ otherGoalGrowth: {} })).toEqual({});
  const score = updateLobby(damage, { winCondition: 'score' });
  expect(score.settings.roundGrowthEnabled).toBe(false);
  const fixed = updateLobby(score, { winCondition: 'rounds' });
  expect(fixed.settings.roundGrowthEnabled).toBe(false);
  expect(updateLobby(fixed, { winCondition: 'damage' }).settings.roundGrowthEnabled).toBe(true);
});

test('each growth rule survives a goal switch and settings reload, including explicit disable', () => {
  const custom = { roundGrowthEnabled: true, roundGrowthPercent: 20, roundGrowthStartRound: 4 };
  const score = lobby({ winCondition: 'score', rounds: 5, ...custom });
  const damage = updateLobby(score, { winCondition: 'damage', roundGrowthEnabled: false });
  expect(damage.settings).toMatchObject({
    roundGrowthEnabled: false,
    roundGrowthPercent: 5,
    roundGrowthStartRound: 2,
  });
  const changed = updateLobby(damage, { roundGrowthPercent: 7, roundGrowthStartRound: 9 });
  const fixed = updateLobby(changed, { winCondition: 'rounds' });
  expect(fixed.settings).toMatchObject(custom);
  const loaded = { ...fixed, settings: settingsFileSchema.parse(fixed.settings) };
  const again = updateLobby(loaded, { winCondition: 'damage' });
  expect(again.settings).toMatchObject({
    roundGrowthEnabled: false,
    roundGrowthPercent: 7,
    roundGrowthStartRound: 9,
  });
  expect(updateLobby(again, { winCondition: 'score' }).settings).toMatchObject(custom);
});

test('dynamic lobby settings ignore dormant rounds; fixed mode still clamps both controls', () => {
  let state = lobby({ winCondition: 'rounds', rounds: 3 });
  state = reduce(
    state,
    {
      type: 'update_lobby',
      playerId: 'h',
      patch: { winCondition: 'damage', pauseEveryRounds: 7, roundGrowthStartRound: 9 },
    },
    20,
  ).state;
  expect(state.settings).toMatchObject({
    roundGrowthEnabled: true,
    pauseEveryRounds: 7,
    roundGrowthStartRound: 9,
  });
  state = reduce(
    state,
    { type: 'update_lobby', playerId: 'h', patch: { roundGrowthEnabled: false } },
    30,
  ).state;
  expect(state.settings.roundGrowthEnabled).toBe(false);
  state = reduce(
    state,
    { type: 'update_lobby', playerId: 'h', patch: { winCondition: 'score' } },
    40,
  ).state;
  expect(state.settings).toMatchObject({ pauseEveryRounds: 7, roundGrowthStartRound: 9 });
  state = reduce(
    state,
    { type: 'update_lobby', playerId: 'h', patch: { winCondition: 'rounds' } },
    50,
  ).state;
  expect(state.settings).toMatchObject({ pauseEveryRounds: 3, roundGrowthStartRound: 3 });
  expect(updateLobby(state, { winCondition: 'damage' }).settings).toMatchObject({
    roundGrowthEnabled: false,
    roundGrowthStartRound: 9,
  });
});

for (const pauseEveryRounds of [0, 1]) {
  test(`score waits out a top tie, then finishes even without next lease (pause=${pauseEveryRounds})`, () => {
    const loading = start(lobby({ winCondition: 'score', scoreTarget: 1, pauseEveryRounds }));
    const tied = play(loading, ['h', 'g']);
    expect(matchProgress(tied).complete).toBe(false);
    const winner = play(next(tied), ['g']);
    expect(winner.roundNumber).toBe(2);
    const final = next({ ...winner, quotaSummary: { ...makeQuotaSummary(), sufficient: false } });
    expect(final.phase).toBe('FINAL');
    expect(buildMatchRecord(final, 25_000)).toMatchObject({ completed: true, playedRounds: 2 });
  });

  test(`damage uses the full round, even across the old length (pause=${pauseEveryRounds})`, () => {
    const first = play(start(lobby({ pauseEveryRounds })), ['h']);
    expect(matchProgress(first).damage?.find((p) => p.id === 'g')?.health).toBe(3000);
    const last = play(next(first), ['h']);
    expect(matchProgress(last).damage?.find((p) => p.id === 'g')?.health).toBe(0);
    const final = next(last);
    expect(final.phase).toBe('FINAL');
    expect(matchProgress(final).complete).toBe(true);
    const rematch = reduce(
      final,
      { type: 'play_again', playerId: 'h', gen: final.gen },
      22_000,
    ).state;
    expect(rematch.phase).toBe('LOBBY');
    expect(rematch.damageIds).toBeUndefined();
    expect(rematch.damageForfeits).toBeUndefined();
    expect(rematch.previousFinal?.damageIds).toEqual(['h', 'g']);
    const guest = reduce(
      rematch,
      { type: 'play_again', playerId: 'g', gen: final.gen },
      23_000,
    ).state;
    expect(matchProgress(start(guest)).damage?.map((p) => p.health)).toEqual([8000, 8000]);
  });
}

test('manual end during the next round archives only the scored prefix as incomplete', () => {
  const first = play(start(lobby()), ['h']);
  const active = activate(next(first));
  const final = reduce(active, { type: 'end_match', playerId: 'h' }, 10_100).state;
  expect(final.phase).toBe('FINAL');
  expect(buildMatchRecord(final, 20_000)).toMatchObject({ completed: false, playedRounds: 1 });
  expect(matchProgress(final)).toEqual(matchProgress(first));
});

test('retry may seat a late arrival for points but cannot expand the HP contest', () => {
  let state = join(start(lobby({ startingHealth: 1 })), 'late');
  state = reduce(
    state,
    {
      type: 'round_prep_failed',
      matchId: state.matchId,
      gen: state.gen,
      roundNumber: 1,
      reason: 'fail',
    },
    120,
  ).state;
  state = reduce(state, { type: 'retry_round', playerId: 'h', gen: state.gen }, 150).state;
  const results = play(state, ['late']);
  expect(results.players.late?.totalScore).toBeGreaterThan(0);
  expect(matchProgress(results).damage?.map((p) => p.health)).toEqual([1, 1]);
  expect(next(results).phase).toBe('ROUND_LOADING');
});

test('a temporary disconnect preserves damage through reconnect and a new seat ID', () => {
  const first = play(start(lobby()), ['h']);
  const away = disconnect(first, 'g');
  expect(away.damageForfeits).toBeUndefined();
  const back = reduce(
    away,
    { type: 'player_reconnect', playerId: 'g', isHost: false },
    13_000,
  ).state;
  expect(matchProgress(back)).toEqual(matchProgress(first));
  const changed = reduce(
    disconnect(back, 'g'),
    { type: 'player_reclaim_nick', oldPlayerId: 'g', playerId: 'new', newSecret: 'fresh' },
    14_000,
  ).state;
  expect(matchProgress(changed).damage?.find((p) => p.id === 'new')?.health).toBe(3000);
  expect(changed.playedRounds[0]?.entriesByParticipant.g).toBeUndefined();
  expect(changed.results?.entries.some((p) => p.id === 'new')).toBe(true);
  expect(next(play(next(changed), ['h'])).phase).toBe('FINAL');
});

test('explicit forfeit during results follows damage and survives return for points', () => {
  const results = play(start(join(lobby(), 'third')), ['g']);
  const left = disconnect(results, 'g', true);
  expect(left.damageForfeits?.g).toEqual({ roundNumber: 1, after: true });
  const back = reduce(
    left,
    { type: 'player_reconnect', playerId: 'g', isHost: false },
    13_000,
  ).state;
  const second = play(next(back), ['g']);
  expect(second.players.g?.totalScore).toBeGreaterThan(results.players.g?.totalScore ?? 0);
  const progress = matchProgress(second);
  expect(progress.complete).toBe(false);
  expect(progress.damage?.find((p) => p.id === 'g')?.health).toBe(0);
  expect(progress.damage?.find((p) => p.id === 'h')?.health).toBe(3000);
});

test('a last opponent leaving in loading or active play ends without starting another round', () => {
  const first = play(start(lobby()), []);
  const loading = next(first);
  const final = disconnect(loading, 'g', true);
  expect(final.phase).toBe('FINAL');
  expect(buildMatchRecord(final, 22_000)).toMatchObject({ completed: true, playedRounds: 1 });
  const active = activate(loading);
  const answered = reduce(active, guess(active, 'h'), 11_000).state;
  const scored = disconnect(answered, 'g', true);
  expect(scored.phase).toBe('ROUND_RESULTS');
  expect(scored.damageForfeits?.g).toMatchObject({ roundNumber: 2 });
  expect(next(scored).phase).toBe('FINAL');
});

function quotaShell(state: RoomState) {
  let live = makeQuotaSummary();
  const shell = createRoomShell(state, {
    now: () => 11_000,
    saveSettings: () => undefined,
    confirmQuotaReset: () => Promise.resolve(live),
    recalculateQuotaSummary: () => live,
    prepareRound: () => new Promise(() => undefined),
    startBotProcesses: () => undefined,
    releaseBotObserve: () => undefined,
    stopBotProcess: () => undefined,
    stopAllBots: () => undefined,
    clearRoundImages: () => undefined,
    clearThumbs: () => undefined,
    appendMatchRecord: () => Promise.resolve(),
    logRoundEnd: () => undefined,
  });
  return {
    shell,
    update: (sufficient: boolean, panoUsed: number) => {
      live = { ...live, sufficient, panoUsed };
    },
  };
}

for (const pauseEveryRounds of [0, 1]) {
  test(`refresh the preview, recheck before advance and allow retry (pause=${pauseEveryRounds})`, () => {
    const active = activate(start(lobby({ pauseEveryRounds })));
    const { shell, update } = quotaShell(active);
    try {
      update(true, 10);
      shell.dispatch(guess(active, 'h'));
      shell.dispatch(guess(active, 'g'));
      const preview = shell.getState();
      expect(preview.phase).toBe('ROUND_RESULTS');
      expect(preview.quotaSummary.panoUsed).toBe(10);
      expect(preview.results?.autoAdvance).toBe(pauseEveryRounds === 0);
      update(false, 4000);
      shell.dispatch(advance(preview));
      const blocked = shell.getState();
      expect(blocked.phase).toBe('ROUND_RESULTS');
      expect(blocked.quotaSummary.sufficient).toBe(false);
      expect(blocked.results?.autoAdvance).toBe(false);
      update(true, 12);
      expect(shell.dispatch(advance(blocked))).toBe('ok');
      expect(shell.getState().phase).toBe('ROUND_LOADING');
      expect(shell.getState().roundNumber).toBe(2);
    } finally {
      shell.dispose();
    }
  });
}

test('reconnecting to an unattended preview cannot bypass an exhausted quota', () => {
  const results = play(start(lobby({ pauseEveryRounds: 0 })), []);
  const waiting = next(disconnect(disconnect(results, 'g'), 'h'));
  expect(waiting.results?.awaitingPlayers).toBe(true);
  const { shell, update } = quotaShell(waiting);
  try {
    update(false, 4000);
    shell.dispatch({ type: 'player_reconnect', playerId: 'h', isHost: true });
    expect(shell.getState().phase).toBe('ROUND_RESULTS');
    expect(shell.getState().quotaSummary.sufficient).toBe(false);
    expect(shell.getState().results?.awaitingPlayers).toBe(false);
    expect(shell.getState().results?.autoAdvance).toBe(false);
  } finally {
    shell.dispose();
  }
});

test('tied automatic play goes past R20 without redrawing the existing mixed-camera sequence', () => {
  const room = lobby({
    cameraModes: ['moving', 'stationary'],
    cameraShuffle: true,
    pauseEveryRounds: 0,
  });
  let state = start(room);
  for (let round = 1; round <= 21; round++) {
    expect(state.roundNumber).toBe(round);
    const schedule = state.cameraSchedule?.slice();
    expect(schedule?.[round]).toBeDefined();
    state = next(play(state, ['h', 'g']));
    expect(state.cameraSchedule?.slice(0, schedule?.length)).toEqual(schedule);
  }
  expect(state.phase).toBe('ROUND_LOADING');
  expect(state.roundNumber).toBe(22);
});

const pushSettings = {
  startingHealth: 5000,
  pushEnabled: true,
  pushSeconds: 15,
  allowBotPush: true,
};

const practiceSeats = ['knockout', 'late', 'forfeit', 'active forfeit'] as const;

function forfeitAndReturn(state: RoomState) {
  return reduce(
    disconnect(state, 'third', true),
    { type: 'player_reconnect', playerId: 'third', isHost: false },
    13_000,
  ).state;
}

function practiceRound(seat: (typeof practiceSeats)[number]) {
  const room = lobby(pushSettings);
  const contenders = seat === 'late' ? room : join(room, 'third');
  const exact = seat === 'forfeit' || seat === 'active forfeit' ? ['h', 'g', 'third'] : ['h', 'g'];
  let results = play(start(contenders), exact);
  if (seat === 'late') results = join(results, 'third');
  if (seat === 'forfeit') results = forfeitAndReturn(results);
  let active = activate(next(results));
  if (seat === 'active forfeit') {
    expect(matchProgress(active).damage?.find((p) => p.id === 'third')?.health).toBe(5000);
    active = forfeitAndReturn(active);
    expect(active.damageForfeits?.third).toEqual({ roundNumber: 2, after: false });
  }
  const standing = matchProgress(active).damage?.find((p) => p.id === 'third');
  if (seat === 'late') expect(standing).toBeUndefined();
  else expect(standing?.health).toBe(0);
  return active;
}

function expectUnchangedClock(answer: ReduceOutput, deadline: number) {
  expect(answer.state.phase).toBe('ROUND_ACTIVE');
  expect(answer.state.loadingOrActive).toMatchObject({
    roundDeadlineAt: deadline,
    endsAt: deadline,
  });
  expect(answer.effects.some((e) => e.type === 'schedule_deadline')).toBe(false);
  expect(answer.effects.some((e) => e.type === 'set_bot_round_deadline')).toBe(false);
}

function expectPracticePoints(results: RoomState, id: string) {
  expect(results.phase).toBe('ROUND_RESULTS');
  const entries = projectView(results, 'h').results?.entries;
  expect(entries?.find((entry) => entry.id === id)).toMatchObject({ roundScore: 5000 });
  expect(results.playedRounds[1]?.entriesByParticipant[id]?.roundScore).toBe(5000);
}

function expectPushEffects(answer: ReduceOutput, atMs: number) {
  const { matchId, gen, roundNumber } = answer.state;
  expect(answer.effects).toContainEqual({
    type: 'schedule_deadline',
    matchId,
    gen,
    kind: 'round',
    atMs,
  });
  expect(answer.effects).toContainEqual({
    type: 'set_bot_round_deadline',
    matchId,
    gen,
    roundNumber,
    atMs,
  });
}

for (const seat of practiceSeats) {
  test(`a points-only human (${seat}) scores without pushing before or after a survivor`, () => {
    const active = practiceRound(seat);
    const practice = reduce(active, guess(active, 'third'), 40_000);
    expect(practice.ack).toBe('ok');
    expect(practice.state.loadingOrActive?.humanGuesses.third?.confirmed).toBe(true);
    expectUnchangedClock(practice, 100_000);
    const pushed = reduce(practice.state, guess(active, 'g'), 41_000);
    expect(pushed.state.loadingOrActive).toMatchObject({ roundDeadlineAt: 56_000, endsAt: 56_000 });
    expectPushEffects(pushed, 56_000);
    expectPracticePoints(reduce(pushed.state, guess(active, 'h'), 42_000).state, 'third');

    const first = reduce(active, guess(active, 'g'), 40_000);
    expectPushEffects(first, 55_000);
    const later = reduce(first.state, guess(active, 'third'), 41_000);
    expect(later.ack).toBe('ok');
    expectUnchangedClock(later, 55_000);
  });
}

for (const winCondition of ['rounds', 'score'] as const) {
  test(`a human can still push without HP standings in ${winCondition} mode`, () => {
    const active = activate(start(lobby({ ...pushSettings, winCondition })));
    const pushed = reduce(active, guess(active, 'g'), 40_000);
    expect(pushed.state.loadingOrActive).toMatchObject({ roundDeadlineAt: 55_000, endsAt: 55_000 });
    expectPushEffects(pushed, 55_000);
  });
}

test('a reconnected survivor can push on confirmation, not on a pin or with push disabled', () => {
  const active = practiceRound('knockout');
  const back = reduce(
    disconnect(active, 'g'),
    { type: 'player_reconnect', playerId: 'g', isHost: false },
    13_000,
  ).state;
  const pin = reduce(
    back,
    { type: 'set_pin', playerId: 'g', roundNumber: 2, lat: 0, lng: 0 },
    14_000,
  );
  expect(pin.ack).toBe('ok');
  expectUnchangedClock(pin, 100_000);
  const disabled = { ...pin.state, settings: { ...pin.state.settings, pushEnabled: false } };
  expectUnchangedClock(reduce(disabled, guess(active, 'g'), 15_000), 100_000);
  const pushed = reduce(pin.state, guess(active, 'g'), 15_000);
  expect(pushed.state.loadingOrActive).toMatchObject({ roundDeadlineAt: 30_000, endsAt: 30_000 });
  expectPushEffects(pushed, 30_000);
  const second = reduce(pushed.state, guess(active, 'h'), 16_000);
  expectUnchangedClock(second, 30_000);
  const last = reduce(second.state, guess(active, 'third'), 17_000);
  expect(last.ack).toBe('ok');
  expectPracticePoints(last.state, 'third');
});

function botRound(state: RoomState, botId: string) {
  const { matchId, gen, roundNumber } = state;
  return { matchId, gen, roundNumber, botId };
}

function exactBotGuess(state: RoomState, botId: string): EngineEvent {
  const { lat, lng } = makeTarget(state.roundNumber);
  return {
    type: 'bot_guess_recorded',
    ...botRound(state, botId),
    guess: { lat, lng, explanation: 'Summary' },
    finalized: true,
  };
}

function finishBot(state: RoomState, botId: string, now: number) {
  return reduce(
    state,
    { type: 'bot_finished', ...botRound(state, botId), aborted: false, reason: 'done' },
    now,
  ).state;
}

test('a knocked-out bot scores a final guess without pushing either survivor', () => {
  const room = reduce(lobby(pushSettings), { type: 'add_bot', playerId: 'h' }, 20).state;
  const botId = room.settings.bots[0]?.id ?? '';
  const first = finishBot(activate(start(room)), botId, 11_000);
  const host = reduce(first, guess(first, 'h'), 12_000).state;
  const results = reduce(host, guess(first, 'g'), 13_000).state;
  const active = activate(next(results));
  expect(matchProgress(active).damage?.find((p) => p.id === botId)?.health).toBe(0);
  expect(active.settings.allowBotPush).toBe(true);
  const firstPush = reduce(active, guess(active, 'h'), 39_000);
  expectPushEffects(firstPush, 54_000);
  const afterPush = reduce(firstPush.state, exactBotGuess(active, botId), 40_000);
  expect(afterPush.state.loadingOrActive?.bots[botId]?.guessFinalized).toBe(true);
  expectUnchangedClock(afterPush, 54_000);

  const answer = reduce(active, exactBotGuess(active, botId), 40_000);
  expect(answer.state.loadingOrActive?.bots[botId]?.guessFinalized).toBe(true);
  expectUnchangedClock(answer, 100_000);
  const done = finishBot(answer.state, botId, 41_000);
  const pushed = reduce(done, guess(done, 'h'), 42_000);
  expect(pushed.state.loadingOrActive).toMatchObject({ roundDeadlineAt: 57_000, endsAt: 57_000 });
  expectPushEffects(pushed, 57_000);
  expectPracticePoints(reduce(pushed.state, guess(done, 'g'), 43_000).state, botId);
});

test('a knocked-out last human starts the ordinary AI wait instead of a push', () => {
  let room = join(makeRoom({ settings: lobby(pushSettings).settings }), 'h');
  for (const now of [20, 30]) room = reduce(room, { type: 'add_bot', playerId: 'h' }, now).state;
  let first = activate(start(room));
  for (const { id } of room.settings.bots) {
    first = reduce(first, exactBotGuess(first, id), 11_000).state;
    first = finishBot(first, id, 11_000);
  }
  const results = reduce(first, guess(first, 'h', false), 12_000).state;
  const active = activate(next(results));
  expect(matchProgress(active).damage?.find((p) => p.id === 'h')?.health).toBe(0);
  const last = reduce(active, guess(active, 'h'), 15_000);
  expect(last.ack).toBe('ok');
  expect(last.state.phase).toBe('ROUND_ACTIVE');
  expect(last.state.loadingOrActive).toMatchObject({
    allHumansConfirmedAt: 15_000,
    roundDeadlineAt: 100_000,
    endsAt: 70_000,
  });
  const { matchId, gen, roundNumber } = active;
  expect(last.effects).toContainEqual({
    type: 'schedule_deadline',
    matchId,
    gen,
    kind: 'wait',
    atMs: 70_000,
  });
  expect(last.effects).toContainEqual({
    type: 'set_bot_round_deadline',
    matchId,
    gen,
    roundNumber,
    atMs: 70_000,
  });
  const closed = reduce(last.state, { type: 'deadline_tick', matchId, gen, kind: 'wait' }, 70_000);
  expectPracticePoints(closed.state, 'h');
});
