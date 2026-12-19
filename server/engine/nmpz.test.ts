import { expect, test } from 'bun:test';
import { makeRoom, makeSettings, makeTarget } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { createRoomShell, type ShellDeps } from './shell.ts';
import type { RoomState, RoundTarget } from './types.ts';
import { computeStartBlockedReasons } from './view.ts';

function lobby(): RoomState {
  const base = makeRoom({ settings: makeSettings({ rounds: 2, roundDurationSec: 120 }) });
  return reduce(
    base,
    {
      type: 'player_join',
      playerId: 'host',
      secret: 'h',
      name: 'Хост',
      color: 'p-1',
      isHost: true,
    },
    0,
  ).state;
}

const target: RoundTarget = {
  ...makeTarget(),
  nmpzFrame: { heading: 70, width: 448, height: 252, url: '/thumb/frame', jpeg: Buffer.from([1]) },
};

// Value: protects=the game keeps both Detective roles and their harness requirements in NMPZ,
// with a locked camera and preserved lobby preference; seam=room shell runner launch.
test('NMPZ keeps Detective and still requires the eyes harness', () => {
  const seeded = reduce(lobby(), { type: 'add_bot', playerId: 'host' }, 1).state;
  const slot = seeded.settings.bots[0];
  if (!slot) throw new Error('Missing bot slot');
  const state = {
    ...seeded,
    settings: {
      ...seeded.settings,
      bots: [
        {
          ...slot,
          playStyle: 'detective' as const,
          budgetSec: 120,
          eyes: { harness: 'codex' as const, model: 'gpt-6-luna' },
        },
      ],
    },
  };
  expect(
    computeStartBlockedReasons({
      ...state,
      settings: { ...state.settings, nmpz: true },
      availableHarnesses: state.availableHarnesses.filter((h) => h.id !== 'codex'),
    }),
  ).toHaveLength(1);
  const launches: Parameters<ShellDeps['startBotProcesses']>[0][] = [];
  const shell = createRoomShell(state, {
    now: () => 0,
    saveSettings: () => undefined,
    confirmQuotaReset: () => Promise.resolve(state.quotaSummary),
    prepareRound: () => Promise.resolve(target),
    startBotProcesses: (opts) => {
      launches.push(opts);
    },
    releaseBotObserve: () => undefined,
    stopBotProcess: () => undefined,
    stopAllBots: () => undefined,
    clearRoundImages: () => undefined,
    clearThumbs: () => undefined,
    appendMatchRecord: () => Promise.resolve(),
    logRoundEnd: () => undefined,
  });
  try {
    const msg = { type: 'update_lobby', playerId: 'host', patch: { nmpz: true } } as const;
    expect(shell.dispatch(msg)).toBe('ok');
    expect(computeStartBlockedReasons(shell.getState())).toEqual([]);
    expect(shell.dispatch({ type: 'start_match', playerId: 'host' })).toBe('ok');
    const { matchId, gen } = shell.getState();
    shell.dispatch({ type: 'round_prepared', matchId, gen, roundNumber: 1, target });
    shell.dispatch({ type: 'pano_loaded', playerId: 'host', roundNumber: 1 });
    shell.dispatch({ type: 'countdown_done', matchId, gen });
    expect(shell.getState().phase).toBe('ROUND_ACTIVE');
    expect(shell.getState().settings.bots[0]?.playStyle).toBe('detective');
    expect(shell.getView('host').active?.botProgress).toEqual([
      expect.objectContaining({ id: slot.id, moveLimit: 0, turnsUsed: 0 }),
    ]);
    expect(shell.getView('host').active?.botProgress[0]?.playStyle).toBe('detective');
    expect(launches).toHaveLength(1);
    expect(launches[0]).toMatchObject({
      target,
      moveEnabled: false,
      styleFallbacks: {},
    });
    expect(launches[0]?.bots).toHaveLength(1);
    expect(launches[0]?.bots[0]).toMatchObject({
      id: slot.id,
      harness: slot.harness,
      playStyle: 'detective',
      eyes: { harness: 'codex', model: 'gpt-6-luna' },
    });
    expect(shell.dispatch({ ...msg, patch: { nmpz: false } })).toBe('forbidden');
    expect(shell.getView('host').nmpz).toBe(true);
  } finally {
    shell.dispose();
  }
});

// Value: protects=only the host's explicit retry can spend unreserved Static quota;
// fails_when=normal preparation uses the retry path or retry drops the NMPZ frame; seam=engine effects.
test('the host’s NMPZ retry is marked only after a failed frame load', () => {
  const base = lobby();
  const start = reduce(
    { ...base, settings: { ...base.settings, nmpz: true } },
    {
      type: 'start_match',
      playerId: 'host',
    },
    1,
  );
  expect(start.effects.find((effect) => effect.type === 'prepare_round')).not.toHaveProperty(
    'manualRetry',
  );
  const { matchId, gen } = start.state;
  const retry = { type: 'retry_round', playerId: 'host', gen } as const;
  expect(reduce(start.state, retry, 2).ack).toBe('invalid');
  const failed = reduce(
    start.state,
    {
      type: 'round_prep_failed',
      matchId,
      gen,
      roundNumber: 1,
      reason: 'HTTP 503',
    },
    3,
  );
  expect(reduce(failed.state, { ...retry, playerId: 'guest' }, 4).ack).toBe('forbidden');
  const result = reduce(failed.state, retry, 4);
  expect(result.ack).toBe('ok');
  expect(result.effects.find((effect) => effect.type === 'prepare_round')).toMatchObject({
    gen: gen + 1,
    roundNumber: 1,
    manualRetry: true,
    nmpzSize: { width: 320, height: 180 },
  });
});

// Value: protects=round-end logging does not persist provider JPEG bytes while keeping target metadata;
// fails_when=the effects pipeline passes the full in-memory NMPZ target to the logger; seam=round completion.
test('the round-end log receives only target metadata in NMPZ', () => {
  const base = lobby();
  let state = reduce(
    { ...base, settings: { ...base.settings, nmpz: true } },
    { type: 'start_match', playerId: 'host' },
    1,
  ).state;
  const { matchId, gen } = state;
  state = reduce(state, { type: 'round_prepared', matchId, gen, roundNumber: 1, target }, 2).state;
  state = reduce(state, { type: 'pano_loaded', playerId: 'host', roundNumber: 1 }, 3).state;
  state = reduce(state, { type: 'countdown_done', matchId, gen }, 10_000).state;
  expect(state.phase).toBe('ROUND_ACTIVE');
  const finished = reduce(
    state,
    {
      type: 'submit_guess',
      playerId: 'host',
      roundNumber: 1,
      lat: target.lat,
      lng: target.lng,
    },
    10_001,
  );
  expect(finished.state.phase).toBe('ROUND_RESULTS');
  const log = finished.effects.find((effect) => effect.type === 'log_round_end');
  expect(log?.target).toEqual(makeTarget());
});
