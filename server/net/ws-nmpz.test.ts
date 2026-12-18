import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makeRoom, makeSettings, makeTarget } from '../engine/reduce-test-fixtures.ts';
import { createRoomShell } from '../engine/shell.ts';
import { createQuotaManager } from '../storage/quota.ts';
import { handlePanoLoadedMsg } from './ws-actions.ts';

// Value: protects=an NMPZ still marks a human ready without charging for an interactive load;
// fails_when=reported pano telemetry burns quota or readiness is dropped; seam=WebSocket action to room shell.
test('counted pano telemetry does not debit an NMPZ round', () => {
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
    const ack = handlePanoLoadedMsg({
      shell,
      quotaManager: quota,
      fakeMode: false,
      countedPanoKeys,
      playerId: 'host',
      msg: { type: 'pano_loaded', seq: 1, roundNumber: 1, countedLoad: true },
    });
    expect(ack).toBe('ok');
    expect(shell.getState().players.host?.panoLoaded).toBe(true);
    expect(quota.getState().panoLoads).toBe(0);
    expect(countedPanoKeys.size).toBe(0);
  } finally {
    shell.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});
