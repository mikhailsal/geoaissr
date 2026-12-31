import { invitation, acceptedJoin } from './ws-test-entry.ts';
import { expect, test } from 'bun:test';
import { createDefaultSettings } from '../../shared/storage-schemas.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { HarnessCatalogEntry, ServerMessage } from '../../shared/protocol.ts';
import { createApiCatalog } from '../bots/api-catalog/index.ts';
import { reduce } from '../engine/reduce.ts';
import { createRoomShell } from '../engine/shell.ts';
import { createInitialRoomState } from '../engine/types.ts';
import { createThumbStore } from '../http/thumbs.ts';
import { buildQuotaSummaryForRoom, createQuotaManager } from '../storage/quota.ts';
import { ProfileStore } from '../storage/profiles.ts';
import { startAppHttpServer } from './http.ts';
import { createAuthRateLimiter } from './rate-limit.ts';
import { createWsRoomCoordinator } from './ws.ts';
import { admitFinalBotCard } from './ws-actions.ts';

function connectWsAndCollect(
  url: string,
): Promise<{ ws: WebSocket; nextMsg: () => Promise<ServerMessage> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue: ServerMessage[] = [];
    const waiters: Array<(m: ServerMessage) => void> = [];
    ws.onmessage = (ev) => {
      const parsed = JSON.parse(String(ev.data)) as ServerMessage;
      const w = waiters.shift();
      if (w) w(parsed);
      else queue.push(parsed);
    };
    ws.onerror = () => {
      reject(new Error('WS error'));
    };
    ws.onopen = () => {
      resolve({
        ws,
        nextMsg: () => {
          const item = queue.shift();
          if (item) return Promise.resolve(item);
          return new Promise<ServerMessage>((res) => {
            waiters.push(res);
          });
        },
      });
    };
  });
}

function setupTestServer(
  dir: string,
  staticDir = path.join(dir, 'missing-dist'),
  availableHarnesses: HarnessCatalogEntry[] = [],
) {
  const quota = createQuotaManager(path.join(dir, 'quota.json'));
  const thumbs = createThumbStore();
  const initial = createInitialRoomState({
    matchId: 'ws-m1',
    fakeMode: true,
    settings: {
      ...createDefaultSettings(),
      map: 'standard',
      region: 'world',
      rounds: 2,
      roundDurationSec: 60,
      moveEnabled: true,
      aiWaitWindowSec: 30,
      showMatchStandings: true,
      pushEnabled: false,
      pushSeconds: 15,
      allowBotPush: true,
      bots: [],
    },
    quotaSummary: buildQuotaSummaryForRoom(quota, { rounds: 2 }),
    tunnel: { mode: 'local', status: 'local', inviteUrl: null, changedSinceStart: false },
    availableHarnesses,
  });
  let coordinatorRef: ReturnType<typeof createWsRoomCoordinator> | null = null;
  const shell = createRoomShell(initial, {
    onStateChange: () => {
      coordinatorRef?.broadcastState();
    },
    saveSettings: () => {},
    confirmQuotaReset: () => Promise.resolve(initial.quotaSummary),
    prepareRound: () =>
      Promise.resolve({
        panoId: 'p1',
        lat: 55,
        lng: 37,
        countryId: '643-eu',
        countryNameRu: 'Россия',
        map: 'standard',
        region: 'world',
        fakeSceneIndex: 0,
      }),
    startBotProcesses: () => undefined,
    releaseBotObserve: () => undefined,
    stopBotProcess: () => undefined,
    stopAllBots: () => undefined,
    clearRoundImages: () => undefined,
    clearThumbs: () => {
      thumbs.clear();
    },
    appendMatchRecord: () => Promise.resolve(),
    logRoundEnd: () => undefined,
  });
  const rateLimiter = createAuthRateLimiter('local');
  const coordinator = createWsRoomCoordinator({
    shell,
    profiles: new ProfileStore(path.join(dir, 'profiles.json')),
    hostToken: 'host-secret-tok',
    guestToken: 'guest-secret-tok',
    browserMapsKey: null,
    fakeMode: true,
    quotaManager: quota,
    rateLimiter,
  });
  coordinatorRef = coordinator;
  const srv = startAppHttpServer({
    port: 0,
    staticDir,
    shell,
    thumbStore: thumbs,
    wsCoordinator: coordinator,
    rateLimiter,
  });
  return { shell, srv, coordinator };
}

// Value: protects=card browsing can burst and then resume as its budget refills; fails_when=all requests are accepted or a rejected request consumes capacity; why_new=the final card read has its own budget; seam=none; no_claim=the card reply is covered by browser navigation.
test('final card browsing has a short burst that replenishes', () => {
  const socket = {};
  for (let i = 0; i < 4; i++) expect(admitFinalBotCard(socket, 1_000)).toBe(true);
  expect(admitFinalBotCard(socket, 1_000)).toBe(false);
  expect(admitFinalBotCard(socket, 1_500)).toBe(true);
  expect(admitFinalBotCard(socket, 1_500)).toBe(false);
  expect(admitFinalBotCard({}, 1_500)).toBe(true);
});

async function waitForRoomMessage(
  client: Awaited<ReturnType<typeof connectWsAndCollect>>,
  predicate: (message: ServerMessage) => boolean,
): Promise<ServerMessage> {
  for (;;) {
    const message = await client.nextMsg();
    if (predicate(message)) return message;
  }
}

async function joinPinTestPeer(
  url: string,
  token: string,
  nick: string,
  color: 'p-1' | 'p-2',
): Promise<Awaited<ReturnType<typeof connectWsAndCollect>>> {
  const client = await connectWsAndCollect(url);
  client.ws.send(JSON.stringify(invitation(token)));
  expect((await client.nextMsg()).type).toBe('hello_ok');
  client.ws.send(JSON.stringify(acceptedJoin(1, nick, color)));
  await waitForRoomMessage(client, (message) => message.type === 'join_ok');
  return client;
}

function catalogResponse(prompt: string) {
  const id = 'example/vision';
  const model = {
    id,
    supports_vision: true,
    supports_tools: true,
    pricing: { prompt, completion: '0', image: '0', request: '0' },
  };
  return {
    env: {
      GEOAISSR_AI_BASE_URL: 'https://openrouter.ai/api/v1',
      GEOAISSR_AI_KEY: 'fake-key',
      GEOAISSR_AI_MODELS: JSON.stringify([id]),
    },
    fetchImpl: () => Promise.resolve(Response.json({ data: [model] })),
  };
}

// A pong bounds the queue without a sleep or another state-producing action.
async function catalogStates(peer: Awaited<ReturnType<typeof joinPinTestPeer>>) {
  const entries: HarnessCatalogEntry[][] = [];
  peer.ws.send(JSON.stringify({ type: 'ping', clientNow: 1 }));
  for (;;) {
    const msg = await peer.nextMsg();
    if (msg.type === 'pong') return entries;
    if (msg.type === 'state') entries.push(msg.view.availableHarnesses);
  }
}

test('a connected host alone sees API price changes, expiry and recovery without a lobby edit', async () => {
  let now = 0;
  const catalog = createApiCatalog(
    () => now,
    () => () => {},
  );
  const harnesses: HarnessCatalogEntry[] = [];
  await catalog.refresh(catalogResponse('0'));
  catalog.attach(harnesses, () => {
    coordinator.broadcastState('host');
  });
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-ws-catalog-'));
  const { shell, srv, coordinator } = setupTestServer(dir, undefined, harnesses);
  try {
    const url = srv.baseUrl.replace('http://', 'ws://') + '/ws';
    const host = await joinPinTestPeer(url, 'host-secret-tok', 'Host', 'p-1');
    const guest = await joinPinTestPeer(url, 'guest-secret-tok', 'Guest', 'p-2');
    coordinator.broadcastState();
    const free = (await catalogStates(host)).at(-1)?.[0]?.apiModels?.[0];
    expect(free?.source).toBe('free');
    expect((await catalogStates(guest)).at(-1)).toEqual([]);

    await catalog.refresh(catalogResponse('0'));
    expect(await catalogStates(host)).toEqual([]);
    await catalog.refresh(catalogResponse('0.000001'));
    const paid = await catalogStates(host);
    expect(paid).toHaveLength(1);
    const changed = paid[0]?.[0]?.apiModels?.[0];
    expect(changed).toMatchObject({
      id: 'example/vision',
      source: 'configured',
      inputUsdPerMillion: 1,
    });
    expect(changed?.checkId).not.toBe(free?.checkId);
    now += 86_400_000;
    expect(catalog.resolve('example/vision')).toBeUndefined();
    expect((await catalogStates(host))[0]?.[0]).toMatchObject({ available: false, models: [] });
    await catalog.refresh(catalogResponse('0'));
    expect((await catalogStates(host))[0]?.[0]).toMatchObject({
      available: true,
      apiModels: [free],
    });
    expect(await catalogStates(guest)).toEqual([]);
  } finally {
    catalog.reset();
    srv.stop();
    shell.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=closing a peer's socket unblocks collection only after the remaining peer
// replies for the current round; fails_when=the stale reply counts or the closed peer is still
// required; why_new=the browser flow keeps both sockets connected; seam=none;
// no_claim=does not exercise the collection timeout.
test('round-pin collection ignores stale replies and lets a disconnected peer go', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-ws-pins-'));
  const { shell, srv, coordinator } = setupTestServer(dir);
  try {
    const url = srv.baseUrl.replace('http://', 'ws://') + '/ws';
    const host = await joinPinTestPeer(url, 'host-secret-tok', 'Host', 'p-1');
    const guest = await joinPinTestPeer(url, 'guest-secret-tok', 'Guest', 'p-2');
    const [hostId, guestId] = shell.getState().playerOrder;
    if (!hostId || !guestId) throw new Error('Expected two joined players');
    shell.dispatch({ type: 'lobby_ready', playerId: guestId, gen: shell.getState().gen });
    expect(shell.dispatch({ type: 'start_match', playerId: hostId })).toBe('ok');
    await waitForRoomMessage(
      host,
      (message) => message.type === 'state' && message.view.loading?.panoId === 'p1',
    );
    const { gen, matchId } = shell.getState();
    shell.dispatch({ type: 'countdown_done', gen, matchId });

    const collection = coordinator.collectRoundPins(gen);
    if (!collection) throw new Error('Expected both connected peers to be asked for pins');
    const closing = { type: 'round_closing', gen } as const;
    expect(await waitForRoomMessage(host, (message) => message.type === 'round_closing')).toEqual(
      closing,
    );
    expect(await waitForRoomMessage(guest, (message) => message.type === 'round_closing')).toEqual(
      closing,
    );

    let scored: boolean | undefined;
    void collection.then((result) => {
      scored = result;
    });
    host.ws.send(JSON.stringify({ type: 'round_pins_sent', seq: 2, gen: gen - 1 }));
    expect(
      await waitForRoomMessage(host, (message) => message.type === 'ack' && message.seq === 2),
    ).toMatchObject({ result: 'ok' });
    guest.ws.close();
    await waitForRoomMessage(
      host,
      (message) =>
        message.type === 'state' &&
        message.view.players.some((player) => player.id === guestId && !player.connected),
    );
    expect(scored).toBeUndefined();

    host.ws.send(JSON.stringify({ type: 'round_pins_sent', seq: 3, gen }));
    expect(
      await waitForRoomMessage(host, (message) => message.type === 'ack' && message.seq === 3),
    ).toMatchObject({ result: 'ok' });
    expect(scored).toBe(true);
  } finally {
    srv.stop();
    shell.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('rate limiter respects CF-Connecting-IP only in tunnel mode and bans after 10 failures', () => {
  const rlTunnel = createAuthRateLimiter('tunnel');
  const req = new Request('http://localhost/ws', {
    headers: { 'cf-connecting-ip': '198.51.100.42' },
  });
  expect(rlTunnel.extractClientIp(req, '127.0.0.1')).toBe('198.51.100.42');

  const rlLocal = createAuthRateLimiter('local');
  expect(rlLocal.extractClientIp(req, '127.0.0.1')).toBe('127.0.0.1');

  for (let i = 0; i < 11; i += 1) {
    rlTunnel.recordAuthFailure('198.51.100.42', 10_000 + i);
  }
  expect(rlTunnel.isBlocked('198.51.100.42', 10_500)).toBe(true);
  expect(rlTunnel.isBlocked('198.51.100.42', 75_000)).toBe(false);
});

// Value: protects=avatar image delivery; fails_when=WebP or cache rules change; why_new=health tests load no assets; seam=none; no_claim=local HTTP does not exercise a public CDN.
test('Orbit wardrobe and stage assets serve real WebP images with revalidation', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-orbit-http-'));
  const { shell, srv } = setupTestServer(dir, path.resolve(import.meta.dir, '../../web/public'));
  try {
    for (const asset of ['/orbit/look.webp', '/orbit-stage/lunar-drift.webp']) {
      const response = await fetch(new URL(asset, srv.baseUrl));
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('image/webp');
      expect(response.headers.get('cache-control')).toBe('no-cache');
      const bytes = Buffer.from(await response.arrayBuffer());
      expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
      expect(bytes.toString('ascii', 8, 12)).toBe('WEBP');
    }
    const sound = await fetch(new URL('/audio/swoosh.ogg', srv.baseUrl));
    expect(sound.status).toBe(200);
    expect(sound.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    await sound.body?.cancel();
  } finally {
    srv.stop();
    shell.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('WS auth rejects bad tokens, supports host join and healthz', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-ws-test-'));
  const { shell, srv } = setupTestServer(dir);
  try {
    const hz = await fetch(`${srv.baseUrl}/healthz`);
    expect(hz.status).toBe(200);
    const hzJson = (await hz.json()) as { ok: boolean; playersOnline: number };
    expect(hzJson.ok).toBe(true);
    expect(hzJson.playersOnline).toBe(0);

    const badClient = await connectWsAndCollect(srv.baseUrl.replace('http://', 'ws://') + '/ws');
    badClient.ws.send(JSON.stringify(invitation('wrong-token')));
    expect((await badClient.nextMsg()).type).toBe('hello_error');

    const hostClient = await connectWsAndCollect(srv.baseUrl.replace('http://', 'ws://') + '/ws');
    hostClient.ws.send(JSON.stringify(invitation('host-secret-tok')));
    expect(await hostClient.nextMsg()).toMatchObject({ type: 'hello_ok', lobbySummary: null });

    hostClient.ws.send(JSON.stringify(acceptedJoin(1, 'Тасс', 'p-1')));
    expect((await hostClient.nextMsg()).type).toBe('join_ok');
    const joined = await fetch(`${srv.baseUrl}/healthz`);
    expect(await joined.json()).toMatchObject({ playersOnline: 1 });
    hostClient.ws.send(JSON.stringify({ type: 'update_lobby', seq: 2, patch: { rounds: 4 } }));
    const next = await hostClient.nextMsg();
    expect(next.type === 'state' || next.type === 'ack').toBe(true);
  } finally {
    srv.stop();
    shell.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('long synchronous sessions do not consume the asynchronous write queue', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-ws-queue-'));
  const { shell, srv } = setupTestServer(dir);
  try {
    const client = await connectWsAndCollect(srv.baseUrl.replace('http://', 'ws://') + '/ws');
    client.ws.send(JSON.stringify(invitation('host-secret-tok')));
    await client.nextMsg();
    client.ws.send(JSON.stringify(acceptedJoin(1, 'Host', 'p-1')));
    await client.nextMsg();
    await client.nextMsg();
    for (let seq = 2; seq < 30; seq += 1) {
      client.ws.send(
        JSON.stringify({ type: 'update_lobby', seq, patch: { rounds: seq % 2 === 0 ? 2 : 3 } }),
      );
      for (;;) {
        const message = await client.nextMsg();
        if (message.type === 'ack') {
          expect(message).toMatchObject({ seq, result: 'ok' });
          break;
        }
      }
    }
    client.ws.close();
  } finally {
    srv.stop();
    shell.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=the last resize in a buffered burst is available at the very next round boundary.
test('NMPZ freezes the last of two back-to-back viewport pings', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-ws-resize-'));
  const { shell, srv } = setupTestServer(dir);
  try {
    const host = await joinPinTestPeer(
      srv.baseUrl.replace('http://', 'ws://') + '/ws',
      'host-secret-tok',
      'Host',
      'p-1',
    );
    const [playerId] = shell.getState().playerOrder;
    if (!playerId) throw new Error('No host');
    expect(shell.dispatch({ type: 'update_lobby', playerId, patch: { nmpz: true } })).toBe('ok');
    const version = shell.getVersion();
    const report = (clientNow: number, width: number, height: number) => {
      host.ws.send(JSON.stringify({ type: 'ping', clientNow, viewport: { width, height } }));
    };
    report(1, 1920, 1080);
    report(2, 960, 540);
    await waitForRoomMessage(host, (m) => m.type === 'pong' && m.clientNow === 2);
    expect(shell.getVersion()).toBe(version);
    const { effects } = reduce(shell.getState(), { type: 'start_match', playerId }, Date.now());
    expect(effects.find((effect) => effect.type === 'prepare_round')).toMatchObject({
      nmpzDisplaySize: { width: 960, height: 540 },
    });
    host.ws.close();
  } finally {
    srv.stop();
    shell.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

type LobbyPeer = Awaited<ReturnType<typeof connectWsAndCollect>>;

async function lobbyCommand(
  peer: LobbyPeer,
  command: {
    type: string;
    seq: number;
    gen?: number;
    lobbyReady?: boolean;
    confirmedReaders?: { gen: number; playerIds: string[]; cancellation?: number };
  },
  result = 'ok',
) {
  peer.ws.send(JSON.stringify(command));
  const ack = await waitForRoomMessage(
    peer,
    (message) => message.type === 'ack' && message.seq === command.seq,
  );
  expect(ack).toMatchObject({ result });
}

function lobbyPeers(dir: string) {
  const { shell, srv } = setupTestServer(dir);
  const url = srv.baseUrl.replace('http://', 'ws://') + '/ws';
  const sockets: WebSocket[] = [];
  const close = () => {
    for (const socket of sockets) socket.close();
    srv.stop();
    shell.dispose();
    rmSync(dir, { recursive: true, force: true });
  };
  const join = async () => {
    const host = await joinPinTestPeer(url, 'host-secret-tok', 'Host', 'p-1');
    sockets.push(host.ws);
    const guest = await connectWsAndCollect(url);
    sockets.push(guest.ws);
    const hello = invitation('guest-secret-tok');
    guest.ws.send(JSON.stringify(hello));
    expect((await guest.nextMsg()).type).toBe('hello_ok');
    guest.ws.send(JSON.stringify(acceptedJoin(1, 'Guest', 'p-2')));
    const joined = await waitForRoomMessage(guest, (m) => m.type === 'join_ok');
    if (joined.type !== 'join_ok') throw new Error('Missing credentials');
    const { playerId, playerSecret } = joined;
    const restore = async () => {
      guest.ws.close();
      await waitForRoomMessage(
        host,
        (m) => m.type === 'state' && m.view.players.some((p) => p.id === playerId && !p.connected),
      );
      const next = await connectWsAndCollect(url);
      sockets.push(next.ws);
      next.ws.send(JSON.stringify({ ...hello, playerId, playerSecret }));
      expect(await next.nextMsg()).toMatchObject({ type: 'hello_ok', restoredPlayerId: playerId });
      return next;
    };
    return { host, guest, playerId, gen: shell.getState().gen, restore };
  };
  return { join, close, state: () => shell.getState() };
}

test('same-socket replays cannot toggle readiness; reconnect restores cancellation but resets seq', async () => {
  const room = lobbyPeers(mkdtempSync(path.join(tmpdir(), 'geo-lobby-replay-')));
  try {
    const { host, guest, gen, playerId, restore } = await room.join();
    const ready = { type: 'lobby_ready', gen, seq: 22 };
    const cancel = { type: 'lobby_unready', gen, seq: 23 };
    await lobbyCommand(guest, ready);
    guest.ws.send(JSON.stringify(cancel));
    // Read the correlated snapshot before consuming the acknowledgement.
    const own = await waitForRoomMessage(guest, (m) => m.type === 'state' && m.lobbySeq === 23);
    expect(own).toMatchObject({ view: { lobbyReadyIds: [], lobbyCancelled: true } });
    const remote = await waitForRoomMessage(
      host,
      (m) => m.type === 'state' && m.view.lobbyCancellation === 1,
    );
    if (remote.type !== 'state') throw new Error('Missing host snapshot');
    expect(remote.lobbySeq).toBeUndefined();
    expect(remote.view.lobbyReadyIds).toEqual([]);
    await waitForRoomMessage(guest, (m) => m.type === 'ack' && m.seq === 23);
    await lobbyCommand(guest, ready);
    await lobbyCommand(guest, { ...ready, seq: 23 });
    expect(room.state().lobbyReadyIds).toEqual([]);
    await lobbyCommand(guest, { ...ready, seq: 24 });
    await lobbyCommand(guest, cancel);
    expect(room.state().lobbyReadyIds).toEqual([playerId]);
    await lobbyCommand(guest, { ...cancel, seq: 25 });
    const restored = await restore();
    expect(await waitForRoomMessage(restored, (m) => m.type === 'state')).toMatchObject({
      view: { lobbyCancelled: true, lobbyReadyIds: [] },
    });
    await lobbyCommand(restored, { ...ready, seq: 1 });
    expect(room.state().lobbyReadyIds).toEqual([playerId]);
  } finally {
    room.close();
  }
});

test('withdrawal beats a queued start with the same names; only a fresh warning can start', async () => {
  const room = lobbyPeers(mkdtempSync(path.join(tmpdir(), 'geo-lobby-cancel-')));
  try {
    const { host, guest, gen, playerId } = await room.join();
    const confirmedReaders = { gen, playerIds: [playerId] };
    const start = { type: 'start_match', lobbyReady: true, seq: 2, confirmedReaders };
    await lobbyCommand(guest, { type: 'lobby_ready', seq: 2, gen });
    await lobbyCommand(guest, { type: 'lobby_unready', seq: 3, gen });
    await lobbyCommand(host, start, 'forbidden');
    await lobbyCommand(host, { type: 'start_match', seq: 3 }, 'forbidden');
    expect(room.state().phase).toBe('LOBBY');
    await lobbyCommand(host, {
      ...start,
      seq: 4,
      confirmedReaders: { ...confirmedReaders, cancellation: 1 },
    });
    expect(room.state().phase).not.toBe('LOBBY');
    expect(room.state().lobbyCancelledIds).toBeUndefined();
    expect(room.state().lobbyCancellation).toBeUndefined();
  } finally {
    room.close();
  }
});

test('start beats late cancellation without mutating the match', async () => {
  const room = lobbyPeers(mkdtempSync(path.join(tmpdir(), 'geo-lobby-start-')));
  try {
    const { host, guest, gen } = await room.join();
    await lobbyCommand(guest, { type: 'lobby_ready', seq: 2, gen });
    await lobbyCommand(host, { type: 'start_match', lobbyReady: true, seq: 2 });
    const match = room.state().matchId;
    await lobbyCommand(guest, { type: 'lobby_unready', seq: 3, gen }, 'invalid');
    expect(room.state().matchId).toBe(match);
    expect(room.state().phase).not.toBe('LOBBY');
    expect(room.state().lobbyReadyIds).toBeUndefined();
    expect(room.state().lobbyCancelledIds).toBeUndefined();
  } finally {
    room.close();
  }
});
