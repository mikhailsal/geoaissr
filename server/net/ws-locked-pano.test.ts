import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makeSettings, makeTarget, startActiveBotRound } from '../engine/reduce-test-fixtures.ts';
import { createRoomShell } from '../engine/shell.ts';
import { RevisitUnavailable, type RoomState } from '../engine/types.ts';
import { matchHumanCapacity } from '../rooms/activity.ts';
import { createRoomQuota, quotaOptions } from '../rooms/runtime-quota.ts';
import { createQuotaManager } from '../storage/quota.ts';
import { handlePanoLoadedMsg } from './ws-actions.ts';
import { LockedMounts } from './ws-locked-pano.ts';

function lockedTarget(index: number) {
  return {
    ...makeTarget(index),
    opening: { heading: 137, pitch: 0, horizontalFov: 180 },
    nmpzFrame: { heading: 137, width: 640, height: 360, url: '', jpeg: Buffer.alloc(0) },
  };
}

function withReplacements(state: RoomState) {
  const candidate = (index: number) => ({
    ...lockedTarget(index),
    key: String(index),
    previousByProfile: {},
  });
  state.dejavu = {
    profiles: { h: 'profile-h' },
    pending: candidate(1),
    remaining: [candidate(2), candidate(3)],
  };
  const host = state.players.h;
  const active = state.loadingOrActive;
  if (!host || !active) throw new Error('Missing initial seat');
  host.profileId = 'profile-h';
  host.panoLoaded = false;
  state.phase = 'ROUND_LOADING';
  active.countdownStartsAt = null;
}

function lockedRound(replacements: boolean) {
  const state = startActiveBotRound(makeSettings({ nmpz: true }), lockedTarget(1));
  state.settings = makeSettings({ rounds: 1, nmpz: true, map: 'dejavu' });
  state.dejavu = { profiles: { h: 'profile-h' }, remaining: [] };
  state.dejavuLockedOnly = true;
  if (replacements) withReplacements(state);
  return createRoomShell(state, {
    saveSettings: () => undefined,
    confirmQuotaReset: () => Promise.resolve(state.quotaSummary),
    prepareRound: ({ nmpzSize, revisit }) => {
      if (!nmpzSize || !revisit) return Promise.reject(new RevisitUnavailable());
      return Promise.resolve(lockedTarget(revisit.fakeSceneIndex + 1));
    },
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

function fixture(panoLoads: number, replacements = false) {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-locked-'));
  const file = path.join(dir, 'quota.json');
  const quotaManager = createQuotaManager(file, Date.now, { ceilings: { panoLoads } });
  const shell = lockedRound(replacements);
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

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

async function replaceTwice(f: ReturnType<typeof fixture>) {
  const { ctx, mounts, request } = f;
  const { shell } = ctx;
  for (const seq of [1, 2]) {
    const { gen, loadingOrActive } = shell.getState();
    expect(mounts.reserve(ctx, 'h', { ...request('a', seq), gen })).toBe('ok');
    shell.dispatch({
      type: 'client_error',
      source: 'pano',
      code: 'ZERO_RESULTS',
      message: 'missing',
      playerId: 'h',
      gen,
    });
    await settle();
    expect(shell.getState().gen).toBe(gen + 1);
    expect(shell.getState().loadingOrActive?.target?.panoId).not.toBe(
      loadingOrActive?.target?.panoId,
    );
    expect(shell.getState().roundNumber).toBe(1);
  }
  const { matchId, gen } = shell.getState();
  return { matchId, gen };
}

// Value: protects=server-confirmed replacements; fails_when=the third view cannot mount
// or reloads bypass the constructor cap; seam=real mount gate and shell revalidation.
test('two confirmed missing locked views still allow a paid replacement and one remount', async () => {
  const f = fixture(10, true);
  const { ctx, mounts, request } = f;
  try {
    const identity = await replaceTwice(f);
    const fresh = { ...request('a', 3), ...identity };
    expect(mounts.reserve(ctx, 'h', fresh)).toBe('ok');
    expect(mounts.reserve(ctx, 'h', fresh)).toBe('ok');
    expect(ctx.quotaManager.getState().panoLoads).toBe(3);
    ctx.shell.dispatch({ type: 'pano_loaded', playerId: 'h', roundNumber: 1 });
    ctx.shell.dispatch({ type: 'countdown_done', ...identity });
    expect(ctx.shell.getState().phase).toBe('ROUND_ACTIVE');
    expect(mounts.reserve(ctx, 'h', { ...request('b', 4), ...identity })).toBe('ok');
    expect(mounts.reserve(ctx, 'h', { ...request('c', 5), ...identity })).toBe('invalid');
    expect(createQuotaManager(f.file).getState().panoLoads).toBe(4);
  } finally {
    f.dispose();
  }
});

// Value: protects=other seats and rooms; fails_when=a replacement spends leased quota,
// scores a blank round, or cannot retry once capacity returns; seam=pooled runtime.
test('a denied locked replacement pauses until uncommitted capacity is available', async () => {
  const f = fixture(4 * matchHumanCapacity(0), true);
  const { ctx, mounts, request } = f;
  const lease = createRoomQuota(ctx.quotaManager, () => undefined);
  const peer = createRoomQuota(ctx.quotaManager, () => undefined);
  const pooled = { ...ctx, quotaManager: lease.manager };
  const { shell } = ctx;
  try {
    lease.observe(shell.getState());
    peer.observe(shell.getState());
    const identity = await replaceTwice({ ...f, ctx: pooled });
    expect(mounts.reserve(pooled, 'h', { ...request('a', 3), ...identity })).toBe('invalid');
    expect(shell.getState().loadingOrActive?.prepError).toContain('квоту');
    shell.dispatch({ type: 'pano_load_timeout', ...identity });
    expect(shell.getState().loadingOrActive?.countdownStartsAt).toBeNull();
    shell.dispatch({ type: 'countdown_done', ...identity });
    expect(shell.getState().phase).toBe('ROUND_LOADING');
    expect(ctx.quotaManager.getState().panoLoads).toBe(2);
    peer.dispose();
    expect(shell.dispatch({ type: 'retry_round', playerId: 'h', gen: identity.gen })).toBe('ok');
    await settle();
    expect(mounts.reserve(pooled, 'h', { ...request('a', 4), gen: shell.getState().gen })).toBe(
      'ok',
    );
    expect(ctx.quotaManager.getState().panoLoads).toBe(3);
  } finally {
    peer.dispose();
    lease.dispose();
    f.dispose();
  }
});

// Value: protects=per-view cap; fails_when=retrying a failed reload resets the allowance
// or an already scheduled countdown starts a blank game; seam=loading guard and host retry.
test('a third reload cannot buy a fresh allowance by retrying the same locked view', async () => {
  const f = fixture(10, true);
  const { ctx, mounts, request } = f;
  const { shell } = ctx;
  try {
    const { matchId, gen } = shell.getState();
    expect(mounts.reserve(ctx, 'h', request('a', 1))).toBe('ok');
    expect(mounts.reserve(ctx, 'h', request('b', 2))).toBe('ok');
    shell.dispatch({ type: 'pano_loaded', playerId: 'h', roundNumber: 1 });
    expect(shell.getState().loadingOrActive?.countdownStartsAt).toBeNumber();
    expect(mounts.reserve(ctx, 'h', request('c', 3))).toBe('invalid');
    shell.dispatch({ type: 'countdown_done', matchId, gen });
    expect(shell.getState().phase).toBe('ROUND_LOADING');
    expect(shell.dispatch({ type: 'retry_round', playerId: 'h', gen })).toBe('ok');
    await settle();
    expect(shell.getState().loadingOrActive?.target?.panoId).toBe('pano-1');
    expect(mounts.reserve(ctx, 'h', { ...request('a', 4), gen: gen + 1 })).toBe('invalid');
    expect(ctx.quotaManager.getState().panoLoads).toBe(2);
  } finally {
    f.dispose();
  }
});
