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

// Value: protects=the game starts a one-process Intuit fallback when the Detective's eyes harness
// is unavailable, with a locked camera and preserved lobby preference; seam=room shell runner launch.
test('NMPZ launches a configured Detective as Intuit without needing its eyes harness', () => {
  const seeded = reduce(lobby(), { type: 'add_bot', playerId: 'host' }, 1).state;
  const slot = seeded.settings.bots[0];
  if (!slot) throw new Error('Missing bot slot');
  const state = {
    ...seeded,
    availableHarnesses: seeded.availableHarnesses.filter((h) => h.id === slot.harness),
    settings: {
      ...seeded.settings,
      bots: [
        {
          ...slot,
          playStyle: 'detective' as const,
          budgetSec: 120,
          eyes: { harness: 'agy' as const, model: 'x' },
        },
      ],
    },
  };
  expect(computeStartBlockedReasons(state)).toHaveLength(1);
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
    expect(shell.getView('host').active?.botProgress[0]?.playStyle).toBeUndefined();
    expect(launches).toHaveLength(1);
    expect(launches[0]).toMatchObject({
      target,
      moveEnabled: false,
      styleFallbacks: { [slot.id]: 'nmpz' },
    });
    expect(launches[0]?.bots).toHaveLength(1);
    expect(launches[0]?.bots[0]).toMatchObject({
      id: slot.id,
      harness: slot.harness,
      playStyle: 'intuit',
    });
    expect(shell.dispatch({ ...msg, patch: { nmpz: false } })).toBe('forbidden');
    expect(shell.getView('host').nmpz).toBe(true);
  } finally {
    shell.dispose();
  }
});
