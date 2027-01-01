import type { ServerWebSocket } from 'bun';
import { describe, test, expect } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { encodeStatisticsViewer, statisticsViewerHeader } from '../../shared/statistics.ts';
import { AccountStore } from '../accounts/store.ts';
import { saveSettings } from '../storage/settings.ts';
import { FAKE_HARNESS_CATALOG } from '../dev/fake.ts';
import { parseStartArgs } from '../cli/preflight.ts';
import { createServerLogger } from '../log.ts';
import type { WsClientData } from '../net/ws.ts';
import { createAuthRateLimiter } from '../net/rate-limit.ts';
import { resolveAppPaths } from '../paths.ts';
import { ProfileStore } from '../storage/profiles.ts';
import { createQuotaManager } from '../storage/quota.ts';
import { createRoomRuntime } from './runtime.ts';
import { createRoomTools } from './runtime-tools.ts';
import { createRoomTransport } from './transport.ts';
import { createProfileArchive } from './profile-archive.ts';
import { Directory } from './directory.ts';
import { roomActivity, startDisplacesJoin } from './activity.ts';
import { MAX_HUMANS, type ServerMessage } from '../../shared/protocol.ts';

function fixture(mapCeiling = 10000, pendingReset = false) {
  const root = mkdtempSync(path.join(tmpdir(), 'room-runtime-'));
  const paths = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: path.join(root, 'config'),
    GEOAISSR_DATA_DIR: path.join(root, 'data'),
  });
  const profiles = new ProfileStore(paths.profilesFile);
  if (pendingReset) {
    mkdirSync(path.dirname(paths.quotaFile), { recursive: true });
    writeFileSync(`${paths.quotaFile}.reset-pending`, 'pending');
  }
  const quotaManager = createQuotaManager(paths.quotaFile, Date.now, {
    ceilings: { mapLoads: mapCeiling },
  });
  const base = {
    paths,
    profiles,
    quotaManager,
    cli: parseStartArgs(['--fake', '--no-tunnel'], {}),
    logger: createServerLogger(paths.logsDir),
    rateLimiter: createAuthRateLimiter('local'),
    browserKey: null,
    serverKey: null,
    availableHarnesses: FAKE_HARNESS_CATALOG,
    deps: { fakeStepDelayMs: 10, timing: { countdownMs: 1, roundIntroMs: 1 } },
  };
  const open = (id: string) => {
    const room = createRoomRuntime({ ...base, id, ownerId: id, name: id });
    room.shell.dispatch({
      type: 'player_join',
      playerId: id,
      profileId: id,
      name: id,
      isHost: true,
      color: 'p-1',
      secret: id,
    });
    return room;
  };
  const a = open('alice'),
    b = open('boris');
  return {
    a,
    b,
    base,
    factory: (id: string, ownerId: string, name: string) =>
      createRoomRuntime({ ...base, id, ownerId, name }),
    profiles,
    async close() {
      try {
        await Promise.all([a.dispose(), b.dispose()]);
      } finally {
        rmSync(root, { force: true, recursive: true });
      }
    },
  };
}

function start(room: ReturnType<typeof createRoomRuntime>, playerId: string) {
  return room.shell.dispatch({ type: 'start_match', playerId });
}

test('loading and round results count as active even if everyone disconnects', async () => {
  const f = fixture();
  const { shell } = f.a;
  const activity = () => roomActivity([shell.getState()]);
  try {
    expect(start(f.a, 'alice')).toBe('ok');
    expect(shell.getState().phase).toBe('ROUND_LOADING');
    expect(activity()).toEqual({ rooms: 1, activeMatches: 1, playersOnline: 1 });
    shell.dispatch({ type: 'pano_loaded', playerId: 'alice', roundNumber: 1 });
    await waitUntil(() => shell.getState().phase === 'ROUND_ACTIVE');
    shell.dispatch({ type: 'submit_guess', playerId: 'alice', lat: 10, lng: 10, roundNumber: 1 });
    expect(shell.getState().phase).toBe('ROUND_RESULTS');
    shell.dispatch({ type: 'player_disconnect', playerId: 'alice' });
    expect(activity()).toEqual({ rooms: 1, activeMatches: 1, playersOnline: 0 });
    shell.dispatch({ type: 'player_reconnect', playerId: 'alice', isHost: true });
    shell.dispatch({ type: 'end_match', playerId: 'alice' });
    expect(shell.getState().phase).toBe('FINAL');
    expect(activity()).toEqual({ rooms: 1, activeMatches: 0, playersOnline: 1 });
  } finally {
    await f.close();
  }
});

test('online seats include a late spectator and exclude the bot playing the round', async () => {
  const f = fixture();
  const { shell } = f.a;
  try {
    expect(shell.dispatch({ type: 'add_bot', playerId: 'alice' })).toBe('ok');
    expect(start(f.a, 'alice')).toBe('ok');
    expect(Object.keys(shell.getState().loadingOrActive?.bots ?? {})).toHaveLength(1);
    expect(roomActivity([shell.getState()]).playersOnline).toBe(1);
    shell.dispatch({
      type: 'player_join',
      playerId: 'guest',
      profileId: 'guest',
      name: 'Guest',
      secret: 'guest',
      color: 'p-3',
      isHost: false,
    });
    expect(shell.getState().players.guest?.isSpectator).toBe(true);
    expect(roomActivity([shell.getState()]).playersOnline).toBe(2);
  } finally {
    await f.close();
  }
});

async function waitUntil(condition: () => boolean, timeoutMs = 1500) {
  const end = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > end) throw new Error('Room did not reach expected state');
    await Bun.sleep(5);
  }
}

test('live rooms isolate their settings, rounds and media while sharing completed history', async () => {
  const f = fixture();
  const { a, b } = f;
  try {
    a.shell.dispatch({ type: 'update_lobby', playerId: 'alice', patch: { rounds: 1 } });
    expect(b.shell.getState().settings.rounds).not.toBe(1);
    expect(start(a, 'alice')).toBe('ok');
    expect(start(b, 'boris')).toBe('ok');
    a.shell.dispatch({ type: 'pano_loaded', playerId: 'alice', roundNumber: 1 });
    await waitUntil(() => a.shell.getState().phase === 'ROUND_ACTIVE');
    const { matchId } = a.shell.getState();
    a.shell.dispatch({ type: 'submit_guess', playerId: 'alice', lat: 10, lng: 10, roundNumber: 1 });
    a.shell.dispatch({ type: 'end_match', playerId: 'alice' });
    await a.shell.flushMatchWrites();
    expect(b.shell.getMatchRecords().map((r) => r.matchId)).toEqual([matchId]);
    const id = b.thumbStore.put(Buffer.from('second-room'));
    expect(a.thumbStore.get(id)).toBeNull();
    const phase = b.shell.getState().phase;
    await a.dispose();
    expect(b.thumbStore.get(id)?.toString()).toBe('second-room');
    expect(b.shell.getState().phase).toBe(phase);
    expect(b.shell.getState().players.alice).toBeUndefined();
  } finally {
    await f.close();
  }
});

test('a concurrent start cannot claim the same remaining provider allowance', async () => {
  const f = fixture(16);
  try {
    for (const [room, id] of [
      [f.a, 'alice'],
      [f.b, 'boris'],
    ] as const)
      room.shell.dispatch({ type: 'update_lobby', playerId: id, patch: { rounds: 1 } });
    expect(start(f.a, 'alice')).toBe('ok');
    expect(start(f.b, 'boris')).toBe('invalid');
    expect(f.b.shell.getState().phase).toBe('LOBBY');
    await f.a.dispose();
    expect(start(f.b, 'boris')).toBe('ok');
  } finally {
    await f.close();
  }
});

test('account room statistics ignore a legacy bearer and accept the injected identity', async () => {
  const f = fixture();
  try {
    const profile = await f.profiles.create({
      profileId: 'alice',
      nick: 'Alice',
      color: 'p-1',
      role: 'host',
      diagnosticsAccepted: true,
    });
    const url = new URL('http://localhost/api/statistics');
    const headers = { authorization: `Bearer ${profile.profileToken}` };
    const unbound = new Request(url, { headers });
    expect((await f.a.statisticsFor(profile, unbound, url))?.status).toBe(412);
    const req = new Request(url, {
      headers: { ...headers, [statisticsViewerHeader]: encodeStatisticsViewer(profile.profileId) },
    });
    expect((await f.a.statistics(req, url))?.status).toBe(401);
    expect((await f.a.statisticsFor(profile, req, url))?.status).toBe(200);
    expect((await f.a.statistics(req, url))?.status).toBe(401);
  } finally {
    await f.close();
  }
});

test('bot callbacks require a live token from the addressed room', async () => {
  const a = createRoomTools('a', 3000),
    b = createRoomTools('b', 3000);
  const token = a.api.registerBot({ dispatch: () => Promise.resolve({ text: 'ok' }) });
  const call = (room: typeof a) => {
    const url = new URL(`${room.api.baseUrl}/tool/observe`);
    return room.botTools(
      new Request(url, {
        method: 'POST',
        body: '{}',
        headers: { authorization: `Bearer ${token}` },
      }),
      url,
    );
  };
  expect((await call(b)).status).toBe(401);
  expect((await call(a)).status).toBe(200);
  a.api.close();
  expect((await call(a)).status).toBe(401);
});

test('closing a room during simultaneous bot turns only cancels its own game', async () => {
  const f = fixture();
  try {
    for (const [room, id] of [
      [f.a, 'alice'],
      [f.b, 'boris'],
    ] as const) {
      expect(room.shell.dispatch({ type: 'add_bot', playerId: id })).toBe('ok');
      expect(start(room, id)).toBe('ok');
      room.shell.dispatch({ type: 'pano_loaded', playerId: id, roundNumber: 1 });
    }
    await waitUntil(() =>
      [f.a, f.b].every((room) => room.shell.getState().phase === 'ROUND_ACTIVE'),
    );
    await f.a.dispose();
    await waitUntil(() =>
      Object.values(f.b.shell.getState().loadingOrActive?.bots ?? {}).some(
        (bot) => bot.status === 'done',
      ),
    );
    expect(f.b.shell.getState().phase).toBe('ROUND_ACTIVE');
  } finally {
    await f.close();
  }
});

const actor = (profileId: string) => ({
  profileId,
  login: profileId,
  nick: profileId,
  color: 'p-1' as const,
  canHost: true,
  isOwner: false,
});

// Generated by /ship (Step 7).
// Value: protects=reserved seats and room capacity across admission and closure;
// fails_when=a return is refused, a member joins two rooms, or closing frees capacity early;
// why_new=two independent lobbies never reach either limit; seam=none;
// no_claim=WebSocket reconnect behavior (directory reservations only).
test('full rooms admit returning members only and closing rooms retain their slot', async () => {
  const f = fixture();
  const dir = new Directory(f.factory, actor, () => {});
  try {
    const ids = Array.from({ length: 8 }, (_, i) => dir.create(actor(`host-${i}`), `Room ${i}`));
    const [full, peer] = ids;
    if (!full || !peer) throw new Error('Missing test rooms');
    for (let i = 1; i < MAX_HUMANS; i++) dir.join(actor(`guest-${i}`), full);
    expect(() => {
      dir.join(actor('visitor'), full);
    }).toThrow('The room is full');
    dir.join(actor('guest-1'), full);
    expect(() => {
      dir.join(actor('guest-1'), peer);
    }).toThrow('Leave your current room first');
    const listing = dir.list('guest-1');
    expect(listing.activeRoomId).toBe(full);
    expect(listing.rooms.find((r) => r.id === full)?.players).toBe(MAX_HUMANS);
    const pending = dir.close(dir.require(peer));
    try {
      expect(() => dir.create(actor('replacement'), 'Replacement')).toThrow('All rooms are in use');
    } finally {
      await pending;
    }
    const replacement = dir.create(actor('replacement'), 'Replacement');
    expect(dir.list('replacement').activeRoomId).toBe(replacement);
  } finally {
    try {
      await dir.stop();
    } finally {
      await f.close();
    }
  }
});

function roomRequests(f: ReturnType<typeof fixture>) {
  const { paths, profiles, rateLimiter, quotaManager } = f.base;
  const transport = createRoomTransport({
    sessionFile: {
      file: path.join(paths.dataDir, 'account-sessions.json'),
      installationId: 'fixture',
    },
    profiles,
    rateLimiter,
    quotaManager,
    factory: f.factory,
    publicOrigin: null,
    bootstrap: 'owner-proof',
    archive: createProfileArchive(paths.matchesFile, profiles, rateLimiter, {
      answers: {},
      journals: new Map(),
    }),
  });
  async function request(
    route: string,
    cookie: string,
    body?: Record<string, unknown>,
    headers?: Record<string, string>,
  ) {
    const origin = 'http://localhost';
    const url = new URL(`/api/${route}`, origin);
    const response = await transport.handle(
      new Request(url, {
        method: body ? 'POST' : 'GET',
        headers: { origin, cookie, 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      }),
      url,
    );
    if (!response) throw new Error('Missing room response');
    return response;
  }
  return {
    transport,
    request,
    async enroll(login: string, proof: Record<string, string>) {
      const response = await request('account/enroll', '', {
        diagnosticsAccepted: true,
        login,
        password: 'synthetic-only-password',
        ...proof,
      });
      const cookie = response.headers.get('set-cookie')?.split(';')[0];
      if (!cookie) throw new Error('Missing account session');
      return cookie;
    },
    list: async (cookie: string): Promise<unknown> => (await request('rooms', cookie)).json(),
    confirm: (cookie: string) => request('rooms/confirm-quota-reset', cookie, {}),
  };
}

async function openOwnerSocket(api: ReturnType<typeof roomRequests>) {
  const cookie = await api.enroll('owner', { bootstrap: 'owner-proof' });
  const response = await api.request('rooms/create', cookie, { name: 'Game' });
  expect(response.status).toBe(200);
  const { roomId } = (await response.json()) as { roomId: string };
  return openAccountSocket(api, cookie, roomId, 'owner');
}

function openAccountSocket(
  api: ReturnType<typeof roomRequests>,
  cookie: string,
  roomId: string,
  connId: string,
) {
  const url = new URL(`http://localhost/ws?room=${roomId}`);
  const req = new Request(url, { headers: { origin: url.origin, cookie } });
  const ip = '127.0.0.1';
  const accountRoom = api.transport.upgrade(req, url, ip);
  if (accountRoom instanceof Response) throw new Error('Room upgrade rejected');
  const data: WsClientData = {
    accountRoom,
    ip,
    connId,
    authenticated: false,
    role: null,
    playerId: null,
    authTimer: null,
    authenticatedAt: null,
    lastSeqByPlayer: new Map(),
    countedPanoRounds: new Set(),
  };
  const acks: [number, string][] = [];
  const messages = new Map<number, string>();
  const closes: number[] = [];
  const socket = {
    readyState: 1,
    data,
    send(raw: string) {
      const msg = JSON.parse(raw) as ServerMessage;
      if (msg.type === 'ack') {
        acks.push([msg.seq, msg.result]);
        if (msg.message) messages.set(msg.seq, msg.message);
      }
    },
    // Record the close request without delivering the transport's close callback yet.
    close(code: number) {
      closes.push(code);
    },
  } as unknown as ServerWebSocket<WsClientData>;
  api.transport.open(socket);
  expect(data.authenticated).toBe(true);
  function edit(seq: number, nick: string) {
    const msg = { type: 'update_profile', seq, nick, color: 'p-1' };
    api.transport.message(socket, JSON.stringify(msg));
  }
  return { cookie, socket, data, acks, messages, closes, edit, profileId: accountRoom.profileId };
}

for (const session of ['signed out', 'active']) {
  test(`queued profile edits while the session is ${session}`, async () => {
    const f = fixture();
    const api = roomRequests(f);
    const gate = Promise.withResolvers<undefined>();
    try {
      const client = await openOwnerSocket(api);
      const started: string[] = [];
      const edit = f.profiles.edit.bind(f.profiles);
      f.profiles.edit = async (...args) => {
        started.push(args[1]);
        await gate.promise;
        return edit(...args);
      };
      client.edit(1, 'First');
      client.edit(2, 'Second');
      expect(started).toEqual(['First']);
      const drained = client.data.pendingAction;
      expect(client.data.pendingActionCount).toBe(2);
      expect(client.acks).toEqual([]);
      if (session === 'signed out') {
        expect((await api.request('account/logout', client.cookie, {})).status).toBe(200);
        expect(client.closes).toEqual([4009]);
        expect(client.data.authenticated).toBe(false);
      }
      gate.resolve(undefined);
      await drained;
      api.transport.close(client.socket);
      const signedOut = session === 'signed out';
      expect(started).toEqual(signedOut ? ['First'] : ['First', 'Second']);
      expect(f.profiles.getById(client.profileId)?.nick).toBe(signedOut ? 'First' : 'Second');
      const expected: typeof client.acks = [[1, 'ok']];
      if (!signedOut) expected.push([2, 'ok']);
      expect(client.acks).toEqual(expected);
    } finally {
      gate.resolve(undefined);
      await api.transport.stop();
      await f.close();
    }
  });
}

// Value: protects=installation-wide reset authority and durability; fails_when=a room host can
// confirm, failed persistence unlocks play or peer lobbies stay blocked; seam=local HTTP requests.
test('only the owner can confirm a pending reset and unblock all rooms after persistence', async () => {
  const f = fixture(10000, true);
  try {
    const { profiles, paths, quotaManager } = f.base;
    const host = await profiles.create({
      profileId: 'alice',
      nick: 'Alice',
      role: 'host',
      color: 'p-1',
      diagnosticsAccepted: true,
    });
    const api = roomRequests(f);
    const ordinary = await api.enroll('alice', { code: host.profileToken });
    const owner = await api.enroll('owner', { bootstrap: 'owner-proof' });
    expect(await api.list(ordinary)).not.toHaveProperty('needsResetConfirm');
    expect(await api.list(owner)).toMatchObject({ needsResetConfirm: true });
    expect((await api.confirm(ordinary)).status).toBe(403);
    expect(quotaManager.needsResetConfirm()).toBe(true);
    // Block the atomic ledger rename without relying on filesystem permissions.
    mkdirSync(paths.quotaFile);
    expect((await api.confirm(owner)).status).toBe(500);
    for (const room of [f.a, f.b])
      expect(room.shell.getState().quotaSummary.needsResetConfirm).toBe(true);
    expect(start(f.a, 'alice')).toBe('invalid');
    expect(existsSync(`${paths.quotaFile}.reset-pending`)).toBe(true);
    rmSync(paths.quotaFile, { recursive: true });
    expect((await api.confirm(owner)).status).toBe(200);
    expect(await api.list(owner)).toMatchObject({ needsResetConfirm: false });
    expect(existsSync(paths.quotaFile)).toBe(true);
    expect(createQuotaManager(paths.quotaFile).needsResetConfirm()).toBe(false);
    for (const room of [f.a, f.b])
      expect(room.shell.getState().quotaSummary.needsResetConfirm).toBe(false);
    expect((await api.confirm(owner)).status).toBe(409);
    expect(start(f.b, 'boris')).toBe('ok');
  } finally {
    await f.close();
  }
});

test('explicit round and final departures keep scores but only disconnected guests keep seats', async () => {
  const f = fixture();
  const dir = new Directory(f.factory, actor, () => {});
  try {
    const room = dir.require(dir.create(actor('host'), 'Game'));
    const { shell } = room.runtime;
    const seats = [
      ['host', 'p-1'],
      ['early', 'p-2'],
      ['late', 'p-3'],
      ['offline', 'p-4'],
    ] as const;
    for (const [playerId, color] of seats) {
      const isHost = playerId === 'host';
      if (!isHost) dir.join(actor(playerId), room.id);
      shell.dispatch({
        type: 'player_join',
        playerId,
        profileId: playerId,
        name: playerId,
        secret: playerId,
        color,
        isHost,
      });
      if (!isHost) shell.dispatch({ type: 'lobby_ready', playerId, gen: shell.getState().gen });
    }
    expect(start(room.runtime, 'host')).toBe('ok');
    for (const [playerId] of seats)
      shell.dispatch({ type: 'pano_loaded', playerId, roundNumber: 1 });
    await waitUntil(() => shell.getState().phase === 'ROUND_ACTIVE');
    const target = shell.getState().loadingOrActive?.target;
    if (!target) throw new Error('Missing round target');
    for (const playerId of ['early', 'late', 'offline', 'host']) {
      shell.dispatch({
        type: 'submit_guess',
        playerId,
        lat: target.lat,
        lng: target.lng,
        roundNumber: 1,
      });
      if (playerId === 'early') dir.leave(actor(playerId), room);
    }
    expect(shell.getState().phase).toBe('ROUND_RESULTS');
    expect(roomActivity([shell.getState()]).playersOnline).toBe(3);
    shell.dispatch({ type: 'end_match', playerId: 'host' });
    expect(shell.getState().phase).toBe('FINAL');
    for (const playerId of ['late', 'offline'])
      shell.dispatch({ type: 'player_disconnect', playerId });
    dir.leave(actor('late'), room);
    shell.dispatch({ type: 'play_again', playerId: 'host', gen: shell.getState().gen });
    const lobby = shell.getState();
    expect(lobby.playerOrder).toEqual(['host', 'offline']);
    for (const id of ['early', 'late']) {
      expect(lobby.players[id]).toBeUndefined();
      expect(lobby.previousFinal?.players[id]?.totalScore).toBeGreaterThan(0);
      expect(dir.current(id)).toBeUndefined();
    }
    shell.dispatch({ type: 'player_reconnect', playerId: 'offline', isHost: false });
    expect(shell.getState().players.offline?.finalViewerId).toBe('offline');
    const confirmedReaders = { gen: lobby.gen, playerIds: ['offline'] };
    expect(shell.dispatch({ type: 'start_match', playerId: 'host', confirmedReaders })).toBe('ok');
    expect(Object.keys(shell.getState().loadingOrActive?.humanGuesses ?? {})).toEqual([
      'host',
      'offline',
    ]);
  } finally {
    await dir.stop();
    await f.close();
  }
});

test('host revocation removes the room even if asynchronous disposal rejects', async () => {
  const f = fixture();
  const dir = new Directory(f.factory, actor, () => {});
  try {
    const room = dir.require(dir.create(actor('host'), 'Game'));
    const dispose = room.runtime.dispose;
    room.runtime.dispose = async () => {
      await dispose();
      throw new Error('Disposal failed');
    };
    const pending = dir.revokeHost('host');
    expect(dir.own('host')).toBeUndefined();
    await pending;
  } finally {
    await dir.stop();
    await f.close();
  }
});

describe('room directory readmission', () => {
  test('only explicit leave blocks the profile for the rest of the current match', async () => {
    const f = fixture();
    const dir = new Directory(f.factory, actor, () => {});
    const guest = actor('guest');
    try {
      const room = dir.require(dir.create(actor('host'), 'Game'));
      const { shell } = room.runtime;
      shell.dispatch({
        type: 'player_join',
        playerId: 'host',
        profileId: 'host',
        name: 'host',
        secret: 'host',
        color: 'p-1',
        isHost: true,
      });
      const admitGuest = () => {
        dir.join(guest, room.id);
        shell.dispatch({
          type: 'player_join',
          playerId: 'seat',
          profileId: guest.profileId,
          name: guest.nick,
          secret: 'seat',
          color: 'p-2',
          isHost: false,
        });
        shell.dispatch({ type: 'lobby_ready', playerId: 'seat', gen: shell.getState().gen });
      };
      admitGuest();
      expect(start(room.runtime, 'host')).toBe('ok');
      for (const playerId of ['host', 'seat'])
        shell.dispatch({ type: 'pano_loaded', playerId, roundNumber: 1 });
      await waitUntil(() => shell.getState().phase === 'ROUND_ACTIVE');

      shell.dispatch({ type: 'player_disconnect', playerId: 'seat' });
      dir.join(guest, room.id);
      shell.dispatch({ type: 'player_reconnect', playerId: 'seat', isHost: false });
      expect(shell.getState().players.seat?.connected).toBe(true);
      dir.leave(guest, room);
      expect(shell.getState().phase).toBe('ROUND_ACTIVE');
      expect(() => {
        dir.join(guest, room.id);
      }).toThrow('You can rejoin after the match ends');
      expect(dir.current(guest.profileId)).toBeUndefined();

      shell.dispatch({ type: 'end_match', playerId: 'host' });
      shell.dispatch({ type: 'play_again', playerId: 'host', gen: shell.getState().gen });
      expect(shell.getState().phase).toBe('LOBBY');
      admitGuest();
      expect(start(room.runtime, 'host')).toBe('ok');
      expect(shell.getState().loadingOrActive?.humanGuesses.seat).toBeDefined();
    } finally {
      await dir.stop();
      await f.close();
    }
  });
});

test('account runtime attributes one setup to the seat and ignores stale or revoked sockets', async () => {
  const f = fixture();
  const api = roomRequests(f);
  const records: Record<string, unknown>[] = [];
  const log = f.base.logger.log;
  f.base.logger.log = (event, data) => {
    if (event === 'client_telemetry') records.push(data);
    log(event, data);
  };
  try {
    const client = await openOwnerSocket(api);
    const session = client.data.accountRoom?.sessionId;
    if (!session) throw new Error('Missing session');
    const setup = {
      kind: 'setup',
      browser: 'Firefox 142',
      os: session,
      width: 1900,
      height: 960,
      screenWidth: 3840,
      screenHeight: 2160,
      dpr: 2,
      refreshHz: null,
      cores: 2,
      webgl2: false,
      offscreen: true,
      reducedMotion: false,
    };
    function send(report: unknown) {
      api.transport.message(
        client.socket,
        JSON.stringify({ type: 'telemetry', version: '0.7.20', report }),
      );
    }
    send(setup);
    send(setup);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      playerId: client.data.playerId,
      connectionId: 'owner',
      report: { browser: setup.browser },
    });
    expect(JSON.stringify(records)).not.toContain(session);
    expect(client.acks).toEqual([]);
    expect(client.data.lastSeqByPlayer.size).toBe(0);
    const report = { kind: 'renderer', renderer: 'webgl', reason: null, gpu: null, workers: 1 };
    const active = client.data.playerId;
    client.data.playerId = 'missing';
    send(report);
    client.data.playerId = active;
    expect((await api.request('account/logout', client.cookie, {})).status).toBe(200);
    send(report);
    expect(records).toHaveLength(1);
    api.transport.close(client.socket);
  } finally {
    await api.transport.stop();
    await f.close();
  }
});

test('pooled rooms can run six and five bots but cannot claim a twelfth', async () => {
  const f = fixture();
  try {
    for (const [room, playerId] of [
      [f.a, 'alice'],
      [f.b, 'boris'],
    ] as const) {
      room.shell.dispatch({ type: 'update_lobby', playerId, patch: { rounds: 1 } });
      for (let i = 0; i < 6; i++)
        expect(room.shell.dispatch({ type: 'add_bot', playerId })).toBe('ok');
    }
    expect(start(f.a, 'alice')).toBe('ok');
    expect(start(f.b, 'boris')).toBe('invalid');
    const bot = f.b.shell.getState().settings.bots[0];
    if (!bot) throw new Error('Missing bot');
    expect(
      f.b.shell.dispatch({
        type: 'update_bot',
        playerId: 'boris',
        botId: bot.id,
        patch: { enabled: false },
      }),
    ).toBe('ok');
    expect(start(f.b, 'boris')).toBe('ok');
    expect(Object.keys(f.a.shell.getState().loadingOrActive?.bots ?? {})).toHaveLength(6);
    expect(Object.keys(f.b.shell.getState().loadingOrActive?.bots ?? {})).toHaveLength(5);
  } finally {
    await f.close();
  }
});

test('directory gives humans priority in lobby but reserves playing seats during a match', async () => {
  const f = fixture();
  const directory = new Directory(
    () => f.a,
    actor,
    () => {},
  );
  try {
    const id = directory.create(actor('alice'), 'Room');
    for (let i = 0; i < 11; i++)
      expect(f.a.shell.dispatch({ type: 'add_bot', playerId: 'alice' })).toBe('ok');
    directory.join(actor('guest'), id);
    expect(directory.list('guest').rooms[0]).toMatchObject({ players: 2, capacity: 8 });
    f.a.shell.dispatch({ type: 'update_lobby', playerId: 'alice', patch: { rounds: 1 } });
    expect(start(f.a, 'alice')).toBe('ok');
    expect(directory.list('guest').rooms[0]).toMatchObject({ players: 1, capacity: 1 });
    expect(directory.current('guest')).toBeUndefined();
    expect(() => {
      directory.join(actor('guest'), id);
    }).toThrow('full');
    directory.join(actor('alice'), id);
    expect(directory.current('alice')?.id).toBe(id);
  } finally {
    await f.close();
  }
});

test('a host cannot start over an admitted guest between HTTP join and socket open', async () => {
  const f = fixture();
  const api = roomRequests(f);
  try {
    const host = await openOwnerSocket(api);
    const roomId = host.data.accountRoom?.roomId;
    if (!roomId) throw new Error('Missing room');
    const guest = { nick: 'Guest', role: 'guest', color: 'p-2' } as const;
    const profile = await f.profiles.create({ ...guest, diagnosticsAccepted: true });
    const cookie = await api.enroll('guest', { code: profile.profileToken });
    const send = (type: string, seq: number) => {
      api.transport.message(host.socket, JSON.stringify({ type, seq }));
    };
    for (let seq = 1; seq <= 11; seq++) {
      send('add_bot', seq);
      expect(host.acks.at(-1)).toEqual([seq, 'ok']);
    }
    expect((await api.request('rooms/join', cookie, { roomId })).status).toBe(200);
    send('start_match', 12);
    expect(host.acks.at(-1)).toEqual([12, 'invalid']);
    expect(host.messages.get(12)).toContain('A player is joining');
    expect(await api.list(cookie)).toMatchObject({
      activeRoomId: roomId,
      rooms: [{ phase: 'LOBBY', players: 2 }],
    });
    const guestSocket = openAccountSocket(api, cookie, roomId, 'guest');
    expect(guestSocket.data.playerId).toBeTruthy();
  } finally {
    await api.transport.stop();
    await f.close();
  }
});

test('start counts only live, unseated reservations beyond available human seats', async () => {
  const f = fixture();
  try {
    for (let i = 0; i < 10; i++)
      expect(f.a.shell.dispatch({ type: 'add_bot', playerId: 'alice' })).toBe('ok');
    const members = new Map([
      ['alice', Infinity],
      ['guest', Date.now() + 30000],
      ['expired', Date.now()],
    ]);
    const state = f.a.shell.getState();
    expect(startDisplacesJoin(state, 0, members)).toBe(false);
    members.set('another', Date.now() + 30000);
    expect(startDisplacesJoin(state, 0, members)).toBe(true);
  } finally {
    await f.close();
  }
});

test('only the installation owner inherits the API catalog and saved API opponents', async () => {
  const f = fixture();
  const rooms: ReturnType<typeof createRoomRuntime>[] = [];
  try {
    const bootstrap = 'fixture-owner-proof';
    const accounts = new AccountStore(f.profiles, bootstrap);
    const password = 'fixture-password';
    const owner = await accounts.enroll({
      diagnosticsAccepted: true,
      login: 'Operator',
      password,
      bootstrap,
    });
    const invite = await accounts.createInvite(owner.profileId);
    const host = await accounts.enroll({
      diagnosticsAccepted: true,
      login: 'Host',
      password,
      invite,
    });
    await accounts.setHost(owner.profileId, host.profileId, true);
    expect(accounts.get(host.profileId)?.canHost).toBe(true);

    expect(f.a.shell.dispatch({ type: 'add_bot', playerId: 'alice' })).toBe('ok');
    const { settings } = f.a.shell.getState();
    const [cli] = settings.bots;
    if (!cli) throw new Error('Expected a CLI opponent');
    const model = 'operator/model';
    saveSettings(f.base.paths.settingsFile, {
      ...settings,
      bots: [
        cli,
        { ...cli, id: 'api-bot', color: 'p-3', harness: 'api', model },
        {
          ...cli,
          id: 'mixed',
          color: 'p-4',
          playStyle: 'detective',
          eyes: { harness: 'api', model },
        },
      ],
    });
    const availableHarnesses = [
      ...FAKE_HARNESS_CATALOG,
      { id: 'api' as const, available: true, readsOwnerFiles: false, models: [model] },
    ];
    function open(ownerId: string) {
      const room = createRoomRuntime({
        ...f.base,
        id: ownerId,
        ownerId,
        name: 'room',
        availableHarnesses,
      });
      rooms.push(room);
      return room.shell.getState();
    }
    for (const id of [host.profileId, 'unknown']) {
      const state = open(id);
      expect(state.availableHarnesses).toEqual(FAKE_HARNESS_CATALOG);
      expect(state.settings.bots.map((slot) => slot.id)).toEqual([cli.id]);
    }
    const privileged = open(owner.profileId);
    expect(privileged.availableHarnesses).toEqual(availableHarnesses);
    expect(privileged.settings.bots.some((slot) => slot.model === model)).toBe(true);
  } finally {
    await Promise.all(rooms.map((room) => room.dispose()));
    await f.close();
  }
});

// Value: protects=revocation of live and reconnecting sockets; fails_when=a sibling logout leaves a socket authorized;
// why_new=global logout from another browser; seam=room transport; no_claim=browser reconnect UI.
test('global logout from a second device disconnects the active room and rejects reconnects', async () => {
  const f = fixture();
  const api = roomRequests(f);
  try {
    const owner = await openOwnerSocket(api);
    const second = await api.request('account/login', '', {
      login: 'owner',
      password: 'synthetic-only-password',
    });
    const cookie = second.headers.get('set-cookie')?.split(';')[0];
    if (!cookie) throw new Error('Missing sibling session');
    expect((await api.request('account/logout-all', cookie, {})).status).toBe(200);
    expect(owner.data.authenticated).toBe(false);
    expect(owner.closes).toContain(4009);
    expect((await api.request('account/activity', owner.cookie, {})).status).toBe(401);
    const url = new URL(`http://localhost/ws?room=${owner.data.accountRoom?.roomId}`);
    const req = new Request(url, { headers: { origin: url.origin, cookie: owner.cookie } });
    const reconnect = api.transport.upgrade(req, url, '127.0.0.1');
    expect(reconnect).toBeInstanceOf(Response);
    if (reconnect instanceof Response) expect(reconnect.status).toBe(403);
    api.transport.close(owner.socket);
  } finally {
    await api.transport.stop();
    await f.close();
  }
});

test('an upgraded account with a reserved seat must acknowledge before any room access', async () => {
  const f = fixture();
  const api = roomRequests(f);
  try {
    const client = await openOwnerSocket(api);
    const { data, cookie, socket, closes, profileId } = client;
    const roomId = data.accountRoom?.roomId;
    if (!roomId) throw new Error('Missing room');
    const url = new URL(`http://localhost/ws?room=${roomId}`);
    const req = new Request(url, { headers: { origin: url.origin, cookie } });
    const upgrade = () => api.transport.upgrade(req, url, '127.0.0.1');
    const admitted = upgrade();
    if (admitted instanceof Response) throw new Error('Missing reservation');
    await f.profiles.mutateRegistry((_, profiles) => {
      for (const [index, profile] of profiles.entries())
        profiles[index] = { ...profile, diagnosticsAccepted: undefined };
    });
    for (const route of ['rooms', 'statistics', 'statistics/history'])
      expect((await api.request(route, cookie)).status).toBe(401);
    for (const route of ['create', 'join', 'profile', 'leave', 'close', 'confirm-quota-reset'])
      expect((await api.request(`rooms/${route}`, cookie, { roomId })).status).toBe(401);
    const denied = upgrade();
    expect(denied).toBeInstanceOf(Response);
    if (denied instanceof Response) expect(denied.status).toBe(403);
    client.edit(1, 'Blocked');
    expect(closes).toContain(4009);
    expect(f.profiles.getById(profileId)?.nick).not.toBe('Blocked');
    api.transport.close(socket);
    closes.length = 0;
    expect(data.authenticated).toBe(false);
    api.transport.open(socket);
    expect(data.authenticated).toBe(false);
    expect(closes).toEqual([4009]);
    const me = await api.request('account/me', cookie);
    const { diagnosticsChallenge } = (await me.json()) as { diagnosticsChallenge: string };
    const accepted = await api.request('account/diagnostics', cookie, {
      challenge: diagnosticsChallenge,
      diagnosticsAccepted: true,
    });
    expect(accepted.status).toBe(200);
    expect((await api.request('rooms', cookie)).status).toBe(200);
    const resumed = openAccountSocket(api, cookie, roomId, 'restored');
    expect(resumed.profileId).toBe(profileId);
    api.transport.close(resumed.socket);
  } finally {
    await api.transport.stop();
    await f.close();
  }
});

test('a seated account uses the same private filter as the directory and cannot write after logout', async () => {
  const f = fixture();
  const api = roomRequests(f);
  try {
    const client = await openOwnerSocket(api);
    const headers = { [statisticsViewerHeader]: encodeStatisticsViewer(client.profileId) };
    const read = () => api.request('statistics', client.cookie, undefined, headers);
    const update = (filter: string) =>
      api.request('statistics/preferences', client.cookie, { filter }, headers);
    expect((await update('all')).status).toBe(204);
    expect(await (await read()).json()).toMatchObject({ filter: 'all' });
    const roomId = client.data.accountRoom?.roomId;
    if (!roomId) throw new Error('Missing room');
    expect((await api.request('rooms/close', client.cookie, { roomId })).status).toBe(200);
    expect(await (await read()).json()).toMatchObject({ filter: 'all' });
    expect((await api.request('account/logout', client.cookie, {})).status).toBe(200);
    expect((await update('completed')).status).toBe(401);
    expect(f.profiles.getById(client.profileId)?.statisticsFilter).toBe('all');
    api.transport.close(client.socket);
  } finally {
    await api.transport.stop();
    await f.close();
  }
});
