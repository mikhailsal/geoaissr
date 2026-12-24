import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseStartArgs } from '../cli/preflight.ts';
import { createStandaloneImageQuota } from '../cli/quota.ts';
import { buildInitialSettings, buildQuotaSummaryForState } from '../cli/start-runtime.ts';
import { archivedCamera, ensureRoundCamera, planMixedCamera } from '../engine/camera.ts';
import {
  makeRoom,
  makeSettings,
  makeTarget,
  startActiveBotRound,
} from '../engine/reduce-test-fixtures.ts';
import { reduce } from '../engine/reduce.ts';
import { createRoomShell, type ShellDeps } from '../engine/shell.ts';
import type { RoomState } from '../engine/types.ts';
import { handleMapLoadedMsg, syncQuotaToShell } from '../net/ws-actions.ts';
import { createQuotaManager } from '../storage/quota.ts';
import { saveSettings } from '../storage/settings.ts';
import { createRoomQuota, futureStaticRequests } from './runtime-quota.ts';

function withLedger(
  staticRequests: number,
  run: (manager: ReturnType<typeof createQuotaManager>, dir: string) => void,
) {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-dynamic-quota-'));
  try {
    run(
      createQuotaManager(path.join(dir, 'quota.json'), Date.now, { ceilings: { staticRequests } }),
      dir,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function mixedRoom() {
  const state = startActiveBotRound(makeSettings());
  const settings = makeSettings({
    winCondition: 'damage',
    rounds: 20,
    bots: state.settings.bots.map((bot) => ({ ...bot, moveLimit: 2 })),
    cameraModes: ['moving', 'nmpz'],
  });
  return { ...state, settings, cameraSchedule: planMixedCamera(settings) };
}

test('dynamic leases renew once per round, expose the next price and cannot spend a peer hold', () => {
  withLedger(66, (base) => {
    const room = createRoomQuota(base, () => undefined);
    const peer = createRoomQuota(base, () => undefined);
    const state = mixedRoom();
    const quote = (s: RoomState) => buildQuotaSummaryForState(room.manager, s);
    expect(quote({ ...state, phase: 'LOBBY', roundNumber: 0 })).toMatchObject({
      sufficient: true,
      staticWorstCase: 32,
    });
    room.observe(state);
    expect(futureStaticRequests(state)).toBe(0);
    expect(room.manager.tryReserveStatic(32)).toBe(true);
    room.observe({ ...state, gen: state.gen + 1 });
    expect(room.manager.tryReserveStatic(1)).toBe(false);
    const first: RoomState = { ...state, phase: 'ROUND_RESULTS' };
    room.observe(first);
    expect(quote(first)).toMatchObject({ sufficient: true, staticWorstCase: 2, panoWorstCase: 0 });
    const second = ensureRoundCamera({ ...state, roundNumber: 2 }, 2);
    room.observe(second);
    expect(room.manager.tryReservePanorama?.(1)).toBe(false);
    expect(room.manager.tryReserveStatic(2)).toBe(true);
    const results: RoomState = { ...second, phase: 'ROUND_RESULTS' };
    room.observe(results);
    expect(quote(results)).toMatchObject({ sufficient: true, staticWorstCase: 32 });
    peer.observe(state);
    expect(quote(results).sufficient).toBe(false);
    peer.dispose();
    expect(quote(results).sufficient).toBe(true);
    room.observe({ ...second, roundNumber: 3 });
    expect(room.manager.tryReserveStatic(32)).toBe(true);
    expect(base.getState().staticRequests).toBe(66);
    room.dispose();
  });
});

test('standalone dynamic games can spend the current allowance without funding future cameras', () => {
  withLedger(32, (base) => {
    const state = mixedRoom();
    const room = createStandaloneImageQuota(base);
    room.observe(state);
    expect(room.manager.tryReservePanorama?.(32)).toBe(true);
    const results = { ...state, phase: 'ROUND_RESULTS' as const };
    expect(buildQuotaSummaryForState(room.manager, results)).toMatchObject({
      sufficient: false,
      staticWorstCase: 2,
    });
  });
});

test('shuffled cameras extend in whole cycles past R20, but only scored rounds reach the archive', () => {
  const settings = makeSettings({
    winCondition: 'score',
    rounds: 1,
    cameraShuffle: true,
    cameraModes: ['moving', 'nmpz', 'blink'],
  });
  let state = makeRoom({ settings, cameraSchedule: planMixedCamera(settings) });
  for (let round = 1; round <= 23; round++) {
    const prefix = state.cameraSchedule?.slice();
    state = ensureRoundCamera(state, round);
    expect(state.cameraSchedule?.slice(0, prefix?.length)).toEqual(prefix);
    expect(state.cameraSchedule?.[round]).toBeDefined();
    expect(ensureRoundCamera(state, round)).toBe(state);
    state.playedRounds.push({
      roundNumber: round,
      target: makeTarget(round),
      humanWaitMs: null,
      entriesByParticipant: {},
      botTelemetry: [],
      humansMeanScore: 0,
      aiMeanScore: 0,
    });
  }
  const modes = state.cameraSchedule ?? [];
  for (let i = 0; i < modes.length; i += 3) {
    expect(new Set(modes.slice(i, i + 3))).toEqual(new Set(settings.cameraModes));
    if (i) expect(modes[i]).not.toBe(modes[i - 1]);
  }
  expect(archivedCamera(state).cameraSchedule).toEqual(modes.slice(0, 23));
  const fixed = { ...settings, winCondition: 'rounds' as const };
  expect(planMixedCamera(fixed, state)).toHaveLength(1);
});

function resultShell(
  initial: RoomState,
  overrides: Partial<Pick<ShellDeps, 'recalculateQuotaSummary' | 'prepareRound'>> = {},
) {
  return createRoomShell(initial, {
    saveSettings: () => undefined,
    confirmQuotaReset: () => Promise.resolve(initial.quotaSummary),
    prepareRound: () => Promise.resolve(makeTarget()),
    startBotProcesses: () => undefined,
    releaseBotObserve: () => undefined,
    stopBotProcess: () => undefined,
    stopAllBots: () => undefined,
    clearRoundImages: () => undefined,
    clearThumbs: () => undefined,
    appendMatchRecord: () => Promise.resolve(),
    logRoundEnd: () => undefined,
    ...overrides,
  });
}

test('live quota sync prices R22 and limits map reports per round, not by dormant rounds', () => {
  withLedger(2, (quotaManager) => {
    const first = mixedRoom();
    const initial = ensureRoundCamera({ ...first, roundNumber: 21, phase: 'ROUND_RESULTS' }, 21);
    const shell = resultShell(initial);
    try {
      syncQuotaToShell(shell, quotaManager);
      expect(shell.getState().quotaSummary).toMatchObject({ staticWorstCase: 2, sufficient: true });
      const counts = new Map<string, number>();
      const send = (seq: number) =>
        handleMapLoadedMsg({
          shell,
          quotaManager,
          playerId: 'h',
          fakeMode: false,
          connId: String(seq),
          countedMapCountsByMatchPlayer: counts,
          countedMapKindsByConnId: new Map(),
          msg: { type: 'map_loaded', kind: 'guess', seq },
        });
      for (const seq of [1, 2, 3]) expect(send(seq)).toBe('ok');
      expect(quotaManager.getState().mapLoads).toBe(2);
    } finally {
      shell.dispose();
    }
  });
});

test('startup keeps saved growth after the dormant fixed round count', () => {
  withLedger(32, (_, dir) => {
    const file = path.join(dir, 'settings.json');
    saveSettings(
      file,
      makeSettings({ winCondition: 'score', rounds: 1, roundGrowthStartRound: 9 }),
    );
    const { settings } = buildInitialSettings({
      settingsFile: file,
      cli: parseStartArgs([]),
      availableHarnesses: [],
      fakeMode: true,
    });
    expect(settings.roundGrowthStartRound).toBe(9);
  });
});

function unattendedPreview(winCondition: 'score' | 'rounds' = 'score') {
  const active = startActiveBotRound(makeSettings({ winCondition, pauseEveryRounds: 0 }));
  const { matchId, gen } = active;
  const preview = reduce(
    active,
    { type: 'deadline_tick', matchId, gen, kind: 'round' },
    110_000,
  ).state;
  const away = reduce(preview, { type: 'player_disconnect', playerId: 'h' }, 111_000).state;
  const waiting = reduce(
    away,
    { type: 'deadline_tick', matchId, gen: away.gen, kind: 'results' },
    116_000,
  ).state;
  expect(waiting.results).toMatchObject({ autoAdvance: true, awaitingPlayers: true });
  return waiting;
}

const guestArrival = {
  type: 'player_join',
  playerId: 'g',
  name: 'Гость',
  color: 'p-2',
  secret: 'guest',
  isHost: false,
} as const;

test('a new guest cannot wake a standalone preview with map quota for only one human', () => {
  withLedger(1000, (base) => {
    base.recordMapLoad(base.getCeilings().mapLoads - 2);
    const { manager } = createStandaloneImageQuota(base);
    const waiting = unattendedPreview();
    const quote = (state: RoomState) => buildQuotaSummaryForState(manager, state);
    expect(quote(waiting)).toMatchObject({ sufficient: true, mapWorstCase: 2 });
    let preparations = 0;
    const shell = resultShell(waiting, {
      recalculateQuotaSummary: quote,
      prepareRound: () => {
        preparations++;
        return Promise.resolve(makeTarget(2));
      },
    });
    try {
      shell.dispatch(guestArrival);
      expect(shell.getState()).toMatchObject({
        phase: 'ROUND_RESULTS',
        playerOrder: ['h', 'g'],
        results: { autoAdvance: false, awaitingPlayers: false },
        quotaSummary: { sufficient: false, mapWorstCase: 4 },
      });
      expect(preparations).toBe(0);
    } finally {
      shell.dispose();
    }
  });
});

for (const arrival of [
  guestArrival,
  { type: 'player_reconnect', playerId: 'h', isHost: true },
  { type: 'player_reclaim_nick', oldPlayerId: 'h', playerId: 'new', newSecret: 'fresh' },
] as const) {
  test(`pending quota confirmation blocks ${arrival.type} and manual retry until cleared`, () => {
    const waiting = unattendedPreview();
    let needsResetConfirm = true;
    const shell = resultShell(waiting, {
      recalculateQuotaSummary: (state) => {
        expect(state.players[arrival.playerId]?.connected).toBe(true);
        return { ...waiting.quotaSummary, sufficient: true, needsResetConfirm };
      },
    });
    try {
      shell.dispatch(arrival);
      expect(shell.getState()).toMatchObject({
        phase: 'ROUND_RESULTS',
        quotaSummary: { needsResetConfirm: true },
        results: { autoAdvance: false, awaitingPlayers: false },
      });
      if (arrival.type === 'player_join') {
        shell.dispatch({ type: 'player_reconnect', playerId: 'h', isHost: true });
      }
      const playerId = arrival.type === 'player_reclaim_nick' ? 'new' : 'h';
      const retry = { type: 'next_round', playerId, roundNumber: 1, force: true } as const;
      expect(shell.dispatch(retry)).toBe('invalid');
      expect(shell.getState().phase).toBe('ROUND_RESULTS');
      needsResetConfirm = false;
      expect(shell.dispatch(retry)).toBe('ok');
      expect(shell.getState().phase).toBe('ROUND_LOADING');
    } finally {
      shell.dispose();
    }
  });
}

test('fixed previews retain their existing reservation on arrival', () => {
  const shell = resultShell(unattendedPreview('rounds'), {
    recalculateQuotaSummary: () => {
      throw new Error('Unexpected fixed-round quota refresh');
    },
  });
  try {
    shell.dispatch(guestArrival);
    expect(shell.getState()).toMatchObject({ phase: 'ROUND_LOADING', roundNumber: 2 });
  } finally {
    shell.dispose();
  }
});
