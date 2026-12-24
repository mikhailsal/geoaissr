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
import { createRoomShell } from '../engine/shell.ts';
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
    const prefix = state.cameraSchedule;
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

function resultShell(initial: RoomState) {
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
