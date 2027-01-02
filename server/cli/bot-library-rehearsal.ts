import { expect } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ClientMessage, ClientViewState, ServerMessage } from '../../shared/protocol.ts';
import type { StoredProfile } from '../../shared/storage-schemas.ts';
import { resolveAppPaths } from '../paths.ts';
import { parseStartArgs } from './preflight.ts';
import { startGeoServer, type RunningGeoServer } from './start.ts';

export async function disposable(run: (root: string) => Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), 'geo-cutover-'));
  const previous = [process.env.GEOAISSR_CONFIG_DIR, process.env.GEOAISSR_DATA_DIR];
  try {
    await run(root);
  } finally {
    if (previous[0] === undefined) delete process.env.GEOAISSR_CONFIG_DIR;
    else process.env.GEOAISSR_CONFIG_DIR = previous[0];
    if (previous[1] === undefined) delete process.env.GEOAISSR_DATA_DIR;
    else process.env.GEOAISSR_DATA_DIR = previous[1];
    rmSync(root, { recursive: true, force: true });
  }
}
export function select(root: string) {
  process.env.GEOAISSR_CONFIG_DIR = join(root, 'config');
  process.env.GEOAISSR_DATA_DIR = join(root, 'data');
  return resolveAppPaths();
}
export async function running<T>(rooms: boolean, run: (srv: RunningGeoServer) => Promise<T>) {
  const srv = await startGeoServer(
    {
      ...parseStartArgs(['--fake', '--no-tunnel', '--no-open', ...(rooms ? ['--rooms'] : [])]),
      port: 0,
    },
    { skipClientBuild: true, installProcessHandlers: false, rehearsal: true },
  );
  try {
    return await run(srv);
  } finally {
    await srv.stop();
  }
}

async function session(origin: string, route: 'login' | 'enroll', body: object) {
  const response = await fetch(`${origin}/api/account/${route}`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ ...body, password: 'fixture-password' }),
  });
  expect(response.status).toBe(200);
  const cookie = response.headers.get('set-cookie')?.split(';')[0];
  if (!cookie) throw new Error('No account session');
  return cookie;
}

export async function claim(origin: string, profile: StoredProfile, login = 'returning') {
  const cookie = await session(origin, 'enroll', {
    code: profile.profileToken,
    diagnosticsAccepted: true,
    login,
  });
  const me = await fetch(`${origin}/api/account/me`, { headers: { cookie } });
  expect(me.status).toBe(200);
  expect(await me.json()).toMatchObject({
    account: { profileId: profile.profileId, nick: profile.nick },
  });
  return cookie;
}

export function login(origin: string, login = 'returning') {
  return session(origin, 'login', { login });
}

export function enrollOwner(origin: string, bootstrap: string) {
  return session(origin, 'enroll', { bootstrap, login: 'owner', diagnosticsAccepted: true });
}

export function roomRequest(
  origin: string,
  cookie: string,
  action: 'create' | 'close' | 'join',
  body: object,
) {
  return fetch(`${origin}/api/rooms/${action}`, {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function createRoom(origin: string, cookie: string, name = 'Returning room') {
  const created = await roomRequest(origin, cookie, 'create', { name });
  expect(created.status).toBe(200);
  const { roomId } = (await created.json()) as { roomId: string };
  return roomId;
}

export async function closeRoom(origin: string, cookie: string, roomId: string) {
  const closed = await roomRequest(origin, cookie, 'close', { roomId });
  expect(closed.status).toBe(200);
}

type Ack = Extract<ServerMessage, { type: 'ack' }>;
type WithoutSeq<T> = T extends { seq: number } ? Omit<T, 'seq'> : never;
type Action = WithoutSeq<ClientMessage>;
type ViewCondition = (view: ClientViewState) => boolean;

/** Sequential requests. Keep the latest state because dispatch can publish it before the ack. */
class RoomClient {
  private seq = 0;
  private latest?: ClientViewState;
  private failure?: Error;
  private pending?: { accept: (msg: ServerMessage) => void; reject: (error: Error) => void };

  constructor(private readonly ws: WebSocket) {
    ws.onmessage = (event) => {
      const msg = JSON.parse(String(event.data)) as ServerMessage;
      if (msg.type === 'state') this.latest = msg.view;
      this.pending?.accept(msg);
    };
    ws.onerror = ws.onclose = () => {
      this.failure = new Error('Room connection failed or closed');
      this.pending?.reject(this.failure);
    };
  }

  get view() {
    if (!this.latest) throw new Error('No room state');
    return this.latest;
  }

  private waitFor<T>(match: (msg: ServerMessage) => T | undefined) {
    if (this.failure) throw this.failure;
    if (this.pending) throw new Error('Concurrent request on test socket');
    return new Promise<T>((resolve, reject) => {
      this.pending = {
        reject,
        accept: (msg) => {
          const result = match(msg);
          if (result === undefined) return;
          this.pending = undefined;
          resolve(result);
        },
      };
    });
  }

  until(condition: ViewCondition) {
    if (this.latest && condition(this.latest)) return Promise.resolve(this.latest);
    return this.waitFor((msg) =>
      msg.type === 'state' && condition(msg.view) ? msg.view : undefined,
    );
  }

  request(action: Action) {
    const seq = ++this.seq;
    const ack = this.waitFor<Ack>((msg) =>
      msg.type === 'ack' && msg.seq === seq ? msg : undefined,
    );
    this.ws.send(JSON.stringify({ ...action, seq }));
    return ack;
  }

  async act(action: Action) {
    const ack = await this.request(action);
    expect(ack.result).toBe('ok');
  }

  disconnect() {
    this.ws.close();
  }
}

export async function connectRoom(origin: string, cookie: string, roomId: string) {
  // The DOM constructor declaration omits Bun's request headers option.
  const Client = WebSocket as typeof WebSocket & {
    new (url: string, options: Bun.WebSocketOptions): WebSocket;
  };
  const ws = new Client(`${origin.replace('http:', 'ws:')}/ws?room=${roomId}`, {
    headers: { origin, cookie },
  });
  const room = new RoomClient(ws);
  await room.until(() => true);
  return room;
}
