import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createPrepareRound } from '../cli/prepare-round.ts';
import { createStandaloneImageQuota } from '../cli/quota.ts';
import { makeRoom, makeSettings, makeTarget } from '../engine/reduce-test-fixtures.ts';
import { reduce } from '../engine/reduce.ts';
import { createThumbStore } from '../http/thumbs.ts';
import { createBotImageService } from '../images/bot-image-service.ts';
import { buildQuotaSummaryForRoom, createQuotaManager } from '../storage/quota.ts';
import { createRoomQuota, quotaOptions } from './runtime-quota.ts';

// Value: protects=manual retry can reach a recovered provider without borrowing another room's quota;
// fails_when=retry uses a dead lease, consumes peers' reservations, or records a replay debit; seam=image service to shared quota.
test('a failed account-room NMPZ frame can retry only against surplus Static quota', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-room-nmpz-retry-'));
  const ledger = createQuotaManager(path.join(dir, 'quota.json'), Date.now, {
    ceilings: { staticRequests: 5 },
  });
  const first = createRoomQuota(ledger, () => undefined);
  const peer = createRoomQuota(ledger, () => undefined);
  try {
    const loading = makeRoom({
      phase: 'ROUND_LOADING',
      settings: makeSettings({ rounds: 1, nmpz: true }),
    });
    first.observe(loading);
    peer.observe(loading);
    const size = { width: 320, height: 180 };
    const jpeg = await sharp({ create: { ...size, channels: 3, background: 'red' } })
      .jpeg()
      .toBuffer();
    let calls = 0;
    const svc = createBotImageService({
      serverKey: 'test',
      fakeMode: false,
      quotaManager: first.manager,
      thumbStore: createThumbStore(),
      fetchImpl: () => {
        calls += 1;
        return Promise.resolve(
          calls <= 2 ? new Response(null, { status: 503 }) : new Response(new Uint8Array(jpeg)),
        );
      },
    });
    const target = makeTarget();
    const outcome = await svc
      .prepareNmpzFrame(target, size, () => true)
      .catch((error: unknown) => error);
    expect(outcome).toMatchObject({ message: 'HTTP 503' });
    expect(calls).toBe(2);
    expect(first.manager.tryReserveStatic(1)).toBe(false);
    const frame = await svc.prepareNmpzFrame(target, size, () => true, true);
    expect(frame?.jpeg.equals(jpeg)).toBe(true);
    expect(calls).toBe(3);
    expect(first.manager.tryReserveStaticRetry?.(1)).toBe(false);
    expect(peer.manager.tryReserveStatic(2)).toBe(true);
    expect(ledger.getState().staticRequests).toBe(5);
    expect(ledger.getState().replayStaticRequests ?? 0).toBe(0);
  } finally {
    first.dispose();
    peer.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=retry after a location error can spend its own unused round allowance even when
// the monthly pool is fully reserved, without taking future-round or peer quota; seam=prepareRound to room ledger.
test('manual NMPZ retry uses the failed round’s unused reservation before surplus', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-room-nmpz-lookup-'));
  const ledger = createQuotaManager(path.join(dir, 'quota.json'), Date.now, {
    ceilings: { staticRequests: 6 },
  });
  const room = createRoomQuota(ledger, () => undefined);
  const peer = createRoomQuota(ledger, () => undefined);
  try {
    const loading = makeRoom({
      phase: 'ROUND_LOADING',
      roundNumber: 1,
      settings: makeSettings({ rounds: 2, nmpz: true }),
    });
    room.observe(loading);
    peer.observe({ ...loading, settings: makeSettings({ rounds: 1, nmpz: true }) });
    const nmpzSize = { width: 320, height: 180 };
    const jpeg = await sharp({ create: { ...nmpzSize, channels: 3, background: 'red' } })
      .jpeg()
      .toBuffer();
    let calls = 0;
    const service = createBotImageService({
      serverKey: 'test',
      fakeMode: false,
      quotaManager: room.manager,
      thumbStore: createThumbStore(),
      fetchImpl: () => {
        calls += 1;
        return Promise.resolve(new Response(new Uint8Array(jpeg)));
      },
    });
    const target = makeTarget();
    let lookupFails = true;
    const prepare = createPrepareRound({
      locationService: {
        queryMetadata: () => Promise.resolve(null),
        prepareRoundLocation: () =>
          lookupFails ? Promise.reject(new Error('Location unavailable')) : Promise.resolve(target),
      },
      prepareNmpzFrame: service.prepareNmpzFrame,
      prepareStartViews: service.prepareStartViews,
      getState: () => undefined,
    });
    const request = {
      matchId: loading.matchId,
      gen: loading.gen,
      roundNumber: 1,
      map: target.map,
      region: target.region,
      excludeCountryIds: [],
      withBots: false,
      nmpzSize,
    };
    expect(await prepare(request).catch((error: unknown) => error)).toMatchObject({
      message: 'Location unavailable',
    });
    expect(calls).toBe(0);
    expect(ledger.getState().staticRequests).toBe(0);
    lookupFails = false;
    room.observe({ ...loading, gen: loading.gen + 1 });
    const result = await prepare({ ...request, gen: loading.gen + 1, manualRetry: true });
    expect(result.nmpzFrame?.jpeg.equals(jpeg)).toBe(true);
    expect(calls).toBe(1);
    expect(room.manager.tryReserveStaticRetry?.(1)).toBe(true);
    room.observe({ ...loading, gen: loading.gen + 2 });
    expect(room.manager.tryReserveStaticRetry?.(1)).toBe(false);
    room.observe({ ...loading, gen: loading.gen + 3, roundNumber: 2 });
    expect(room.manager.tryReserveStatic(2)).toBe(true);
    expect(peer.manager.tryReserveStatic(2)).toBe(true);
    expect(ledger.getState().staticRequests).toBe(6);
  } finally {
    room.dispose();
    peer.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=unused attempts expire at a round boundary, never on a retry or at peers' expense.
test('a Static retry can spend an expired round hold but not future or peer holds', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-nmpz-expire-'));
  const ledger = createQuotaManager(path.join(dir, 'quota.json'), Date.now, {
    ceilings: { staticRequests: 8 },
  });
  const room = createRoomQuota(ledger, () => undefined);
  const peer = createRoomQuota(ledger, () => undefined);
  try {
    const loading = makeRoom({
      phase: 'ROUND_LOADING',
      roundNumber: 1,
      settings: makeSettings({ rounds: 3, nmpz: true }),
    });
    room.observe(loading);
    peer.observe({ ...loading, settings: makeSettings({ rounds: 1, nmpz: true }) });
    expect(room.manager.tryReserveStatic(1)).toBe(true);
    room.observe({ ...loading, roundNumber: 2, gen: 2 });
    expect(room.manager.tryReserveStatic(2)).toBe(true);
    room.observe({ ...loading, roundNumber: 2, gen: 3 });
    expect(room.manager.tryReserveStatic(1)).toBe(false);
    expect(room.manager.tryReserveStaticRetry?.(1)).toBe(true);
    expect(room.manager.tryReserveStaticRetry?.(1)).toBe(false);
    room.observe({ ...loading, roundNumber: 3, gen: 4 });
    expect(room.manager.tryReserveStatic(2)).toBe(true);
    expect(peer.manager.tryReserveStatic(2)).toBe(true);
    expect(ledger.getState().staticRequests).toBe(8);
  } finally {
    room.dispose();
    peer.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a mixed room releases the still allowance and restores normal bot requests', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-mixed-quota-'));
  const ledger = createQuotaManager(path.join(dir, 'quota.json'), Date.now, {
    ceilings: { staticRequests: 68 },
  });
  const room = createRoomQuota(ledger, () => undefined);
  try {
    const options = {
      rounds: 4,
      humanCount: 2,
      botMoveLimits: [2],
      nmpzRounds: 2,
      tileViewer: true,
    };
    expect(ledger.canStartMatch(options).worstCase).toEqual({
      staticRequests: 68,
      panoLoads: 8,
      mapLoads: 16,
    });
    const playerId = 'h';
    const joined = reduce(
      makeRoom(),
      { type: 'player_join', playerId, secret: 's', name: 'Хост', color: 'p-1', isHost: true },
      0,
    );
    const { bots } = reduce(joined.state, { type: 'add_bot', playerId }, 1).state.settings;
    const loading = makeRoom({
      phase: 'ROUND_LOADING',
      roundNumber: 1,
      settings: makeSettings({
        rounds: 4,
        bots: bots.map((bot) => ({ ...bot, moveLimit: 2 })),
        cameraModes: ['moving', 'nmpz'],
        cameraShuffle: true,
      }),
      cameraSchedule: ['nmpz', 'moving', 'nmpz', 'moving'],
    });
    const first = room.manager;
    room.observe(loading);
    expect(first.tryReserveStatic(1)).toBe(true);
    room.observe({ ...loading, roundNumber: 2 });
    expect(first.tryReserveStaticRetry?.(1)).toBe(false);
    expect(first.tryReserveStatic(65)).toBe(false);
    expect(first.tryReserveStatic(32)).toBe(true);
    room.observe({ ...loading, roundNumber: 3 });
    expect(first.tryReserveStatic(2)).toBe(true);
    expect(first.tryReserveStatic(1)).toBe(false);
    room.observe({ ...loading, roundNumber: 4 });
    expect(first.tryReserveStatic(32)).toBe(true);
    expect(first.tryReserveStatic(1)).toBe(false);
  } finally {
    room.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

function mixedLoading() {
  const playerId = 'h';
  const joined = reduce(
    makeRoom(),
    { type: 'player_join', playerId, secret: 's', name: 'Хост', color: 'p-1', isHost: true },
    0,
  );
  const { bots } = reduce(joined.state, { type: 'add_bot', playerId }, 1).state.settings;
  return makeRoom({
    phase: 'ROUND_LOADING',
    roundNumber: 1,
    settings: makeSettings({
      rounds: 4,
      bots: bots.map((bot) => ({ ...bot, moveLimit: 2 })),
      cameraModes: ['moving', 'nmpz'],
    }),
    cameraSchedule: ['moving', 'nmpz', 'moving', 'nmpz'],
  });
}

for (const runtime of ['account room', 'standalone']) {
  test(`${runtime}: Blink NMPZ and standalone NMPZ each reserve one shared frame`, () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'geo-blink-stills-'));
    const ledger = createQuotaManager(path.join(dir, 'quota.json'), Date.now, {
      ceilings: { staticRequests: 36 },
    });
    const room = runtime === 'account room' ? createRoomQuota(ledger, () => undefined) : undefined;
    const quota = room ?? createStandaloneImageQuota(ledger);
    const { manager } = quota;
    try {
      const loading = mixedLoading();
      loading.settings = makeSettings({
        rounds: 3,
        bots: loading.settings.bots,
        cameraModes: ['moving', 'blink', 'nmpz'],
        blinkNmpz: true,
        blinkMoveEnabled: true,
      });
      loading.cameraSchedule = ['moving', 'blink', 'nmpz'];
      quota.observe(loading);
      expect(manager.tryReservePanorama?.(32)).toBe(true);
      expect(manager.tryReservePanorama?.(1)).toBe(false);
      for (const roundNumber of [2, 3]) {
        quota.observe({ ...loading, roundNumber });
        expect(manager.tryReservePanorama?.(1)).toBe(false);
        expect(manager.tryReserveStatic(2)).toBe(true);
        expect(manager.tryReserveStatic(1)).toBe(false);
      }
      expect(ledger.getState().staticRequests).toBe(36);
    } finally {
      room?.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test(`${runtime}: panorama retries preserve every later bot panorama and shared frame`, () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'geo-scheduled-static-'));
    const ledger = createQuotaManager(path.join(dir, 'quota.json'), Date.now, {
      ceilings: { staticRequests: 68 },
    });
    const room = runtime === 'account room' ? createRoomQuota(ledger, () => undefined) : undefined;
    const quota = room ?? createStandaloneImageQuota(ledger);
    const { manager } = quota;
    try {
      const loading = mixedLoading();
      quota.observe(loading);
      expect(manager.tryReservePanorama?.(32)).toBe(true);
      expect(manager.tryReserveStatic(-1)).toBe(false);
      expect(ledger.getState().staticRequests).toBe(32);
      quota.observe({ ...loading, gen: loading.gen + 1 });
      expect(manager.tryReservePanorama?.(1)).toBe(false);
      expect(ledger.getState().staticRequests).toBe(32);
      quota.observe({ ...loading, gen: loading.gen + 2, roundNumber: 2 });
      expect(manager.tryReserveStatic(2)).toBe(true);
      expect(manager.tryReserveStaticRetry?.(1)).toBe(false);
      quota.observe({ ...loading, gen: loading.gen + 3, roundNumber: 3 });
      expect(manager.tryReservePanorama?.(32)).toBe(true);
      expect(manager.tryReservePanorama?.(1)).toBe(false);
      quota.observe({ ...loading, gen: loading.gen + 4, roundNumber: 4 });
      expect(manager.tryReserveStatic(2)).toBe(true);
      expect(ledger.getState().staticRequests).toBe(68);
    } finally {
      room?.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test(`${runtime}: a late panorama failure cannot spend either shared frame attempt`, async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'geo-camera-transition-'));
    const ledger = createQuotaManager(path.join(dir, 'quota.json'), Date.now, {
      ceilings: { staticRequests: 68 },
    });
    const room = runtime === 'account room' ? createRoomQuota(ledger, () => undefined) : undefined;
    const quota = room ?? createStandaloneImageQuota(ledger);
    try {
      const loading = mixedLoading();
      quota.observe(loading);
      const size = { width: 320, height: 180 };
      const jpeg = await sharp({ create: { ...size, channels: 3, background: 'red' } })
        .jpeg()
        .toBuffer();
      const pending = Promise.withResolvers<Response>();
      let calls = 0;
      const images = createBotImageService({
        serverKey: 'test',
        fakeMode: false,
        quotaManager: quota.manager,
        thumbStore: createThumbStore(),
        fetchImpl: () => {
          calls++;
          if (calls === 1) return pending.promise;
          return Promise.resolve(
            calls === 2 ? new Response(null, { status: 503 }) : new Response(new Uint8Array(jpeg)),
          );
        },
      });
      const look = () =>
        images
          .getLookView({
            ...makeTarget(),
            heading: 90,
            pitch: 0,
            fov: 90,
            size: 256,
          })
          .catch((error: unknown) => error);
      const oldLook = look();
      expect(calls).toBe(1);
      images.clearRound();
      quota.observe({ ...loading, gen: loading.gen + 1, roundNumber: 2 });
      pending.resolve(new Response(null, { status: 503 }));
      expect(await oldLook).toMatchObject({ message: 'Round preparation cancelled' });
      // Even an ordinary request started after cache invalidation cannot use the new hold.
      expect(await look()).toMatchObject({ code: 'GEO_QUOTA_CEILING' });
      expect(calls).toBe(1);
      expect(ledger.getState().staticRequests).toBe(1);
      const frame = await images.prepareNmpzFrame(makeTarget(2), size, () => true);
      expect(frame?.jpeg.equals(jpeg)).toBe(true);
      expect(calls).toBe(3);
      expect(ledger.getState().staticRequests).toBe(3);
    } finally {
      room?.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('standalone retries leave every scheduled still intact without disabling host reset', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-standalone-stills-'));
  try {
    const file = path.join(dir, 'quota.json');
    writeFileSync(file, 'broken');
    const ledger = createQuotaManager(file, Date.now, { ceilings: { staticRequests: 69 } });
    const quota = createStandaloneImageQuota(ledger);
    const { manager } = quota;
    expect(manager.needsResetConfirm()).toBe(true);
    manager.confirmReset();
    expect(ledger.needsResetConfirm()).toBe(false);
    const loading = mixedLoading();
    // Disabled slots reserve nothing for the later panorama, leaving only the four still attempts.
    loading.settings.bots = loading.settings.bots.map((bot) => ({ ...bot, enabled: false }));
    quota.observe(loading);
    // Panorama retries can spend the monthly surplus, not the four scheduled requests.
    expect(manager.tryReservePanorama?.(65)).toBe(true);
    quota.observe({ ...loading, gen: 2 });
    expect(manager.tryReservePanorama?.(1)).toBe(false);
    quota.observe({ ...loading, gen: 3, roundNumber: 2 });
    expect(manager.tryReserveStatic(2)).toBe(true);
    quota.observe({ ...loading, gen: 4, roundNumber: 2 });
    expect(manager.tryReserveStatic(1)).toBe(false);
    quota.observe({ ...loading, gen: 5, roundNumber: 3 });
    expect(manager.tryReservePanorama?.(1)).toBe(false);
    quota.observe({ ...loading, gen: 6, roundNumber: 4 });
    expect(manager.tryReserveStatic(2)).toBe(true);
    expect(ledger.getState().staticRequests).toBe(69);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('standalone NMPZ retries cannot spend the next bot panorama or the last shared frame', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-standalone-panorama-'));
  try {
    const ledger = createQuotaManager(path.join(dir, 'quota.json'), Date.now, {
      ceilings: { staticRequests: 69 },
    });
    const quota = createStandaloneImageQuota(ledger);
    const { manager } = quota;
    const loading = mixedLoading();
    quota.observe(loading);
    // One surplus request beyond the admitted 68. Neither kind of retry may take a later round's share.
    expect(manager.tryReservePanorama?.(34)).toBe(false);
    expect(manager.tryReservePanorama?.(32)).toBe(true);
    quota.observe({ ...loading, gen: 2, roundNumber: 2 });
    const size = { width: 320, height: 180 };
    let calls = 0;
    const service = createBotImageService({
      serverKey: 'test',
      fakeMode: false,
      quotaManager: manager,
      thumbStore: createThumbStore(),
      fetchImpl: () => {
        calls++;
        return Promise.resolve(new Response(null, { status: 503 }));
      },
    });
    const prepare = (retry: boolean) =>
      service
        .prepareNmpzFrame(makeTarget(2), size, () => true, retry)
        .catch((error: unknown) => error);
    expect(await prepare(false)).toMatchObject({ message: 'HTTP 503' });
    quota.observe({ ...loading, gen: 3, roundNumber: 2 });
    expect(await prepare(true)).toMatchObject({ code: 'GEO_QUOTA_CEILING' });
    expect(calls).toBe(3);
    quota.observe({ ...loading, gen: 4, roundNumber: 2 });
    expect(await prepare(true)).toMatchObject({ code: 'GEO_QUOTA_CEILING' });
    expect(calls).toBe(3);
    expect(ledger.getState().staticRequests).toBe(35);
    quota.observe({ ...loading, gen: 5, roundNumber: 3 });
    expect(manager.tryReserveStaticRetry?.(1)).toBe(false);
    expect(manager.tryReservePanorama?.(32)).toBe(true);
    expect(manager.tryReservePanorama?.(1)).toBe(false);
    quota.observe({ ...loading, gen: 6, roundNumber: 4 });
    expect(manager.tryReserveStatic(2)).toBe(true);
    expect(ledger.getState().staticRequests).toBe(69);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const mode of ['pooled', 'standalone'] as const) {
  test(`${mode} launch pool counts vision checks and draining bots until completion`, async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'geo-launch-'));
    const ledger = createQuotaManager(path.join(dir, 'quota.json'), Date.now);
    const lease = createRoomQuota(ledger, () => undefined, mode);
    const opts = { rounds: 1, humanCount: 1, botMoveLimits: Array<number>(11).fill(0) };
    try {
      expect(lease.manager.canStartMatch(opts).allowed).toBe(true);
      expect(lease.manager.canStartMatch(opts).worstCase.mapLoads).toBe(2);
      expect(
        lease.manager.canStartMatch({ ...opts, botMoveLimits: opts.botMoveLimits.slice(1) })
          .worstCase.mapLoads,
      ).toBe(mode === 'pooled' ? 4 : 2);
      let finish!: () => void;
      const pending = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const vision = lease.vision(() => pending.then(() => true), false);
      expect(lease.manager.canStartMatch(opts).allowed).toBe(false);
      finish();
      expect(await vision).toBe(true);
      expect(lease.manager.canStartMatch(opts).allowed).toBe(true);
      const [slot] = mixedLoading().settings.bots;
      if (!slot) throw new Error('Missing bot');
      const lobby = makeRoom({
        settings: makeSettings({
          rounds: 1,
          bots: opts.botMoveLimits.map((moveLimit, i) => ({ ...slot, id: `bot-${i}`, moveLimit })),
        }),
      });
      lease.observe({ ...lobby, phase: 'ROUND_LOADING', roundNumber: 1 });
      expect(await lease.vision(() => Promise.resolve(true), false)).toBe(false);
      const drains = lease.drain(Promise.resolve());
      lease.observe(lobby);
      expect(lease.manager.canStartMatch(opts).allowed).toBe(false);
      await drains;
      expect(lease.manager.canStartMatch(opts).allowed).toBe(true);
    } finally {
      lease.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

// Value: protects=ghost seats reduce pooled viewer loads without consuming AI slots;
// fails_when=the lobby or next round quotes more seats than the lease holds.
for (const dynamic of [false, true]) {
  test(`pooled ghost admission matches the ${dynamic ? 'next round' : 'fixed match'} lease`, () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'geo-ghost-quota-'));
    const ledger = createQuotaManager(path.join(dir, 'quota.json'), Date.now, {
      ceilings: { mapLoads: 18, panoLoads: 18 },
    });
    const room = createRoomQuota(ledger, () => undefined);
    const peer = createRoomQuota(ledger, () => undefined);
    try {
      const [slot] = mixedLoading().settings.bots;
      if (!slot) throw new Error('Missing bot');
      const bots = Array.from({ length: 10 }, (_, i) => ({ ...slot, id: `bot-${i}` }));
      const state = makeRoom({
        phase: dynamic ? 'ROUND_RESULTS' : 'LOBBY',
        roundNumber: dynamic ? 1 : 0,
        playerOrder: ['host'],
        ghostMode: true,
        ghosts: [{ id: 'ghost', name: 'Призрак', color: 'p-2', isGhost: true }],
        settings: makeSettings({
          map: 'dejavu',
          rounds: 1,
          winCondition: dynamic ? 'score' : 'rounds',
          bots,
        }),
      });
      const other = makeRoom({
        phase: 'ROUND_LOADING',
        roundNumber: 1,
        settings: makeSettings({ rounds: 1, bots: [slot] }),
      });
      peer.observe(other);
      const opts = quotaOptions(state);
      expect(buildQuotaSummaryForRoom(room.manager, opts)).toMatchObject({
        sufficient: true,
        mapWorstCase: 2,
        panoWorstCase: 2,
      });
      expect(room.manager.canStartMatch({ ...opts, ghostCount: 0 }).allowed).toBe(false);
      room.observe({ ...state, phase: 'ROUND_LOADING', roundNumber: state.roundNumber + 1 });
      const peerOpts = quotaOptions(other);
      expect(peer.manager.canStartMatch(peerOpts).allowed).toBe(true);
      expect(peer.manager.canStartMatch({ ...peerOpts, botMoveLimits: [0, 0] }).allowed).toBe(
        false,
      );
    } finally {
      room.dispose();
      peer.dispose();
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
