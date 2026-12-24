import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makeSettings, makeTarget, startActiveBotRound } from '../engine/reduce-test-fixtures.ts';
import { createRoomShell } from '../engine/shell.ts';
import { createRoomQuota, quotaOptions } from '../rooms/runtime-quota.ts';
import { createQuotaManager } from '../storage/quota.ts';
import { handlePanoLoadedMsg } from './ws-actions.ts';
import { LockedMounts } from './ws-locked-pano.ts';

function lockedRound() {
  const state = startActiveBotRound(makeSettings({ nmpz: true }), {
    ...makeTarget(),
    opening: { heading: 137, pitch: 0, horizontalFov: 180 },
    nmpzFrame: { heading: 137, width: 640, height: 360, url: '', jpeg: Buffer.alloc(0) },
  });
  state.settings = makeSettings({ rounds: 1, nmpz: true, map: 'dejavu' });
  state.dejavu = { profiles: { h: 'profile-h' }, remaining: [] };
  state.dejavuLockedOnly = true;
  return createRoomShell(state, {
    saveSettings: () => undefined,
    confirmQuotaReset: () => Promise.resolve(state.quotaSummary),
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

function fixture(panoLoads: number) {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-locked-'));
  const file = path.join(dir, 'quota.json');
  const quotaManager = createQuotaManager(file, Date.now, { ceilings: { panoLoads } });
  const shell = lockedRound();
  const mounts = new LockedMounts();
  const ctx = { shell, quotaManager, fakeMode: false };
  const { matchId, gen, roundNumber } = shell.getState();
  const request = (id: string, seq: number) => ({
    type: 'reserve_locked_pano' as const,
    matchId,
    gen,
    roundNumber,
    seq,
    viewerId: 'h',
    mountId: id.repeat(32),
  });
  return {
    ctx,
    mounts,
    request,
    file,
    dispose() {
      shell.dispose();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

// Value: protects=real constructor purchases, not socket or readiness counts;
// fails_when=retries debit twice, a reload is free or a third constructor is approved; seam=room ledger.
test('locked mounts debit once per nonce, persist both purchases and stop at the round allowance', () => {
  const f = fixture(10);
  const { ctx, mounts, request } = f;
  try {
    const preflight = ctx.quotaManager.canStartMatch(quotaOptions(ctx.shell.getState()));
    expect(preflight.worstCase.panoLoads).toBe(2);
    expect(preflight.worstCase.staticRequests).toBe(0);
    expect(mounts.reserve(ctx, 'h', request('a', 1))).toBe('ok');
    expect(mounts.reserve(ctx, 'h', request('a', 2))).toBe('ok');
    const countedPanoKeys = new Set<string>();
    for (const seq of [3, 4]) {
      expect(
        handlePanoLoadedMsg({
          ...ctx,
          countedPanoKeys,
          playerId: 'h',
          msg: { type: 'pano_loaded', roundNumber: 1, countedLoad: true, seq },
        }),
      ).toBe('ok');
    }
    expect(ctx.quotaManager.getState().panoLoads).toBe(1);
    expect(mounts.reserve(ctx, 'h', request('b', 5))).toBe('ok');
    expect(mounts.reserve(ctx, 'h', request('c', 6))).toBe('invalid');
    expect(createQuotaManager(f.file).getState().panoLoads).toBe(2);
  } finally {
    f.dispose();
  }
});

// Value: protects=stale requests, seat binding and shared SDK headroom;
// fails_when=a nonparticipant can spend or a peer's load lets a reload exceed the cap; seam=pooled manager.
test('locked reconnect respects a consumed SDK ceiling, even with a valid seat', () => {
  const f = fixture(2);
  const { ctx, mounts, request } = f;
  const lease = createRoomQuota(ctx.quotaManager, () => undefined);
  const pooled = { ...ctx, quotaManager: lease.manager };
  try {
    lease.observe(ctx.shell.getState());
    expect(mounts.reserve(pooled, 'guest', request('a', 1))).toBe('forbidden');
    expect(mounts.reserve(pooled, 'h', { ...request('a', 2), gen: -1 })).toBe('round_over');
    expect(ctx.quotaManager.getState().panoLoads).toBe(0);
    expect(mounts.reserve(pooled, 'h', request('a', 3))).toBe('ok');
    ctx.quotaManager.recordPanoLoad();
    expect(mounts.reserve(pooled, 'h', request('a', 4))).toBe('ok');
    expect(mounts.reserve(pooled, 'h', request('b', 5))).toBe('invalid');
    expect(ctx.quotaManager.getState().panoLoads).toBe(2);
  } finally {
    lease.dispose();
    f.dispose();
  }
});
