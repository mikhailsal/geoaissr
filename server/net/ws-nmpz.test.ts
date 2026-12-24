import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makeRoom, makeSettings, makeTarget } from '../engine/reduce-test-fixtures.ts';
import { createRoomShell } from '../engine/shell.ts';
import { createQuotaManager } from '../storage/quota.ts';
import { resolveAppPaths } from '../paths.ts';
import { installGuard } from '../storage/write-contract.ts';
import { Barrier } from '../storage/barrier.ts';
import { handleMapLoadedMsg, handlePanoLoadedMsg } from './ws-actions.ts';

function loadShell(nmpz: boolean) {
  const initial = makeRoom({ settings: makeSettings({ nmpz }) });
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

// Value: protects=the JPEG fallback is unbilled and a prepared HD viewer is counted once;
// fails_when=reported pano telemetry before frame preparation or duplicate messages burn quota; seam=WebSocket action.
test('only a prepared HD viewer debits panorama quota once in NMPZ', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-sec-nmpz-'));
  const quota = createQuotaManager(path.join(dir, 'quota.json'));
  const shell = loadShell(true);
  try {
    shell.dispatch({
      type: 'player_join',
      playerId: 'host',
      name: 'Host',
      secret: 'h',
      color: 'p-1',
      isHost: true,
    });
    expect(shell.dispatch({ type: 'start_match', playerId: 'host' })).toBe('ok');
    expect(shell.getState().phase).toBe('ROUND_LOADING');
    const countedPanoKeys = new Set<string>();
    const send = (seq: number, countedLoad: boolean) =>
      handlePanoLoadedMsg({
        shell,
        quotaManager: quota,
        fakeMode: false,
        countedPanoKeys,
        playerId: 'host',
        msg: { type: 'pano_loaded', seq, roundNumber: 1, countedLoad },
      });
    expect(send(1, true)).toBe('ok');
    expect(shell.getState().players.host?.panoLoaded).toBe(true);
    expect(quota.getState().panoLoads).toBe(0);
    expect(countedPanoKeys.size).toBe(0);
    const { matchId, gen } = shell.getState();
    const target = {
      ...makeTarget(),
      nmpzFrame: {
        heading: 137,
        width: 640,
        height: 360,
        url: '/thumb/random',
        jpeg: Buffer.from([0]),
      },
    };
    shell.dispatch({ type: 'round_prepared', matchId, gen, roundNumber: 1, target });
    expect(shell.getView('host').loading?.nmpzFrame).toEqual({
      heading: 137,
      width: 640,
      height: 360,
      url: '/thumb/random',
      panoramaId: target.panoId,
    });
    expect(send(2, false)).toBe('ok');
    expect(quota.getState().panoLoads).toBe(0);
    expect(send(3, true)).toBe('ok');
    expect(send(4, true)).toBe('ok');
    expect(quota.getState().panoLoads).toBe(1);
    expect(countedPanoKeys.size).toBe(1);
  } finally {
    shell.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=already incurred browser charges when usage projection fails; fails_when=loads are acknowledged, lost or double counted after retry;
// why_new=static reservations precede billing whereas these notifications follow it; seam=none; no_claim=external provider counters.
test('a rejected usage journal keeps incurred loads exactly once across restart', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-browser-usage-'));
  const paths = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: path.join(dir, 'config'),
    GEOAISSR_DATA_DIR: dir,
  });
  const quotaManager = createQuotaManager(paths.quotaFile, Date.now, {
    apiUsageFile: paths.apiUsageFile,
  });
  const release = installGuard(paths, {
    barrier: new Barrier(),
    beforeProfile() {},
    beforeEnrollment: () => Promise.resolve(),
    project: (store, data) => (store === 'usage' ? null : data),
  });
  const shell = loadShell(false);
  try {
    const playerId = 'host';
    shell.dispatch({
      type: 'player_join',
      playerId,
      name: 'Host',
      secret: 'h',
      color: 'p-1',
      isHost: true,
    });
    expect(shell.dispatch({ type: 'start_match', playerId })).toBe('ok');
    const common = { shell, playerId, quotaManager, fakeMode: false };
    const pano = {
      ...common,
      countedPanoKeys: new Set<string>(),
      msg: { type: 'pano_loaded', seq: 1, roundNumber: 1, countedLoad: true } as const,
    };
    const map = {
      ...common,
      connId: 'tab',
      countedMapKindsByConnId: new Map<string, Set<string>>(),
      countedMapCountsByMatchPlayer: new Map<string, number>(),
      msg: { type: 'map_loaded', seq: 2, kind: 'guess' } as const,
    };
    for (let i = 0; i < 2; i++) {
      expect(handlePanoLoadedMsg(pano)).toBe('invalid');
      expect(shell.getState().players.host?.panoLoaded).toBe(true);
      expect(shell.getState().quotaWarning).toBeTruthy();
      expect(handleMapLoadedMsg(map)).toBe('invalid');
    }
    expect(quotaManager.needsResetConfirm()).toBe(true);
    expect(createQuotaManager(paths.quotaFile).getState()).toMatchObject({
      panoLoads: 1,
      mapLoads: 1,
    });
  } finally {
    release();
    shell.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=the locked SDK view is billed once even when a separate bot JPEG exists;
// fails_when=the client sees no panorama id or a duplicate message spends the next load.
test('wide opening projects and bills the locked panorama alongside the fixed bot frame', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-locked-'));
  const quota = createQuotaManager(path.join(dir, 'quota.json'));
  const shell = loadShell(true);
  try {
    shell.dispatch({
      type: 'player_join',
      playerId: 'host',
      name: 'Host',
      secret: 'h',
      color: 'p-1',
      isHost: true,
    });
    expect(shell.dispatch({ type: 'start_match', playerId: 'host' })).toBe('ok');
    const { matchId, gen } = shell.getState();
    const target = {
      ...makeTarget(),
      opening: { heading: 137, pitch: 0, horizontalFov: 180 },
      nmpzFrame: {
        heading: 137,
        width: 640,
        height: 360,
        url: '/thumb/bot',
        jpeg: Buffer.from([0]),
      },
    };
    shell.dispatch({ type: 'round_prepared', matchId, gen, roundNumber: 1, target });
    expect(shell.getView('host').loading).toMatchObject({
      opening: target.opening,
      panoId: target.panoId,
      nmpzFrame: { panoramaId: target.panoId },
    });
    const countedPanoKeys = new Set<string>();
    for (const seq of [1, 2]) {
      handlePanoLoadedMsg({
        shell,
        quotaManager: quota,
        fakeMode: false,
        countedPanoKeys,
        playerId: 'host',
        msg: { type: 'pano_loaded', seq, roundNumber: 1, countedLoad: true },
      });
    }
    expect(quota.getState().panoLoads).toBe(1);
  } finally {
    shell.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});
