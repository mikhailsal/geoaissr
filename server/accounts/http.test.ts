import { afterEach, expect, test } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProfileStore } from '../storage/profiles.ts';
import { Barrier } from '../storage/barrier.ts';
import { installGuard } from '../storage/write-contract.ts';
import { resolveAppPaths } from '../paths.ts';
import { createAuthRateLimiter } from '../net/rate-limit.ts';
import { AccountStore } from './store.ts';
import { createAccountHttp } from './http.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const local = 'http://localhost:3210';
const password = 'test-password';
function setup(publicOrigin: string | null = null, now = Date.now, existing?: string) {
  const dir = existing ?? mkdtempSync(join(tmpdir(), 'account-api-'));
  if (!existing) dirs.push(dir);
  const file = join(dir, 'account-sessions.json');
  const profiles = new ProfileStore(join(dir, 'profiles.json'));
  const accounts = new AccountStore(profiles, 'owner-proof');
  const revoked: string[] = [];
  const hosts: string[] = [];
  const api = createAccountHttp({
    accounts,
    sessionFile: { file, installationId: 'fixture' },
    now,
    publicOrigin,
    rateLimiter: createAuthRateLimiter('local'),
    onRevoke: (id) => revoked.push(id),
    onHostRevoked: (id) => hosts.push(id),
  });
  async function request(
    route: string,
    body?: Record<string, unknown>,
    cookie = '',
    headers?: Record<string, string>,
  ) {
    const req = new Request(`${local}/api/account/${route}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        origin: publicOrigin ?? local,
        'content-type': 'application/json',
        cookie,
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const res = await api.handle(req, new URL(req.url));
    if (!res) throw new Error('Route did not match');
    return res;
  }
  return { api, accounts, profiles, revoked, hosts, request, dir, file };
}
function cookieOf(res: Response) {
  expect(res.status).toBe(200);
  const cookie = res.headers.get('set-cookie')?.split(';')[0];
  if (!cookie) throw new Error('Missing cookie');
  return cookie;
}
async function tokenOf(res: Response) {
  expect(res.status).toBe(200);
  const data = (await res.json()) as { token: string };
  expect(typeof data.token).toBe('string');
  return data.token;
}

// Value: protects=failed storage writes cannot acknowledge enrollment; fails_when=a rejected profile issues a session or returns a generic input error;
// why_new=ordinary account requests use writable storage; seam=none; no_claim=external adapter availability.
test('a rejected enrollment reports storage failure without issuing a session', async () => {
  const { dir, request } = setup();
  const paths = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: join(dir, 'config'),
    GEOAISSR_DATA_DIR: dir,
  });
  const release = installGuard(paths, {
    barrier: new Barrier(),
    beforeProfile() {},
    beforeEnrollment: () => Promise.resolve(),
    project: () => null,
  });
  const credentials = {
    diagnosticsAccepted: true,
    login: 'owner',
    password,
    bootstrap: 'owner-proof',
  };
  try {
    const res = await request('enroll', credentials);
    expect(res.status).toBe(503);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(await res.json()).toMatchObject({
      code: 'GEO_STORAGE_INCOMPATIBLE',
      blocker: 'write_rejected',
    });
  } finally {
    release();
  }
  expect((await request('enroll', credentials)).status).toBe(200);
});

test('account routes enforce origin, bounded JSON and namespace isolation', async () => {
  const { api, request } = setup();
  const req = new Request(local + '/api/rooms');
  expect(api.handle(req, new URL(req.url))).toBeUndefined();
  expect((await request('me')).status).toBe(401);
  for (const origin of ['', 'null', 'http://localhost:3211', 'https://other.test']) {
    expect((await request('enroll', {}, '', { origin })).status).toBe(403);
  }
  expect(
    api.allowedOrigin(
      new Request('http://example.test', { headers: { origin: 'http://example.test' } }),
    ),
  ).toBe(false);
  expect((await request('login', {}, '', { 'content-type': 'text/plain' })).status).toBe(415);
  expect((await request('login', { login: 'a'.repeat(8192) })).status).toBe(413);
  expect((await request('logout')).status).toBe(405);
  const proxy = setup('https://room.example.test');
  expect((await proxy.request('login', {}, '', { origin: local })).status).toBe(403);
  const res = await proxy.request('enroll', {
    diagnosticsAccepted: true,
    login: 'owner',
    password,
    bootstrap: 'owner-proof',
  });
  expect(cookieOf(res)).toStartWith('__Host-');
  expect(res.headers.get('set-cookie')).toContain('; Secure');
  expect(res.headers.get('cache-control')).toBe('no-store');
});

test('permissions are read from the current account and revoking hosting notifies rooms', async () => {
  const { request, hosts } = setup();
  const owner = cookieOf(
    await request('enroll', {
      diagnosticsAccepted: true,
      login: 'owner',
      password,
      bootstrap: 'owner-proof',
    }),
  );
  const invite = await tokenOf(await request('invite', {}, owner));
  const guest = cookieOf(
    await request('enroll', {
      diagnosticsAccepted: true,
      login: 'guest',
      password,
      invite,
      canHost: true,
      isOwner: true,
    }),
  );
  expect((await request('players', undefined, guest)).status).toBe(403);
  expect((await request('invite', {}, guest)).status).toBe(403);
  const me = (await (await request('me', undefined, guest)).json()) as {
    account: import('./store.ts').Account;
  };
  const profileId = me.account.profileId;
  expect(me.account).toEqual({
    profileId,
    nick: 'guest',
    color: 'p-1',
    login: 'guest',
    isOwner: false,
    canHost: false,
  });
  expect((await request('host', { profileId, canHost: true }, guest)).status).toBe(403);
  expect((await request('host', { profileId, canHost: true }, owner)).status).toBe(200);
  const unused = await tokenOf(await request('invite', {}, guest));
  expect((await request('revoke-invite', { token: unused }, guest)).status).toBe(200);
  expect((await request('players', undefined, owner)).status).toBe(200);
  expect((await request('host', { profileId, canHost: false }, owner)).status).toBe(200);
  expect(hosts).toEqual([profileId]);
  expect((await request('invite', {}, guest)).status).toBe(403);
});

test('logout revokes one session; change and single-use reset revoke every session of that account', async () => {
  const { api, request, revoked } = setup();
  const credentials = { login: 'owner', password };
  const owner = cookieOf(
    await request('enroll', {
      diagnosticsAccepted: true,
      ...credentials,
      bootstrap: 'owner-proof',
    }),
  );
  const second = cookieOf(await request('login', credentials));
  const third = cookieOf(await request('login', credentials));
  const logout = await request('logout', {}, second);
  expect(logout.headers.get('set-cookie')).toContain('Max-Age=0');
  expect((await request('me', undefined, second)).status).toBe(401);
  expect((await request('me', undefined, owner)).status).toBe(200);
  const newPassword = 'changed-password';
  expect((await request('password', { oldPassword: password, newPassword }, owner)).status).toBe(
    200,
  );
  expect((await request('me', undefined, third)).status).toBe(401);
  expect((await request('me', undefined, owner)).status).toBe(401);
  expect((await request('login', credentials)).status).toBe(401);
  const current = cookieOf(await request('login', { login: 'owner', password: newPassword }));
  const identity = api.identify(new Request(local, { headers: { cookie: current } }));
  if (!identity) throw new Error('Missing identity');
  expect(api.valid(identity.sessionId)).toBe(true);
  const token = await tokenOf(
    await request('issue-reset', { profileId: identity.account.profileId }, current),
  );
  expect((await request('reset', { token, password })).status).toBe(200);
  expect(api.valid(identity.sessionId)).toBe(false);
  expect(revoked).toHaveLength(4);
  expect((await request('reset', { token, password })).status).toBe(400);
  expect((await request('login', credentials)).status).toBe(200);
});

test('credential failures are generic, counted and blocked before the store is called again', async () => {
  const { accounts, request } = setup();
  let calls = 0;
  accounts.login = () => {
    calls++;
    return Promise.reject(new Error('private backend detail'));
  };
  for (let i = 0; i < 31; i++) {
    const res = await request('login', { login: 'unregistered', password });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Invalid username or password.' });
  }
  expect((await request('login', { login: 'another', password })).status).toBe(429);
  expect(calls).toBe(31);
});

const ownerLogin = { login: 'owner', password };
const enrollment = { diagnosticsAccepted: true, ...ownerLogin, bootstrap: 'owner-proof' };
const day = 86_400_000;

// Value: protects=rolling server and browser deadlines; fails_when=polling or downtime grants time;
// why_new=real session file across fresh stores; seam=injected clock; no_claim=browser scheduling.
test('only accepted activity extends a session across restart and downtime', async () => {
  let now = 123;
  const start = setup(null, () => now);
  const active = cookieOf(await start.request('enroll', enrollment));
  const idle = cookieOf(await start.request('login', ownerLogin));
  const before = statSync(start.file);
  expect(before.mode & 0o777).toBe(0o600);
  const bytes = readFileSync(start.file, 'utf8');
  for (const cookie of [active, idle])
    expect(bytes).not.toContain(cookie.slice(cookie.indexOf('=') + 1));
  now += 89 * day;
  const poll = await start.request('me', undefined, idle);
  expect(poll.headers.get('set-cookie')).toBeNull();
  expect(statSync(start.file).ino).toBe(before.ino);
  const renewed = await start.request('activity', {}, active);
  expect(cookieOf(renewed)).toBe(active);
  expect(renewed.headers.get('set-cookie')).toContain('Max-Age=7776000');
  expect(await renewed.json()).toEqual({ ok: true });
  start.api.stop();
  now += 2 * day;
  const restarted = setup(null, () => now, start.dir);
  expect((await restarted.request('activity', {}, idle)).status).toBe(401);
  expect((await restarted.request('me', undefined, active)).status).toBe(200);
  now += 88 * day;
  expect((await restarted.request('activity', {}, active)).status).toBe(401);
});

// Value: protects=origin enforcement and account isolation; fails_when=a logout misses a sibling or signs out another account;
// why_new=restarts and origin checks for both new routes; seam=disposable installation; no_claim=live deployment.
test('both logout scopes survive restart; global logout ignores a supplied account ID', async () => {
  const start = setup();
  const owner = cookieOf(await start.request('enroll', enrollment));
  const other = cookieOf(await start.request('login', ownerLogin));
  const invite = await tokenOf(await start.request('invite', {}, owner));
  const credentials = { login: 'guest', password };
  const guest = cookieOf(
    await start.request('enroll', { diagnosticsAccepted: true, ...credentials, invite }),
  );
  const sibling = cookieOf(await start.request('login', credentials));
  for (const route of ['activity', 'logout-all']) {
    expect((await start.request(route, {}, guest, { origin: 'https://other.test' })).status).toBe(
      403,
    );
    expect((await start.request(route, {})).status).toBe(401);
    expect((await start.request(route, undefined, guest)).status).toBe(405);
  }
  const target = start.accounts.list().find((a) => a.login === 'guest');
  if (!target) throw new Error('Missing guest');
  await start.accounts.setHost(start.accounts.list()[0]?.profileId ?? '', target.profileId, true);
  expect((await start.request('logout', {}, other)).status).toBe(200);
  start.api.stop();
  const next = setup(null, Date.now, start.dir);
  expect((await next.request('me', undefined, other)).status).toBe(401);
  expect(await (await next.request('me', undefined, guest)).json()).toMatchObject({
    account: { canHost: true },
  });
  expect((await next.request('me', undefined, sibling)).status).toBe(200);
  const logout = await next.request(
    'logout-all',
    { profileId: start.accounts.list()[0]?.profileId },
    guest,
  );
  expect(logout.status).toBe(200);
  expect(await logout.json()).toEqual({ ok: true });
  expect(logout.headers.get('set-cookie')).toContain('Max-Age=0');
  expect(next.revoked).toHaveLength(2);
  expect((await next.request('activity', {}, sibling)).status).toBe(401);
  next.api.stop();
  const final = setup(null, Date.now, start.dir);
  for (const cookie of [guest, sibling, other])
    expect((await final.request('me', undefined, cookie)).status).toBe(401);
  expect((await final.request('players', undefined, owner)).status).toBe(200);
});

// Value: protects=durability of password revocation through an interrupted cleanup;
// fails_when=a stale session file can authenticate against a newer credential;
// why_new=two storage commits; seam=restore pre-cleanup sidecar; no_claim=power-loss simulation.
for (const route of ['password', 'reset']) {
  test(`${route} invalidates both sessions even if cleanup is lost`, async () => {
    const start = setup();
    const owner = cookieOf(await start.request('enroll', enrollment));
    const other = cookieOf(await start.request('login', ownerLogin));
    const invite = await tokenOf(await start.request('invite', {}, owner));
    const guest = cookieOf(
      await start.request('enroll', {
        diagnosticsAccepted: true,
        login: 'guest',
        password,
        invite,
      }),
    );
    const previous = readFileSync(start.file);
    const newPassword = 'changed-password';
    const body =
      route === 'password'
        ? { oldPassword: password, newPassword }
        : {
            password: newPassword,
            token: await tokenOf(
              await start.request(
                'issue-reset',
                { profileId: start.accounts.list()[0]?.profileId },
                owner,
              ),
            ),
          };
    expect((await start.request(route, body, owner)).status).toBe(200);
    expect(start.revoked).toHaveLength(2);
    start.api.stop();
    writeFileSync(start.file, previous);
    const next = setup(null, Date.now, start.dir);
    for (const cookie of [owner, other])
      expect((await next.request('activity', {}, cookie)).status).toBe(401);
    expect((await next.request('me', undefined, guest)).status).toBe(200);
    expect((await next.request('login', { login: 'owner', password: newPassword })).status).toBe(
      200,
    );
  });
}

function blockSessions(file: string) {
  const saved = `${file}.moved`;
  renameSync(file, saved);
  mkdirSync(file);
  return () => {
    rmdirSync(file);
    renameSync(saved, file);
  };
}

// Exercise the actual cleanup error, not just a stale copy restored after success.
for (const route of ['password', 'reset']) {
  test(`${route} commits and closes live sessions when the session write fails`, async () => {
    const start = setup();
    const owner = cookieOf(await start.request('enroll', enrollment));
    const other = cookieOf(await start.request('login', ownerLogin));
    const cookies = [owner, other];
    const ids = cookies.map((cookie) => cookie.slice(cookie.indexOf('=') + 1));
    const newPassword = 'changed-password';
    const body =
      route === 'password'
        ? { oldPassword: password, newPassword }
        : {
            password: newPassword,
            token: await tokenOf(
              await start.request(
                'issue-reset',
                {
                  profileId: start.accounts.list()[0]?.profileId,
                },
                owner,
              ),
            ),
          };
    const restore = blockSessions(start.file);
    const response = await start.request(route, body, owner);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(start.revoked).toEqual(ids);
    for (const id of ids) expect(start.api.valid(id)).toBe(false);
    for (const cookie of cookies)
      expect((await start.request('me', undefined, cookie)).status).toBe(401);
    start.api.stop();
    restore();
    const next = setup(null, Date.now, start.dir);
    for (const cookie of cookies)
      expect((await next.request('me', undefined, cookie)).status).toBe(401);
    if (route === 'reset') expect((await next.request(route, body)).status).toBe(400);
    expect((await next.request('login', ownerLogin)).status).toBe(401);
    expect((await next.request('login', { login: 'owner', password: newPassword })).status).toBe(
      200,
    );
    next.api.stop();
  });
}

test('committed enrollment reports sign-in recovery and a failed switch keeps the old session', async () => {
  const start = setup();
  const owner = cookieOf(await start.request('enroll', enrollment));
  const invite = await tokenOf(await start.request('invite', {}, owner));
  const guest = { login: 'guest', password };
  const restore = blockSessions(start.file);
  const response = await start.request(
    'enroll',
    { ...guest, invite, diagnosticsAccepted: true },
    owner,
  );
  expect(response.status).toBe(503);
  expect(response.headers.get('set-cookie')).toBeNull();
  expect(await response.json()).toMatchObject({
    accountCreated: true,
    error:
      'Your account was created, but sign-in failed. Go to the sign-in page and enter the username and password you chose.',
    code: 'GEO_STORAGE_INCOMPATIBLE',
    blocker: 'write_rejected',
  });
  const failedSwitch = await start.request('login', guest, owner);
  expect(failedSwitch.status).toBe(503);
  expect(failedSwitch.headers.get('set-cookie')).toBeNull();
  expect(start.revoked).toEqual([]);
  expect((await start.request('players', undefined, owner)).status).toBe(200);
  start.api.stop();
  restore();
  const next = setup(null, Date.now, start.dir);
  expect((await next.request('players', undefined, owner)).status).toBe(200);
  const reuse = await next.request('enroll', {
    login: 'another',
    password,
    invite,
    diagnosticsAccepted: true,
  });
  expect(reuse.status).toBe(400);
  const switched = cookieOf(await next.request('login', guest, owner));
  expect(next.revoked).toEqual([owner.slice(owner.indexOf('=') + 1)]);
  expect((await next.request('me', undefined, owner)).status).toBe(401);
  next.api.stop();
  const final = setup(null, Date.now, start.dir);
  expect((await final.request('me', undefined, owner)).status).toBe(401);
  const current = await final.request('me', undefined, switched);
  expect(current.status).toBe(200);
  expect(await current.json()).toMatchObject({ account: { login: guest.login } });
  final.api.stop();
});

// Value: protects=no false success on persistence errors; fails_when=a failed write renews or clears a cookie;
// why_new=session writes have independent failure modes; seam=blocked destination; no_claim=external adapter availability.
test('failed session writes never publish a new cookie or successful logout', async () => {
  const start = setup();
  const owner = cookieOf(await start.request('enroll', enrollment));
  const second = cookieOf(await start.request('login', ownerLogin));
  const restore = blockSessions(start.file);
  for (const route of ['login', 'activity', 'logout-all']) {
    const response = await start.request(
      route,
      route === 'login' ? ownerLogin : {},
      route === 'login' ? '' : owner,
    );
    expect(response.status).toBe(503);
    expect(response.headers.get('set-cookie')).toBeNull();
  }
  expect((await start.request('activity', {}, second)).status).toBe(401);
  for (const cookie of [owner, second]) {
    const unavailable = await start.request('me', undefined, cookie);
    expect(unavailable.status).toBe(503);
    expect(unavailable.headers.get('set-cookie')).toBeNull();
    expect(await unavailable.json()).toMatchObject({ blocker: 'write_rejected' });
  }
  expect((await start.request('me')).status).toBe(401);
  restore();
  const retry = await start.request('logout-all', {}, owner);
  expect(retry.status).toBe(200);
  expect(retry.headers.get('set-cookie')).toContain('Max-Age=0');
  expect(start.revoked).toHaveLength(2);
  start.api.stop();
  const next = setup(null, Date.now, start.dir);
  for (const cookie of [owner, second])
    expect((await next.request('me', undefined, cookie)).status).toBe(401);
  next.api.stop();
});

// Value: protects=integrity and non-replayability of stored digests; fails_when=changing a deadline extends access;
// why_new=restored storage is an auth boundary; seam=modified session records; no_claim=full filesystem compromise.
test('neither a digest in a cookie nor a modified session record authenticates', async () => {
  const start = setup();
  const cookie = cookieOf(await start.request('enroll', enrollment));
  const data = JSON.parse(readFileSync(start.file, 'utf8')) as {
    sessions: [{ digest: string; expires: number }];
  };
  const entry = data.sessions[0];
  const forged = `geoaissr_account=${entry.digest}`;
  expect((await start.request('me', undefined, forged)).status).toBe(401);
  start.api.stop();
  entry.expires++;
  writeFileSync(start.file, JSON.stringify(data));
  const next = setup(null, Date.now, start.dir);
  expect((await next.request('activity', {}, cookie)).status).toBe(401);
});

// Value: protects=eviction order after a restart; fails_when=an old renewal displaces a newer login;
// why_new=the file must preserve issue order, not sort by deadline; seam=real cap; no_claim=global stress.
test('thirteenth login evicts the oldest issued session across restarts', async () => {
  const start = setup();
  const oldest = cookieOf(await start.request('enroll', enrollment));
  const second = cookieOf(await start.request('login', ownerLogin));
  for (let i = 2; i < 12; i++) cookieOf(await start.request('login', ownerLogin));
  expect((await start.request('activity', {}, oldest)).status).toBe(200);
  start.api.stop();
  const next = setup(null, Date.now, start.dir);
  cookieOf(await next.request('login', ownerLogin));
  next.api.stop();
  const last = setup(null, Date.now, start.dir);
  expect((await last.request('activity', {}, oldest)).status).toBe(401);
  expect((await last.request('me', undefined, second)).status).toBe(200);
});

// Value: protects=logout beats an in-flight renewal; fails_when=identity is trusted before the request body arrives;
// why_new=exercise dispatch ordering; seam=held-open JSON stream; no_claim=network timing.
test('a delayed activity request cannot recreate a logged-out session', async () => {
  const start = setup();
  const cookie = cookieOf(await start.request('enroll', enrollment));
  let complete: () => void = () => {
    throw new Error('Missing body controller');
  };
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      complete = () => {
        controller.enqueue(new TextEncoder().encode('{}'));
        controller.close();
      };
    },
  });
  const url = new URL('/api/account/activity', local);
  const req = new Request(url, {
    method: 'POST',
    headers: { origin: local, cookie, 'content-type': 'application/json' },
    body,
  });
  const pending = start.api.handle(req, url);
  expect((await start.request('logout-all', {}, cookie)).status).toBe(200);
  complete();
  const res = await pending;
  expect(res?.status).toBe(401);
  expect(res?.headers.get('set-cookie')).toBeNull();
  start.api.stop();
  const next = setup(null, Date.now, start.dir);
  expect((await next.request('me', undefined, cookie)).status).toBe(401);
});

// Simulate an upgrade: old accounts and durable sessions, no acknowledgement on disk.
async function legacySessions() {
  const app = setup();
  const owner = cookieOf(await app.request('enroll', enrollment));
  const invite = await tokenOf(await app.request('invite', {}, owner));
  const guestLogin = { login: 'guest', password };
  const guest = cookieOf(
    await app.request('enroll', { ...guestLogin, invite, diagnosticsAccepted: true }),
  );
  await app.profiles.mutateRegistry((_, profiles) => {
    for (const [index, profile] of profiles.entries())
      profiles[index] = { ...profile, diagnosticsAccepted: undefined };
  });
  app.api.stop();
  return { ...setup(null, Date.now, app.dir), owner, guest, guestLogin };
}

async function pendingAction(response: Response) {
  expect(response.status).toBe(200);
  const { diagnosticsChallenge: challenge } = (await response.json()) as {
    diagnosticsChallenge: string;
  };
  expect(typeof challenge).toBe('string');
  return { challenge, diagnosticsAccepted: true };
}

test('missing acknowledgement never consumes bootstrap, invites or verified profile codes', async () => {
  const { api, accounts, profiles, request } = setup();
  const owner = { ...ownerLogin, bootstrap: 'owner-proof' };
  expect((await request('enroll', owner)).status).toBe(428);
  expect(accounts.list()).toEqual([]);
  const cookie = cookieOf(await request('enroll', enrollment));
  const invite = await tokenOf(await request('invite', {}, cookie));
  const guest = { login: 'guest', password, invite };
  for (const diagnosticsAccepted of [undefined, false, 'true', 1]) {
    const rejected = await request('enroll', { ...guest, diagnosticsAccepted });
    expect(rejected.status).toBe(428);
    expect(rejected.headers.get('set-cookie')).toBeNull();
    expect(accounts.list()).toHaveLength(1);
  }
  expect((await request('enroll', { ...guest, diagnosticsAccepted: true })).status).toBe(200);
  const old = await profiles.create({ nick: 'Original', role: 'guest', color: 'p-3' });
  const claim = { login: 'returning', password, code: old.profileToken };
  const invalid = await request('enroll', { ...claim, code: 'invalid' });
  expect(invalid.status).toBe(400);
  expect(await invalid.text()).not.toContain('diagnostics');
  const verified = await request('enroll', claim);
  expect(verified.status).toBe(428);
  const pending = (await verified.json()) as { code: string; claimChallenge: string };
  expect(pending).toMatchObject({ code: 'diagnostics_required' });
  expect(pending.claimChallenge).toMatch(/^[a-f0-9]{64}$/);
  const attempt = verified.headers.get('set-cookie')?.split(';')[0];
  if (!attempt) throw new Error('Missing pending claim cookie');
  expect(profiles.getByToken(old.profileToken)).toEqual(old);
  expect(accounts.get(old.profileId)).toBeUndefined();
  const confirmation = {
    ...claim,
    diagnosticsAccepted: true,
    claimChallenge: pending.claimChallenge,
  };
  expect((await request('enroll', confirmation, attempt)).status).toBe(200);
  expect(accounts.hasAccepted(old.profileId)).toBe(true);
  expect(profiles.getByToken(old.profileToken)).toBeUndefined();
  const accepted = await profiles.create({
    nick: 'Accepted',
    role: 'guest',
    color: 'p-2',
    diagnosticsAccepted: true,
  });
  const reused = await request('enroll', { login: 'known', password, code: accepted.profileToken });
  expect(reused.status).toBe(200);
  expect(await reused.json()).toEqual({ account: accounts.get(accepted.profileId) });
  const sessionId = cookieOf(reused).split('=')[1] ?? '';
  expect(api.valid(sessionId, accepted.profileId)).toBe(true);
  expect(api.valid(sessionId, old.profileId)).toBe(false);
  api.stop();
});

test('pending sessions cannot administer or renew; failed persistence retries without another login', async () => {
  const { api, owner, guest, request, dir } = await legacySessions();
  const wrong = await request('login', { ...ownerLogin, password: 'wrong-password' });
  expect(wrong.status).toBe(401);
  expect(await wrong.text()).not.toContain('diagnostics');
  const action = await pendingAction(await request('me', undefined, owner));
  expect(owner).not.toContain(action.challenge);
  expect(api.valid(owner.split('=')[1] ?? '')).toBe(false);
  expect((await request('players', undefined, owner)).status).toBe(401);
  for (const route of ['invite', 'activity', 'password', 'logout-all', 'host', 'issue-reset'])
    expect((await request(route, {}, owner)).status).toBe(401);
  const submit = () => request('diagnostics', action, owner);
  expect((await request('diagnostics', { challenge: action.challenge }, owner)).status).toBe(428);
  expect((await request('diagnostics', action, owner, { origin: 'null' })).status).toBe(403);
  const paths = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: join(dir, 'config'),
    GEOAISSR_DATA_DIR: dir,
  });
  const release = installGuard(paths, {
    barrier: new Barrier(),
    beforeProfile() {},
    beforeEnrollment: () => Promise.resolve(),
    project: () => null,
  });
  try {
    expect((await submit()).status).toBe(503);
    expect((await request('players', undefined, owner)).status).toBe(401);
    expect(await pendingAction(await request('me', undefined, owner))).toEqual(action);
  } finally {
    release();
  }
  expect((await submit()).status).toBe(200);
  expect((await submit()).status).toBe(200);
  expect((await request('players', undefined, owner)).status).toBe(200);
  api.stop();
  const next = setup(null, Date.now, dir);
  for (const response of [
    await next.request('me', undefined, owner),
    await next.request('login', ownerLogin),
  ]) {
    expect(response.status).toBe(200);
    expect(await response.json()).not.toHaveProperty('diagnosticsChallenge');
  }
  await pendingAction(await next.request('me', undefined, guest));
  next.api.stop();
});

test('a stale tab cannot submit for the replacement account, another session or the old cookie', async () => {
  const { api, request, owner, guest, guestLogin, accounts } = await legacySessions();
  const first = await pendingAction(await request('me', undefined, owner));
  const second = await request('login', { ...guestLogin, diagnosticsAccepted: true }, owner);
  const active = cookieOf(second);
  const current = await pendingAction(second);
  expect(current).not.toEqual(first);
  for (const cookie of [active, guest, owner, ''])
    expect((await request('diagnostics', first, cookie)).status).toBe(409);
  expect((await request('diagnostics', current, guest)).status).toBe(409);
  expect(await pendingAction(await request('me', undefined, active))).toEqual(current);
  expect((await request('logout', {}, active)).status).toBe(200);
  expect((await request('diagnostics', current, active)).status).toBe(409);
  for (const { profileId } of accounts.list()) expect(accounts.hasAccepted(profileId)).toBe(false);
  api.stop();
});

test('pending logout targets only the original session even after acceptance elsewhere', async () => {
  const { api, request, owner, guest } = await legacySessions();
  const { challenge } = await pendingAction(await request('me', undefined, owner));
  const other = await request('login', ownerLogin);
  const sibling = cookieOf(other);
  const action = await pendingAction(other);
  expect((await request('diagnostics', action, sibling)).status).toBe(200);
  for (const cookie of [sibling, guest, '']) {
    const stale = await request('logout', { challenge }, cookie);
    expect(stale.status).toBe(409);
    expect(stale.headers.get('set-cookie')).toBeNull();
  }
  expect((await request('logout', { challenge }, owner)).status).toBe(200);
  expect((await request('me', undefined, owner)).status).toBe(401);
  expect((await request('me', undefined, sibling)).status).toBe(200);
  await pendingAction(await request('me', undefined, guest));
  api.stop();
});

test('logout invalidates an acknowledgement already queued behind another profile write', async () => {
  const { api, dir, request, owner, accounts } = await legacySessions();
  const action = await pendingAction(await request('me', undefined, owner));
  const waiting = Promise.withResolvers<undefined>();
  const allow = Promise.withResolvers<undefined>();
  class PausedWrites extends Barrier {
    override async withWrite<T>(fn: () => Promise<T> | T) {
      waiting.resolve(undefined);
      await allow.promise;
      return super.withWrite(fn);
    }
  }
  const paths = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: join(dir, 'config'),
    GEOAISSR_DATA_DIR: dir,
  });
  const release = installGuard(paths, {
    barrier: new PausedWrites(),
    beforeProfile() {},
    beforeEnrollment: () => Promise.resolve(),
  });
  try {
    const pending = request('diagnostics', action, owner);
    await waiting.promise;
    expect((await request('logout', {}, owner)).status).toBe(200);
    allow.resolve(undefined);
    expect((await pending).status).toBe(409);
    for (const { profileId } of accounts.list())
      expect(accounts.hasAccepted(profileId)).toBe(false);
  } finally {
    allow.resolve(undefined);
    release();
    api.stop();
  }
});

test('password reset invalidates the pending session without acknowledging diagnostics', async () => {
  const { api, accounts, request, guest, guestLogin } = await legacySessions();
  const action = await pendingAction(await request('me', undefined, guest));
  const owner = accounts.list().find((a) => a.isOwner);
  const player = accounts.list().find((a) => a.login === guestLogin.login);
  if (!owner || !player) throw new Error('Missing legacy identities');
  const token = await accounts.issueReset(owner.profileId, player.profileId);
  const password = 'updated-password';
  const reset = await request('reset', { token, password, diagnosticsAccepted: true }, guest);
  expect(reset.status).toBe(200);
  expect(await reset.json()).toEqual({ ok: true });
  expect((await request('diagnostics', action, guest)).status).toBe(409);
  const login = await request('login', { ...guestLogin, password });
  expect(await pendingAction(login)).not.toEqual(action);
  expect(accounts.hasAccepted(player.profileId)).toBe(false);
  api.stop();
});
