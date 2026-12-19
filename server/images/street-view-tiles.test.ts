import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createQuotaManager, buildQuotaSummaryForRoom } from '../storage/quota.ts';
import { createStreetViewTiles, serveRoundTile } from './street-view-tiles.ts';
import {
  makeRoom,
  makeSettings,
  makeTarget,
  startActiveBotRound,
} from '../engine/reduce-test-fixtures.ts';
import { reduce } from '../engine/reduce.ts';
import { createLoadingStateForRound } from '../engine/round.ts';
import { projectView } from '../engine/view.ts';
import { createPrepareRound } from '../cli/prepare-round.ts';

const paths: string[] = [];
afterEach(() => {
  for (const dir of paths.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const camera = {
  panoId: 'pano-1',
  bounds: { width: 1024, height: 640 },
  heading: 109,
  players: ['h', 'guest'],
  stillWanted: () => true,
};
const meta = {
  panoId: 'pano-1',
  heading: 94.10441,
  tilt: 88.721954,
  roll: 0.62704885,
  imageWidth: 16384,
  imageHeight: 8192,
  tileWidth: 512,
  tileHeight: 512,
  copyright: '© Fixture',
  reportProblemLink: 'https://example.com/report',
};
const frame = {
  url: '/thumb/image',
  width: 640,
  height: 360,
  heading: 109,
  jpeg: Buffer.from('jpeg'),
};
function fixture(ceiling = 40, patch: Partial<typeof meta> = {}, failTile = false) {
  const dir = mkdtempSync(join(tmpdir(), 'nmpz-tiles-'));
  paths.push(dir);
  const file = join(dir, 'quota.json');
  const quotaManager = createQuotaManager(file, Date.now, {
    ceilings: { streetViewTiles: ceiling },
  });
  const requests: URL[] = [];
  function fetchImpl(path: string) {
    const url = new URL(path);
    requests.push(url);
    if (url.pathname.endsWith('/createSession'))
      return Promise.resolve(Response.json({ session: 'private-session' }));
    if (url.pathname.endsWith('/metadata'))
      return Promise.resolve(Response.json({ ...meta, ...patch }));
    if (failTile) return Promise.resolve(new Response('private-session', { status: 403 }));
    return Promise.resolve(new Response('tile', { headers: { 'Content-Type': 'image/jpeg' } }));
  }
  const opts = { serverKey: 'private-server-key', quotaManager, fetchImpl };
  return {
    file,
    requests,
    quotaManager,
    service: createStreetViewTiles(opts),
    room2: createStreetViewTiles(opts),
  };
}

// Value: protects=the real prepare→projection→HTTP flow keeps keys, original metadata and other tickets off the wire.
test('a live NMPZ frame authorizes only its own six addresses and the right account', async () => {
  const { requests, quotaManager, service } = fixture();
  const target = await createPrepareRound({
    locationService: {
      queryMetadata: () => Promise.resolve(null),
      prepareRoundLocation: () => Promise.resolve(makeTarget()),
    },
    getState: () => undefined,
    prepareStartViews: () => Promise.resolve(),
    prepareNmpzFrame: () => Promise.resolve(frame),
    tileService: service,
  })({
    matchId: 'm1',
    gen: 1,
    roundNumber: 1,
    map: 'standard',
    region: 'world',
    excludeCountryIds: [],
    withBots: false,
    nmpzDisplaySize: camera.bounds,
    nmpzSize: { width: 640, height: 360 },
    nmpzViewers: camera.players,
  });
  const state = startActiveBotRound(makeSettings({ nmpz: true, moveEnabled: false }), target);
  const host = state.players.h;
  if (!host) throw new Error('Missing host');
  host.profileId = 'profile';
  const view = projectView(state, 'h').active?.nmpzFrame;
  const plan = view?.tilePlan;
  if (!plan?.ticket) throw new Error('No tile ticket');
  expect(plan).toMatchObject({
    width: 1024,
    height: 576,
    zoom: 3,
    credits: { copyright: meta.copyright, reportProblemLink: meta.reportProblemLink },
  });
  expect(plan.tiles).toHaveLength(6);
  expect(view?.panoramaId).toBeUndefined();
  expect(JSON.stringify(view)).not.toContain('private-');
  expect(JSON.stringify(view)).not.toContain('jpeg');
  expect(target.nmpzFrame?.tiles?.forViewer('guest')?.ticket).not.toBe(plan.ticket);
  expect(target.nmpzFrame?.tiles?.forViewer('late')).toBeUndefined();
  const first = plan.tiles[0];
  if (!first) throw new Error('No tile');
  const path = `3/${first.x}/${first.y}`;
  const get = (tile: string, ticket: string, profile?: string) => {
    const url = new URL(`http://localhost/thumb/image/tiles/${tile}`);
    return serveRoundTile(
      new Request(url, { headers: { 'X-NMPZ-View': ticket } }),
      url,
      state,
      profile,
    );
  };
  expect((await get('5/1/1', plan.ticket)).status).toBe(404);
  expect((await get(path, plan.ticket, 'other')).status).toBe(404);
  expect((await get(path, 'invalid')).status).toBe(404);
  expect(requests).toHaveLength(2);
  const image = await get(path, plan.ticket, 'profile');
  expect(image.headers.get('cache-control')).toBe('no-store');
  expect(await image.text()).toBe('tile');
  expect(requests[2]?.searchParams.get('panoId')).toBe('pano-1');
  expect(requests[2]?.pathname).toBe(`/v1/streetview/tiles/${path}`);
  expect((await get(path, plan.ticket)).status).toBe(200);
  expect((await get(path, plan.ticket)).status).toBe(404);
  service.clear();
  expect((await get(path, plan.ticket)).status).toBe(404);
  expect(buildQuotaSummaryForRoom(quotaManager).metrics.tiles?.used).toBe(2);
  expect(quotaManager.getState().panoLoads).toBe(0);
});

// Value: protects=separate rooms cannot use another player's initial view to pay for a reload.
test('reserve the entire room, protect the first view and return unused holds on cancellation', async () => {
  const { service, room2, quotaManager, file } = fixture(12);
  const access = await service.prepare(camera);
  const plan = access?.forViewer('h');
  const first = plan?.tiles[0];
  if (!access || !plan?.ticket || !first) throw new Error('No plan');
  expect(await room2.prepare(camera)).toBeNull();
  const tile = `3/${first.x}/${first.y}`;
  const signal = new AbortController().signal;
  expect((await access.read(tile, plan.ticket, 'h', signal)).status).toBe(200);
  expect((await access.read(tile, plan.ticket, 'h', signal)).status).toBe(404);
  expect(quotaManager.getState().streetViewTiles).toBe(1);
  service.clear();
  expect(await room2.prepare(camera)).toBeNull();
  expect(await room2.prepare({ ...camera, players: ['h'] })).not.toBeNull();
  expect(createQuotaManager(file).getState().streetViewTiles).toBe(1);
  room2.clear();
});

// Value: protects=unavailable or mismatched panoramas keep the common JPEG without paying for tiles.
test('zero cap, wrong location, cancellation and bad metadata cannot start a live view', async () => {
  const off = fixture(0);
  expect(await off.service.prepare(camera)).toBeNull();
  expect(off.requests).toHaveLength(0);
  for (const patch of [
    { panoId: 'wrong' },
    { tileHeight: 128 },
    { reportProblemLink: 'http://example.com/' },
    { tilt: 0 },
  ]) {
    const { service, requests, quotaManager } = fixture(40, patch);
    expect(await service.prepare(camera)).toBeNull();
    expect(requests).toHaveLength(2);
    expect(quotaManager.getState().streetViewTiles).toBeUndefined();
  }
  const { service, requests } = fixture();
  const pending = service.prepare(camera);
  service.clear();
  expect(await pending).toBeNull();
  expect(requests.length).toBeLessThanOrEqual(2);
});

// Value: protects=upstream tile failures are charged once and the API error body is never exposed.
test('a failed image request counts but a cancelled request does not', async () => {
  const { service, quotaManager } = fixture(12, {}, true);
  const access = await service.prepare(camera);
  const plan = access?.forViewer('h');
  const first = plan?.tiles[0];
  if (!access || !plan?.ticket || !first) throw new Error('No plan');
  const path = `3/${first.x}/${first.y}`;
  expect((await access.read(path, plan.ticket, 'h', AbortSignal.abort())).status).toBe(404);
  const result = await access.read(path, plan.ticket, 'h', new AbortController().signal);
  expect(result.status).toBe(404);
  expect(await result.text()).toBe('');
  expect(quotaManager.getState().streetViewTiles).toBe(1);
  service.clear();
});

// Value: protects=only interactive Street View needs Dynamic quota; neither tiles nor fallback do.
test('a tile room can still start when Dynamic Street View is exhausted', () => {
  const { quotaManager } = fixture();
  quotaManager.recordPanoLoad(quotaManager.getCeilings().panoLoads);
  const summary = buildQuotaSummaryForRoom(quotaManager, { nmpz: true, tileViewer: true });
  expect(summary.panoWorstCase).toBe(0);
  expect(summary.sufficient).toBe(true);
  expect(summary.staticWorstCase).toBeGreaterThan(0);
  expect(summary.mapWorstCase).toBeGreaterThan(0);
  expect(buildQuotaSummaryForRoom(quotaManager, { nmpz: false, tileViewer: true }).sufficient).toBe(
    false,
  );
});

// Value: protects=an absent seat can rejoin without changing the shared view or reserving for spectators.
async function startWithAbsentGuest(ceiling: number) {
  const { service, quotaManager } = fixture(ceiling);
  let state = makeRoom({ settings: makeSettings({ nmpz: true, moveEnabled: false }) });
  for (const id of camera.players) {
    state = reduce(
      state,
      {
        type: 'player_join',
        playerId: id,
        isHost: id === 'h',
        secret: id,
        name: id,
        color: id === 'h' ? 'p-1' : 'p-2',
        viewport: camera.bounds,
      },
      1,
    ).state;
  }
  state = reduce(state, { type: 'player_disconnect', playerId: 'guest' }, 2).state;
  const { nextState, effects } = createLoadingStateForRound(state, 2, 3);
  const request = effects.find((e) => e.type === 'prepare_round');
  if (!request) throw new Error('Missing round preparation');
  const target = await createPrepareRound({
    locationService: {
      queryMetadata: () => Promise.resolve(null),
      prepareRoundLocation: () => Promise.resolve(makeTarget()),
    },
    getState: () => nextState,
    prepareStartViews: () => Promise.resolve(),
    prepareNmpzFrame: () => Promise.resolve(frame),
    tileService: service,
  })(request);
  const { matchId, gen } = nextState;
  state = reduce(
    nextState,
    { type: 'round_prepared', matchId, gen, roundNumber: 2, target },
    4,
  ).state;
  state = reduce(state, { type: 'pano_loaded', playerId: 'h', roundNumber: 2 }, 5).state;
  state = reduce(state, { type: 'countdown_done', matchId, gen }, 10_000).state;
  expect(state.phase).toBe('ROUND_ACTIVE');
  expect(state.loadingOrActive?.humanGuesses.guest).toBeDefined();
  const hostPlan = projectView(state, 'h').active?.nmpzFrame?.tilePlan;
  if (!hostPlan?.ticket) throw new Error('Missing initial view');
  expect(hostPlan.tiles).toHaveLength(6);
  state = reduce(
    state,
    {
      type: 'player_join',
      playerId: 'late',
      name: 'Late',
      isHost: false,
      secret: 'l',
      color: 'p-3',
    },
    10_001,
  ).state;
  expect(projectView(state, 'late').active?.nmpzFrame?.tilePlan).toBeUndefined();
  expect(projectView(state, 'guest').active?.nmpzFrame?.tilePlan).toBeUndefined();
  const spare = quotaManager.holdTiles?.(ceiling - 6);
  expect(spare).toBeDefined();
  spare?.release();
  state = reduce(
    state,
    {
      type: 'player_reconnect',
      playerId: 'guest',
      isHost: false,
      viewport: { width: 320, height: 180 },
    },
    10_002,
  ).state;
  return { state, hostPlan, service, quotaManager };
}

// Value: protects=the same full view goes to returning participants, not new spectators, if quota fits.
test('a participant returning after round preparation gets the frozen HD view once', async () => {
  const { state, hostPlan, service, quotaManager } = await startWithAbsentGuest(12);
  const plan = projectView(state, 'guest').active?.nmpzFrame?.tilePlan;
  expect(plan).toBeDefined();
  if (!plan?.ticket) throw new Error('Missing returning ticket');
  expect(plan.ticket).not.toBe(hostPlan.ticket);
  expect(plan).toEqual({ ...hostPlan, ticket: plan.ticket });
  expect(projectView(state, 'guest').active?.nmpzFrame?.tilePlan).toEqual(plan);
  expect(quotaManager.holdTiles?.(1)).toBeUndefined();
  const access = state.loadingOrActive?.target?.nmpzFrame?.tiles;
  for (const { x, y } of plan.tiles) {
    const result = await access?.read(
      `${plan.zoom}/${x}/${y}`,
      plan.ticket,
      'guest',
      new AbortController().signal,
    );
    expect(result?.status).toBe(200);
  }
  expect(quotaManager.getState().streetViewTiles).toBe(6);
  service.clear();
  expect(quotaManager.holdTiles?.(6)).toBeDefined();
});

// Value: protects=returning participants cannot displace another player's first view.
test('an absent participant falls back without spending a partial view', async () => {
  const { state, hostPlan, service, quotaManager } = await startWithAbsentGuest(11);
  expect(projectView(state, 'guest').active?.nmpzFrame?.hdUnavailable).toBe(true);
  expect(projectView(state, 'h').active?.nmpzFrame?.tilePlan).toEqual(hostPlan);
  expect(quotaManager.holdTiles?.(5)).toBeDefined();
  expect(quotaManager.getState().streetViewTiles).toBeUndefined();
  service.clear();
});

// Value: protects=an impossible full reload consumes zero requests and leaves every other seat intact.
test('reloading six tiles with only five spare starts no upstream requests', async () => {
  const { service, requests, quotaManager } = fixture(17);
  const access = await service.prepare(camera);
  if (!access) throw new Error('No access');
  const load = async (id: string) => {
    const plan = access.forViewer(id);
    const ticket = plan?.ticket;
    if (!plan || !ticket) throw new Error('No plan');
    const signal = new AbortController().signal;
    const responses = await Promise.all(
      plan.tiles.map(({ x, y }) => access.read(`${plan.zoom}/${x}/${y}`, ticket, id, signal)),
    );
    return responses.map((r) => r.status);
  };
  expect(await load('h')).toEqual([200, 200, 200, 200, 200, 200]);
  const before = requests.length;
  const repeat = await load('h');
  expect(requests.length - before).toBe(0);
  expect(repeat).toEqual([404, 404, 404, 404, 404, 404]);
  expect(await load('guest')).toEqual([200, 200, 200, 200, 200, 200]);
  expect(quotaManager.getState().streetViewTiles).toBe(12);
  service.clear();
});

// Value: protects=a complete reload holds its remaining requests without displacing another seat.
test('the first duplicate secures the full reload and clearing releases only unused tiles', async () => {
  const { service, quotaManager } = fixture(18);
  const access = await service.prepare(camera);
  const plan = access?.forViewer('h');
  const ticket = plan?.ticket;
  if (!access || !plan || !ticket) throw new Error('No plan');
  const signal = new AbortController().signal;
  const paths = plan.tiles.map(({ x, y }) => `${plan.zoom}/${x}/${y}`);
  const read = (tile: string) => access.read(tile, ticket, 'h', signal);
  for (const tile of paths) expect((await read(tile)).status).toBe(200);
  const first = paths[0];
  if (!first) throw new Error('No tile');
  const pending = read(first);
  expect(quotaManager.holdTiles?.(1)).toBeUndefined();
  expect((await pending).status).toBe(200);
  expect((await read(first)).status).toBe(404);
  for (const tile of paths.slice(1)) expect((await read(tile)).status).toBe(200);
  expect(quotaManager.getState().streetViewTiles).toBe(12);
  service.clear();
  expect(access.forViewer('late', true)).toBeUndefined();
  expect(quotaManager.holdTiles?.(6)).toBeDefined();
});
