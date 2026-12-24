import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAuthRateLimiter } from '../net/rate-limit.ts';
import { ProfileStore } from '../storage/profiles.ts';
import { createAccountHttp } from './http.ts';
import { AccountStore } from './store.ts';

const origin = 'http://localhost';
const password = 'claim-only-password';
const owner = { login: 'owner', password, bootstrap: 'bootstrap', diagnosticsAccepted: true };

function cookie(res: Response) {
  const value = res.headers.get('set-cookie')?.split(';')[0];
  if (!value) throw new Error('Missing cookie');
  return value;
}

async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'account-claim-'));
  const profiles = new ProfileStore(join(dir, 'profiles.json'));
  const accounts = new AccountStore(profiles, 'bootstrap');
  const legacy = await profiles.create({ nick: 'Алиса', color: 'p-1', role: 'guest' });
  const input = { login: 'alice', password, code: legacy.profileToken };
  const api = createAccountHttp({
    accounts,
    publicOrigin: null,
    rateLimiter: createAuthRateLimiter('local'),
    onRevoke: () => undefined,
    onHostRevoked: () => undefined,
  });
  async function post(body: Record<string, unknown>, jar = '', route = 'enroll') {
    const url = new URL(`/api/account/${route}`, origin);
    const request = new Request(url, {
      method: 'POST',
      headers: { origin, cookie: jar, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const response = await api.handle(request, url);
    if (!response) throw new Error('Missing response');
    return response;
  }
  async function verify(jar = '') {
    const res = await post(input, jar);
    expect(res.status).toBe(428);
    expect(res.headers.get('set-cookie')).toContain('HttpOnly');
    const { claimChallenge } = (await res.json()) as { claimChallenge: string };
    expect(claimChallenge).toMatch(/^[a-f0-9]{64}$/);
    const body = { ...input, claimChallenge, diagnosticsAccepted: true };
    return { body, attempt: cookie(res) };
  }
  function unchanged() {
    expect(accounts.get(legacy.profileId)).toBeUndefined();
    expect(profiles.getByToken(legacy.profileToken)).toEqual(legacy);
  }
  function close() {
    api.stop();
    rmSync(dir, { recursive: true, force: true });
  }
  return { input, profiles, post, verify, unchanged, close };
}

// The form proof and the cookie must agree even with no prior account cookie.
test('a claim is bound to one verified code, credentials and browser attempt', async () => {
  const f = await fixture();
  try {
    const other = await f.profiles.create({
      nick: 'Борис',
      color: 'p-2',
      role: 'guest',
      diagnosticsAccepted: true,
    });
    const first = await f.verify();
    const { body, attempt } = await f.verify(first.attempt);
    for (const [data, jar] of [
      [first.body, first.attempt],
      [first.body, attempt],
      [body, ''],
      [{ ...body, code: other.profileToken }, attempt],
      [{ ...body, login: 'bob' }, attempt],
      [{ ...body, password: 'changed-password' }, attempt],
      [{ ...body, bootstrap: 'bootstrap' }, attempt],
    ] as const) {
      expect((await f.post(data, jar)).status).toBe(409);
      f.unchanged();
      expect(f.profiles.getByToken(other.profileToken)).toEqual(other);
    }
    expect((await f.post({ ...body, diagnosticsAccepted: false }, attempt)).status).toBe(428);
    f.unchanged();
    expect((await f.post(body, attempt)).status).toBe(200);
    expect(f.profiles.getByToken(f.input.code)).toBeUndefined();
    expect((await f.post(body, attempt)).status).toBe(409);
  } finally {
    f.close();
  }
});

test('a stale pending logout cannot invalidate a newer anonymous claim', async () => {
  const f = await fixture();
  try {
    const { body, attempt } = await f.verify();
    expect((await f.post({ challenge: 'stale' }, attempt, 'logout')).status).toBe(409);
    expect((await f.post(body, attempt)).status).toBe(200);
  } finally {
    f.close();
  }
});

// Clearing or restoring the account cookie must not revive a logged-out attempt.
test('logout and account replacement invalidate pending code claims', async () => {
  const f = await fixture();
  try {
    const anonymous = await f.verify();
    const enrolled = await f.post(owner, anonymous.attempt);
    expect(enrolled.status).toBe(200);
    const session = cookie(enrolled);
    expect((await f.post(anonymous.body, `${session}; ${anonymous.attempt}`)).status).toBe(409);
    expect((await f.post({ ...f.input, diagnosticsAccepted: true }, session)).status).toBe(409);
    const signedIn = await f.verify(session);
    expect((await f.post(signedIn.body, signedIn.attempt)).status).toBe(409);
    const jar = `${session}; ${signedIn.attempt}`;
    expect((await f.post({}, jar, 'logout')).status).toBe(200);
    expect((await f.post(signedIn.body, jar)).status).toBe(409);
    expect((await f.post(anonymous.body, anonymous.attempt)).status).toBe(409);
    const pending = await f.verify();
    expect((await f.post({}, pending.attempt, 'logout')).status).toBe(401);
    expect((await f.post(pending.body, pending.attempt)).status).toBe(409);
    f.unchanged();
  } finally {
    f.close();
  }
});
