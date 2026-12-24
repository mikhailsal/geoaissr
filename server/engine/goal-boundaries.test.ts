import { expect, test } from 'bun:test';
import { clientMessageSchema, type ClientMessage } from '../../shared/protocol.ts';
import { matchRecordSchema } from '../../shared/storage-schemas.ts';
import { makeRoom, makeSettings, makeTarget } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { buildMatchRecord } from './results.ts';
import type { RoomState } from './types.ts';

function lobby() {
  const settings = makeSettings({
    winCondition: 'damage',
    startingHealth: 1,
    countryBonusEnabled: false,
    roundGrowthEnabled: false,
    pauseEveryRounds: 1,
    cameraModes: ['moving', 'stationary'],
    cameraShuffle: true,
  });
  let state = makeRoom({ settings });
  for (const playerId of ['host', 'guest']) {
    const isHost = playerId === 'host';
    state = reduce(
      state,
      {
        type: 'player_join',
        playerId,
        isHost,
        name: playerId,
        secret: `secret-${playerId}`,
        color: isHost ? 'p-1' : 'p-2',
      },
      10,
    ).state;
  }
  return state;
}

const start = { type: 'start_match', playerId: 'host', legacyLobby: true } as const;
const leave = { type: 'player_disconnect', playerId: 'guest', explicitLeave: true } as const;

test('a disconnected guest retains a damage seat; only an enabled bot can replace a departed guest', () => {
  const away = reduce(lobby(), { ...leave, explicitLeave: false }, 20).state;
  const game = reduce(away, start, 30).state;
  expect(game.phase).toBe('ROUND_LOADING');
  expect(game.damageIds).toEqual(['host', 'guest']);
  expect(game.loadingOrActive?.humanGuesses.guest).toBeDefined();

  const alone = reduce(away, leave, 40).state;
  expect(reduce(alone, start, 50).ack).toBe('invalid');
  const withBot = reduce(alone, { type: 'add_bot', playerId: 'host' }, 60).state;
  const [bot] = withBot.settings.bots;
  if (!bot) throw new Error('Missing second contestant');
  const disabled = { ...withBot.settings, bots: [{ ...bot, enabled: false }] };
  expect(reduce({ ...withBot, settings: disabled }, start, 70).ack).toBe('invalid');
  const bots = reduce(withBot, start, 80).state;
  expect(bots.damageIds).toEqual(['host', bot.id]);
  expect(bots.loadingOrActive?.bots[bot.id]).toBeDefined();
});

test('a forfeit while the first round loads ends play without writing a win', () => {
  const loading = reduce(lobby(), start, 100).state;
  expect(loading.phase).toBe('ROUND_LOADING');
  const final = reduce(loading, leave, 110);
  expect(final.state.phase).toBe('FINAL');
  expect(final.state.playedRounds).toHaveLength(0);
  expect(final.effects.some((effect) => effect.type === 'append_match_record')).toBe(false);
});

function send(state: RoomState, playerId: string, message: ClientMessage, now: number) {
  const parsed = clientMessageSchema.parse(message);
  if (
    parsed.type !== 'pano_loaded' &&
    parsed.type !== 'submit_guess' &&
    parsed.type !== 'next_round'
  ) {
    throw new Error(`Unexpected round action: ${parsed.type}`);
  }
  const result = reduce(state, { ...parsed, playerId }, now);
  if (parsed.type !== 'pano_loaded') expect(result.ack).toBe('ok');
  return result.state;
}

function play(loading: RoomState) {
  const { matchId, gen, roundNumber, playerOrder } = loading;
  const target = makeTarget(roundNumber);
  const now = roundNumber * 20_000;
  let state = reduce(
    loading,
    { type: 'round_prepared', matchId, gen, roundNumber, target },
    now,
  ).state;
  for (const playerId of playerOrder) {
    state = send(
      state,
      playerId,
      { type: 'pano_loaded', seq: now, countedLoad: true, roundNumber },
      now + 100,
    );
  }
  state = reduce(state, { type: 'countdown_done', matchId, gen }, now + 10_000).state;
  expect(state.phase).toBe('ROUND_ACTIVE');
  for (const playerId of playerOrder) {
    const miss = roundNumber === 21 && playerId === 'guest';
    state = send(
      state,
      playerId,
      {
        type: 'submit_guess',
        seq: now + 1,
        roundNumber,
        lat: miss ? -target.lat : target.lat,
        lng: target.lng,
      },
      now + 11_000,
    );
  }
  expect(state.phase).toBe('ROUND_RESULTS');
  return send(
    state,
    'host',
    { type: 'next_round', seq: now + 2, roundNumber, force: true },
    now + 12_000,
  );
}

test('round 21 accepts client actions and survives a finished damage archive round trip', () => {
  let state = reduce(lobby(), start, 100).state;
  for (let round = 1; round <= 21; round++) {
    expect(state.phase).toBe('ROUND_LOADING');
    expect(state.roundNumber).toBe(round);
    state = play(state);
  }
  expect(state.phase).toBe('FINAL');
  const archive = matchRecordSchema.parse(
    JSON.parse(JSON.stringify(buildMatchRecord(state, 450_000))),
  );
  expect(archive).toMatchObject({ completed: true, playedRounds: 21 });
  expect(archive.rounds[20]?.roundNumber).toBe(21);
  expect(archive.rounds[20]?.answers).toHaveLength(2);
  expect(archive.damage?.find((row) => row.id === 'guest')?.eliminatedRound).toBe(21);
  const card = {
    type: 'get_final_bot_card',
    seq: 450_001,
    roundNumber: 21,
    gen: state.gen,
    botId: 'bot',
  } satisfies ClientMessage;
  expect(clientMessageSchema.parse(card)).toEqual(card);
});
