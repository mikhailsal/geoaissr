import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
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
function setup(publicOrigin: string | null = null) {
  const dir = mkdtempSync(join(tmpdir(), 'account-api-'));
  dirs.push(dir);
  const accounts = new AccountStore(new ProfileStore(join(dir, 'profiles.json')), 'owner-proof');
  const revoked: string[] = [];
  const hosts: string[] = [];
  const api = createAccountHttp({
    accounts,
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
  return { api, accounts, revoked, hosts, request, dir };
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
  const credentials = { login: 'owner', password, bootstrap: 'owner-proof' };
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
  const res = await proxy.request('enroll', { login: 'owner', password, bootstrap: 'owner-proof' });
  expect(cookieOf(res)).toStartWith('__Host-');
  expect(res.headers.get('set-cookie')).toContain('; Secure');
  expect(res.headers.get('cache-control')).toBe('no-store');
});

test('permissions are read from the current account and revoking hosting notifies rooms', async () => {
  const { request, hosts } = setup();
  const owner = cookieOf(
    await request('enroll', { login: 'owner', password, bootstrap: 'owner-proof' }),
  );
  const invite = await tokenOf(await request('invite', {}, owner));
  const guest = cookieOf(
    await request('enroll', { login: 'guest', password, invite, canHost: true, isOwner: true }),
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
  const owner = cookieOf(await request('enroll', { ...credentials, bootstrap: 'owner-proof' }));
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
    expect(await res.json()).toEqual({ error: 'Неверный логин или пароль.' });
  }
  expect((await request('login', { login: 'another', password })).status).toBe(429);
  expect(calls).toBe(31);
});
