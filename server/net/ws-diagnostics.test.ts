import { expect, spyOn, test } from 'bun:test';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { UNAUTH_TIMEOUT_MS } from '../../shared/protocol.ts';
import { ProfileStore } from '../storage/profiles.ts';
import { scheduleUnauthClose } from './ws-actions.ts';
import { fixture, connect, login, temporary } from './profile-login-fixtures.ts';
import { entry, invitation, acceptedJoin } from './ws-test-entry.ts';

// I8 protects: unauthenticated sockets time out before either authentication path;
// fails_when: the new path leaves idle sockets alive past the shared timeout, or the default wiring stops using the shared timeout;
// no_claim: local server/WS and isolated files with fake dependencies; not a public tunnel or paid model.
// why_new=Permanent profile credentials add an authority and persistence contract absent from earlier coverage; seam=unauthTimeoutMs on the coordinator (200 ms here); the default is asserted separately.
test('idle sockets retain the shared unauthenticated timeout', async () => {
  const delays: unknown[] = [];
  const spy = spyOn(globalThis, 'setTimeout').mockImplementation(((
    _handler: unknown,
    ms: unknown,
  ) => delays.push(ms)) as unknown as typeof setTimeout);
  try {
    scheduleUnauthClose({ data: { authenticated: true } } as never, {} as never);
  } finally {
    spy.mockRestore();
  }
  expect(delays).toEqual([UNAUTH_TIMEOUT_MS]);
  const timeoutMs = 200;
  const dir = temporary();
  const f = fixture(dir, '', timeoutMs);
  try {
    const startedAt = Date.now();
    expect(await (await connect(f.url)).closeCode()).toBe(4001);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(timeoutMs - 20);
  } finally {
    f.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}, 8000);

function confirm(challenge: string) {
  return { type: 'accept_diagnostics', challenge, diagnosticsAccepted: true };
}

const guest = { role: 'guest', nick: 'Guest', color: 'p-1' } as const;

test('old clients cannot use an invitation or an accepted profile without the updated prompt protocol', async () => {
  const dir = temporary();
  const f = fixture(dir);
  try {
    const saved = await f.profiles.create({ ...guest, diagnosticsAccepted: true });
    for (const request of [
      { type: 'hello', token: 'guest' },
      { type: 'profile_login', profileToken: saved.profileToken },
    ]) {
      const client = await connect(f.url);
      client.send(request);
      expect((await client.next('hello_error', 'state')).code).toBe('update_required');
      expect(await client.closeCode()).toBe(4003);
    }
    expect(f.shell.getState().playerOrder).toEqual([]);
  } finally {
    f.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an invitation alone reveals no lobby, enrolls no profile and cannot act or receive broadcasts', async () => {
  const dir = temporary();
  const f = fixture(dir);
  try {
    const c = await connect(f.url);
    c.send(invitation('guest'));
    expect((await c.next('hello_ok', 'state')).lobbySummary).toBeNull();
    const profileId = crypto.randomUUID();
    for (const diagnosticsAccepted of [undefined, false]) {
      c.send({ ...acceptedJoin(1, 'New', 'p-2', profileId), diagnosticsAccepted });
      expect(await c.next('join_error', 'state')).toMatchObject({
        code: 'diagnostics_required',
        lobbySummary: null,
      });
      expect(f.profiles.getById(profileId)).toBeUndefined();
    }
    const existing = await f.profiles.create({ ...guest, diagnosticsAccepted: true });
    await login(f, existing);
    c.send({ type: 'start_match', seq: 2 });
    c.send({ type: 'ping', clientNow: 1 });
    await c.next('pong', 'state');
    expect(f.shell.getState().playerOrder).toHaveLength(1);
    c.send(acceptedJoin(3, 'New', 'p-2', profileId));
    expect((await c.next('join_ok', 'state')).profile).not.toHaveProperty('diagnosticsAccepted');
    expect(
      new ProfileStore(path.join(dir, 'profiles.json')).getById(profileId)?.diagnosticsAccepted,
    ).toBe(true);
  } finally {
    f.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a code challenge stays outside the room on failed save, retries once and survives restart', async () => {
  const dir = temporary();
  let f = fixture(dir);
  try {
    const profile = await f.profiles.create(guest);
    const c = await connect(f.url);
    c.send({ type: 'profile_login', ...entry(), profileToken: profile.profileToken });
    const prompt = await c.next('diagnostics_required', 'state');
    expect(prompt.nick).toBe(guest.nick);
    expect(prompt).not.toHaveProperty('profileToken');
    c.send(acceptedJoin(1, 'Other', 'p-2'));
    c.send(confirm(crypto.randomUUID()));
    c.send({ type: 'ping', clientNow: 1 });
    await c.next('pong', 'state');
    const failure = spyOn(f.profiles, 'acceptDiagnostics').mockImplementation(() =>
      Promise.reject(new Error('disk')),
    );
    c.send(confirm(prompt.challenge));
    await c.next('diagnostics_error', 'state');
    failure.mockRestore();
    expect(f.profiles.getById(profile.profileId)).toEqual(profile);
    expect(f.shell.getState().playerOrder).toHaveLength(0);
    c.send(confirm(prompt.challenge));
    c.send(confirm(prompt.challenge));
    expect((await c.next('profile_login_ok', 'state')).profile).toEqual(profile);
    await c.next('state');
    expect(f.shell.getState().playerOrder).toHaveLength(1);
    f.stop();
    f = fixture(dir);
    const returned = await login(f, profile);
    expect(returned.ok.profile).toEqual(profile);
    expect(f.profiles.getById(profile.profileId)?.diagnosticsAccepted).toBe(true);
  } finally {
    f.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('replacing a verified attempt in another tab invalidates its challenge even while queued', async () => {
  const dir = temporary();
  const f = fixture(dir);
  const gate = Promise.withResolvers<undefined>();
  try {
    const first = await f.profiles.create(guest);
    const next = await f.profiles.create({ ...guest, nick: 'Other' });
    const browser = entry();
    const a = await connect(f.url);
    a.send({ type: 'profile_login', ...browser, profileToken: first.profileToken });
    const { challenge } = await a.next('diagnostics_required', 'state');
    const started = Promise.withResolvers<undefined>();
    const finished = Promise.withResolvers<undefined>();
    const save = f.profiles.acceptDiagnostics.bind(f.profiles);
    f.profiles.acceptDiagnostics = async (...args) => {
      started.resolve(undefined);
      await gate.promise;
      return save(...args).finally(() => {
        finished.resolve(undefined);
      });
    };
    a.send(confirm(challenge));
    await started.promise;
    const b = await connect(f.url);
    b.send({ type: 'profile_login', ...browser, profileToken: next.profileToken });
    const pending = await b.next('diagnostics_required', 'state');
    expect(pending.challenge).not.toBe(challenge);
    expect(await a.closeCode()).toBe(4002);
    gate.resolve(undefined);
    await finished.promise;
    b.send(confirm(challenge));
    b.send({ type: 'ping', clientNow: 1 });
    await b.next('pong', 'state');
    expect(f.profiles.getById(first.profileId)).toEqual(first);
    expect(f.profiles.getById(next.profileId)).toEqual(next);
    expect(f.shell.getState().playerOrder).toEqual([]);
  } finally {
    gate.resolve(undefined);
    f.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a restored seat stays disconnected until its own acknowledgement is durable', async () => {
  const dir = temporary();
  const f = fixture(dir);
  try {
    const profile = await f.profiles.create(guest);
    f.shell.dispatch({
      type: 'player_join',
      playerId: 'seat',
      secret: 'test-secret',
      name: guest.nick,
      color: guest.color,
      isHost: false,
      profileId: profile.profileId,
    });
    f.shell.dispatch({ type: 'player_disconnect', playerId: 'seat' });
    const c = await connect(f.url);
    c.send({ ...invitation('guest'), playerId: 'seat', playerSecret: 'test-secret' });
    const prompt = await c.next('diagnostics_required', 'state');
    expect(f.shell.getState().players.seat?.connected).toBe(false);
    c.send(confirm(prompt.challenge));
    const hello = await c.next('hello_ok', 'state');
    expect(hello.restoredPlayerId).toBe('seat');
    expect(f.profiles.getById(profile.profileId)?.diagnosticsAccepted).toBe(true);
    expect(f.shell.getState().players.seat?.connected).toBe(true);
  } finally {
    f.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('accepting on another device retires the pending seat prompt without reconnecting it', async () => {
  const dir = temporary();
  const f = fixture(dir);
  try {
    const profile = await f.profiles.create({
      ...guest,
      statisticsFilter: 'all',
      excludedMatchIds: ['a'.repeat(24)],
    });
    f.shell.dispatch({
      type: 'player_join',
      playerId: 'seat',
      secret: 'test-secret',
      name: guest.nick,
      color: guest.color,
      isHost: false,
      profileId: profile.profileId,
    });
    f.shell.dispatch({ type: 'player_disconnect', playerId: 'seat' });
    const restored = await connect(f.url);
    restored.send({ ...invitation('guest'), playerId: 'seat', playerSecret: 'test-secret' });
    await restored.next('diagnostics_required', 'state');
    const device = await connect(f.url);
    device.send({ type: 'profile_login', ...entry(), profileToken: profile.profileToken });
    const prompt = await device.next('diagnostics_required', 'state');
    device.send(confirm(prompt.challenge));
    const ok = await device.next('profile_login_ok', 'state');
    expect(ok.playerId).toBe('seat');
    expect(ok.profile).not.toHaveProperty('statisticsFilter');
    expect(ok.profile).not.toHaveProperty('excludedMatchIds');
    expect((await restored.next('hello_error', 'state')).code).toBe('replaced_by_new_tab');
    expect(await restored.closeCode()).toBe(4002);
    const observer = await f.profiles.create({
      ...guest,
      nick: 'Observer',
      diagnosticsAccepted: true,
    });
    const { c } = await login(f, observer);
    const state = await c.next('state');
    expect(JSON.stringify(state)).not.toMatch(/statisticsFilter|excludedMatchIds/);
    expect(f.profiles.getById(profile.profileId)).toEqual({
      ...profile,
      diagnosticsAccepted: true,
    });
    expect(f.shell.getState().players.seat?.connected).toBe(true);
    device.send({ type: 'ping', clientNow: 1 });
    await device.next('pong');
  } finally {
    f.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
