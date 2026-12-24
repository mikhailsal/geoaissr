import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { reduce } from '../engine/reduce.ts';
import { projectView } from '../engine/view.ts';
import { makeRoom, makeSettings, makeTarget } from '../engine/reduce-test-fixtures.ts';
import { RevisitUnavailable, type PrepareRoundRequest, type Revisit } from '../engine/types.ts';
import { createThumbStore } from '../http/thumbs.ts';
import { createBotImageService } from '../images/bot-image-service.ts';
import type { FetchLike } from '../location.ts';
import { matchHumanCapacity } from '../rooms/activity.ts';
import { createRoomQuota, quotaOptions } from '../rooms/runtime-quota.ts';
import { createQuotaManager } from '../storage/quota.ts';
import { createPrepareRound } from './prepare-round.ts';

const size = { width: 320, height: 180 };
const revisit: Revisit = {
  ...makeTarget(),
  opening: { heading: 137.2, pitch: 0, horizontalFov: 180 },
};
const request: PrepareRoundRequest = {
  matchId: 'm1',
  gen: 3,
  roundNumber: 1,
  map: 'dejavu',
  region: 'world',
  withBots: true,
  excludeCountryIds: [],
  nmpzSize: size,
  revisit,
};
const loading = makeRoom({
  phase: 'ROUND_LOADING',
  gen: request.gen,
  settings: makeSettings({ rounds: 1, nmpz: true, map: 'dejavu' }),
});

function fixture(fetchImpl: FetchLike) {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-revisit-'));
  const ledger = createQuotaManager(path.join(dir, 'quota.json'), Date.now, {
    ceilings: { panoLoads: matchHumanCapacity(0) * 2 },
  });
  const images = createBotImageService({
    serverKey: 'test',
    fakeMode: false,
    quotaManager: ledger,
    thumbStore: createThumbStore(),
    fetchImpl,
  });
  const prepare = createPrepareRound({
    locationService: {
      prepareRoundLocation(input) {
        if (!input.revisit) throw new Error('Missing exact view');
        return Promise.resolve({ ...input.revisit, map: input.map, region: input.region });
      },
      queryMetadata: () => Promise.resolve(null),
    },
    syntheticPanorama: { imageWidth: 16384, imageHeight: 8192, heading: 0 },
    prepareNmpzFrame: images.prepareNmpzFrame,
    prepareStartViews: images.prepareStartViews,
    getState: () => loading,
  });
  return {
    ledger,
    images,
    prepare,
    dispose: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

// Value: protects=exact requested direction and locked human scale, not a cropped JPEG;
// fails_when=the human camera uses the bot frame or unused tiles; no_claim=provider rendering.
test('a fixed replay preserves the fractional opening and reserves a separate honest bot frame', async () => {
  const jpeg = await sharp({ create: { ...size, channels: 3, background: 'red' } })
    .jpeg()
    .toBuffer();
  const calls: URLSearchParams[] = [];
  const service = fixture((url) => {
    calls.push(new URL(url).searchParams);
    return Promise.resolve(new Response(new Uint8Array(jpeg)));
  });
  try {
    const wide = await service.prepare(request);
    expect(wide.opening).toEqual(revisit.opening);
    expect(wide.nmpzFrame?.tilePlan).toBeUndefined();
    expect(wide.nmpzFrame?.tiles).toBeUndefined();
    expect(wide.nmpzFrame?.replay).toMatchObject({ heading: 137.2, pitch: 0, fov: 90 });
    const narrow = await service.prepare({
      ...request,
      revisit: {
        ...revisit,
        opening: { ...revisit.opening, horizontalFov: 90 },
      },
    });
    expect(narrow.nmpzFrame?.heading).toBe(137.2);
    expect(narrow.nmpzFrame?.tilePlan).toBeDefined();
    expect(calls).toHaveLength(2);
    for (const params of calls) {
      expect(params.get('pano')).toBe(revisit.panoId);
      expect(params.get('heading')).toBe('137.2');
      expect(params.get('fov')).toBe('90');
    }
  } finally {
    service.dispose();
  }
});

test('a vanished Static frame costs one request; a cancelled bot prefetch costs none', async () => {
  let calls = 0;
  const service = fixture(() => {
    calls++;
    return Promise.resolve(new Response(null, { status: 404 }));
  });
  try {
    const error = await service.prepare(request).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RevisitUnavailable);
    const stale = await service.images
      .prepareStartViews(makeTarget(), () => false)
      .catch((e: unknown) => e);
    expect(stale).toBeInstanceOf(Error);
    expect(calls).toBe(1);
    expect(service.ledger.getState().staticRequests).toBe(1);
  } finally {
    service.dispose();
  }
});

test('locked panoramas count in preflight and hold SDK capacity against peer rooms', () => {
  const service = fixture(() => Promise.reject(new Error('Unexpected request')));
  const room = createRoomQuota(service.ledger, () => undefined);
  const peer = createRoomQuota(service.ledger, () => undefined);
  try {
    const opts = quotaOptions(loading);
    const ordinary = quotaOptions({
      ...loading,
      settings: { ...loading.settings, map: 'standard' },
    });
    expect(service.ledger.canStartMatch(opts).worstCase.panoLoads).toBe(2);
    expect(service.ledger.canStartMatch(ordinary).worstCase.panoLoads).toBe(0);
    expect(peer.manager.canStartMatch(opts).allowed).toBe(true);
    room.observe(loading);
    expect(peer.manager.canStartMatch(opts).allowed).toBe(false);
    expect(peer.manager.canStartMatch(ordinary).allowed).toBe(true);
  } finally {
    peer.dispose();
    room.dispose();
    service.dispose();
  }
});

// Value: protects=SDK-only preparation and uncovered human exposure; fails_when=the server
// buys a redundant JPEG, loses the frame bounds or rejects a successful render; no_claim=live SDK.
test('locked human-only revisits render and record exposure without a Static request', async () => {
  let calls = 0;
  const service = fixture(() => {
    calls++;
    return Promise.reject(new Error('Static unavailable'));
  });
  const displaySize = { width: 1280, height: 720 };
  try {
    for (const opening of [revisit.opening, { heading: 31, pitch: 4, horizontalFov: 90 }]) {
      const target = await service.prepare({
        ...request,
        withBots: false,
        revisit: { ...revisit, opening },
        nmpzDisplaySize: displaySize,
      });
      expect(target.nmpzFrame?.tiles).toBeUndefined();
      expect(target.nmpzFrame?.tilePlan).toBeUndefined();
      expect(target.nmpzFrame?.jpeg.length).toBe(0);
      const playerId = 'h';
      const room = makeRoom({ settings: makeSettings({ rounds: 1, nmpz: true }) });
      let state = reduce(
        room,
        {
          type: 'player_join',
          playerId,
          name: 'Хост',
          secret: 's',
          profileId: 'host',
          color: 'p-1',
          isHost: true,
        },
        100,
      ).state;
      state = reduce(state, { type: 'start_match', playerId }, 200).state;
      const identity = { matchId: state.matchId, gen: state.gen, roundNumber: 1 };
      state = reduce(state, { type: 'round_prepared', ...identity, target }, 300).state;
      expect(projectView(state, playerId, 300).loading).toMatchObject({
        opening,
        panoId: revisit.panoId,
        nmpzFrame: {
          ...size,
          displaySize,
          heading: opening.heading,
          panoramaId: revisit.panoId,
          url: '',
        },
      });
      state = reduce(state, { type: 'pano_loaded', playerId, roundNumber: 1 }, 400).state;
      state = reduce(state, { type: 'countdown_done', ...identity }, 10_000).state;
      const result = reduce(
        state,
        { type: 'view_rendered', playerId, ...identity, ...opening },
        11_000,
      );
      expect(result.ack).toBe('ok');
      expect(result.state.loadingOrActive?.humanGuesses[playerId]?.exposure).toEqual({
        profileId: 'host',
        exposedAtMs: 11_000,
      });
    }
    expect(calls).toBe(0);
    expect(service.ledger.getState().staticRequests).toBe(0);
  } finally {
    service.dispose();
  }
});

// Value: protects=actual consumers of the Static frame; fails_when=the shortcut suppresses
// either a human fallback or a bot observation; no_claim=Google image fidelity.
test('a level still without bots and a locked bot observation each buy one usable JPEG', async () => {
  const jpeg = await sharp({ create: { ...size, channels: 3, background: 'red' } })
    .jpeg()
    .toBuffer();
  const service = fixture(() => Promise.resolve(new Response(new Uint8Array(jpeg))));
  try {
    const still = await service.prepare({
      ...request,
      withBots: false,
      revisit: { ...revisit, opening: { ...revisit.opening, horizontalFov: 90 } },
    });
    expect(still.nmpzFrame?.jpeg).toEqual(jpeg);
    expect(still.nmpzFrame?.url).toMatch(/^\/thumb\/.+/);
    const locked = await service.prepare(request);
    const views = await service.images.getObserveViews({ target: locked, size: 640 });
    expect(views).toHaveLength(1);
    expect(views[0]?.jpeg).toEqual(jpeg);
    expect(views[0]?.thumbUrl).toBe(locked.nmpzFrame?.url);
    expect(service.ledger.getState().staticRequests).toBe(2);
  } finally {
    service.dispose();
  }
});
