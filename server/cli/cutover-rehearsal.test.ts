import { expect, test } from 'bun:test';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { historicalWin } from '../../test/fixtures/returning-profile.ts';
import type { ClientViewState, ServerMessage } from '../../shared/protocol.ts';
import { createDefaultSettings, type StoredProfile } from '../../shared/storage-schemas.ts';
import { acceptedJoin, entry, invitation } from '../net/ws-test-entry.ts';
import { resolveAppPaths } from '../paths.ts';
import { appendMatchRecord } from '../storage/matches.ts';
import { initInstallation } from '../storage/installation.ts';
import { ProfileStore } from '../storage/profiles.ts';
import { saveSettings, loadSettings } from '../storage/settings.ts';
import { parseStartArgs } from './preflight.ts';
import { startGeoServer, type RunningGeoServer } from './start.ts';

async function disposable(run: (root: string) => Promise<void>) {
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
function select(root: string) {
  process.env.GEOAISSR_CONFIG_DIR = join(root, 'config');
  process.env.GEOAISSR_DATA_DIR = join(root, 'data');
  return resolveAppPaths();
}
async function running<T>(rooms: boolean, run: (srv: RunningGeoServer) => Promise<T>) {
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
async function claim(origin: string, profile: StoredProfile) {
  const enrolled = await fetch(`${origin}/api/account/enroll`, {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({
      code: profile.profileToken,
      diagnosticsAccepted: true,
      login: 'returning',
      password: 'fixture-password',
    }),
  });
  expect(enrolled.status).toBe(200);
  const cookie = enrolled.headers.get('set-cookie')?.split(';')[0];
  if (!cookie) throw new Error('Claim did not issue a session');
  const me = await fetch(`${origin}/api/account/me`, { headers: { cookie } });
  expect(me.status).toBe(200);
  expect(await me.json()).toMatchObject({
    account: { profileId: profile.profileId, nick: profile.nick },
  });
  return cookie;
}
async function migratedLobby(origin: string, cookie: string) {
  const created = await fetch(`${origin}/api/rooms/create`, {
    method: 'POST',
    headers: { origin, cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Returning room' }),
  });
  expect(created.status).toBe(200);
  const { roomId } = (await created.json()) as { roomId: string };
  // The DOM constructor declaration omits Bun's request headers option.
  const Client = WebSocket as typeof WebSocket & {
    new (url: string, options: Bun.WebSocketOptions): WebSocket;
  };
  return new Promise<ClientViewState>((resolve, reject) => {
    const ws = new Client(`${origin.replace('http:', 'ws:')}/ws?room=${roomId}`, {
      headers: { origin, cookie },
    });
    ws.onmessage = (event) => {
      const msg = JSON.parse(String(event.data)) as ServerMessage;
      if (msg.type !== 'state') return;
      resolve(msg.view);
      ws.close();
    };
    ws.onerror = () => {
      reject(new Error('Room connection failed'));
    };
    ws.onclose = () => {
      reject(new Error('Room closed before lobby state'));
    };
  });
}
function oldClient(origin: string, token: string, returning: boolean) {
  return new Promise<StoredProfile | 'upgrade denied'>((resolve, reject) => {
    const ws = new WebSocket(`${origin.replace('http:', 'ws:')}/ws`);
    let opened = false;
    ws.onopen = () => {
      opened = true;
      ws.send(
        JSON.stringify(
          returning
            ? { type: 'profile_login', ...entry(), profileToken: token }
            : invitation(token),
        ),
      );
    };
    ws.onmessage = (event) => {
      const msg = JSON.parse(String(event.data)) as ServerMessage;
      if (msg.type === 'hello_ok')
        ws.send(JSON.stringify(acceptedJoin(1, 'Returning host', 'p-2')));
      if (msg.type === 'join_ok' || msg.type === 'profile_login_ok') {
        resolve(msg.profile);
        ws.close();
      }
    };
    ws.onerror = () => {
      if (returning && !opened) resolve('upgrade denied');
      else reject(new Error('Legacy connection failed'));
    };
    ws.onclose = () => {
      reject(new Error('Legacy connection closed'));
    };
  });
}
// Value: protects=retirement of the previously issued client code; fails_when=the old client reconnects or takes a seat;
// why_new=store-only tests omit the socket front door; seam=fake local server; no_claim=public transport.
test('claimed host retains account access but the legacy client cannot reconnect', async () => {
  await disposable(async (root) => {
    select(root);
    const profile = await running(false, async (srv) => {
      const issued = await oldClient(srv.baseUrl, srv.hostToken, false);
      if (issued === 'upgrade denied') throw new Error('Legacy registration failed');
      const resumed = await oldClient(srv.baseUrl, issued.profileToken, true);
      if (resumed === 'upgrade denied') throw new Error('Legacy control could not reconnect');
      expect(resumed.profileId).toBe(issued.profileId);
      return issued;
    });
    await running(true, async (srv) => {
      const origin = srv.baseUrl,
        cookie = await claim(origin, profile);
      expect(await oldClient(origin, profile.profileToken, true)).toBe('upgrade denied');
      const denied = await fetch(`${origin}/ws`);
      expect(denied.status).toBe(403);
      expect(denied.headers.get('set-cookie')).toBeNull();
      expect((await fetch(`${origin}/api/account/me`)).status).toBe(401);
      const rooms = await fetch(`${origin}/api/rooms`, { headers: { cookie } });
      expect(await rooms.json()).toEqual({ rooms: [], activeRoomId: null });
      expect(srv.shell.getState().playerOrder).toEqual([]);
    });
  });
});
// Value: protects=manual rollback and repeatable migration with historical associations intact;
// fails_when=a restored profile cannot claim its win, results or saved config; why_new=reopening migrated files skips restore;
// seam=disposable copies and fake startup; no_claim=operator backup tooling or live data.
test('a pre-cutover snapshot migrates again from a different config and data path', async () => {
  await disposable(async (root) => {
    const original = join(root, 'original'),
      snapshot = join(root, 'snapshot'),
      restored = join(root, 'restored');
    const paths = select(original);
    const settings = { ...createDefaultSettings(), rounds: 3 };
    saveSettings(paths.settingsFile, settings);
    const profile = await new ProfileStore(paths.profilesFile).create({
      nick: 'Returning host',
      diagnosticsAccepted: true,
      color: 'p-2',
      role: 'host',
    });
    const record = historicalWin(profile);
    await appendMatchRecord(paths.matchesFile, record);
    cpSync(original, snapshot, { recursive: true });
    initInstallation(paths, 'rehearsal');
    const migrate = () =>
      running(true, async (srv) => {
        const cookie = await claim(srv.baseUrl, profile);
        const lobby = await migratedLobby(srv.baseUrl, cookie);
        expect(lobby.viewerIsHost).toBe(true);
        expect(lobby.totalRounds).toBe(settings.rounds);
        expect(lobby.players.find((p) => p.id === lobby.viewerId)?.wins6h).toBe(1);
        expect(srv.shell.getMatchRecords()).toEqual([record]);
        expect(srv.shell.getState().wins6h.byProfileId[profile.profileId]).toBe(1);
        expect(srv.shell.getState().settings.rounds).toBe(settings.rounds);
        expect(loadSettings(resolveAppPaths().settingsFile).value).toEqual(settings);
      });
    await migrate();
    cpSync(snapshot, restored, { recursive: true });
    initInstallation(select(restored), 'rehearsal');
    await migrate();
  });
});
