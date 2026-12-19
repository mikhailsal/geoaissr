import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makeRoom, makeSettings, makeTarget } from '../engine/reduce-test-fixtures.ts';
import { createRoomShell } from '../engine/shell.ts';
import { createQuotaManager } from '../storage/quota.ts';
import { handlePanoLoadedMsg } from './ws-actions.ts';

// Value: protects=the JPEG fallback is unbilled and a prepared HD viewer is counted once;
// fails_when=reported pano telemetry before frame preparation or duplicate messages burn quota; seam=WebSocket action.
test('only a prepared HD viewer debits panorama quota once in NMPZ', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-sec-nmpz-'));
  const quota = createQuotaManager(path.join(dir, 'quota.json'));
  const initial = makeRoom({ settings: makeSettings({ nmpz: true }) });
  const shell = createRoomShell(initial, {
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
