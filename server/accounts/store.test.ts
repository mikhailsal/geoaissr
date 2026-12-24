import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ProfileStore } from '../storage/profiles.ts';
import { AccountStore } from './store.ts';

const directories: string[] = [];
const bootstrap = 'test-only-operator-proof';
const password = 'fixture-password';
function fixture() {
  const dir = mkdtempSync(path.join(tmpdir(), 'account-store-'));
  directories.push(dir);
  const file = path.join(dir, 'profiles.json');
  const profiles = new ProfileStore(file);
  return { file, profiles, accounts: new AccountStore(profiles, bootstrap) };
}
afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});
async function refuses(pending: Promise<unknown>) {
  expect(
    await pending.then(
      () => null,
      (err: unknown) => err,
    ),
  ).toBeInstanceOf(Error);
}

test('a repeated login claim keeps the losing legacy code usable; only the owner proof grants administration', async () => {
  const { accounts, profiles, file } = fixture();
  const old = await profiles.create({
    diagnosticsAccepted: true,
    nick: 'Same',
    role: 'host',
    color: 'p-2',
  });
  const other = await profiles.create({ nick: 'Same', role: 'guest', color: 'p-3' });
  const host = await accounts.enroll({ login: 'Alpha', password, code: old.profileToken });
  expect(host).toEqual({
    profileId: old.profileId,
    login: 'alpha',
    nick: 'Same',
    color: old.color,
    canHost: true,
    isOwner: false,
  });
  await refuses(
    accounts.enroll({
      diagnosticsAccepted: true,
      login: 'ALPHA',
      password,
      bootstrap,
      code: other.profileToken,
    }),
  );
  expect(profiles.getByToken(other.profileToken)).toEqual(other);
  const owner = await accounts.enroll({
    diagnosticsAccepted: true,
    login: 'Beta',
    password,
    bootstrap,
    code: other.profileToken,
  });
  expect(owner.profileId).toBe(other.profileId);
  expect(owner.isOwner).toBe(true);
  await refuses(
    accounts.enroll({ diagnosticsAccepted: true, login: 'another', password, bootstrap }),
  );
  const rotated = profiles.getById(old.profileId)?.profileToken;
  expect(rotated).toBeDefined();
  if (!rotated) throw new Error('Missing migrated profile token');
  const reopened = new ProfileStore(file);
  expect(reopened.hasAccounts()).toBe(true);
  expect(reopened.getByToken(old.profileToken)).toBeUndefined();
  expect(reopened.getByToken(rotated)).toBeUndefined();
  expect(reopened.getById(old.profileId)).toEqual({ ...old, profileToken: rotated });
  const loaded = new AccountStore(reopened, bootstrap);
  expect(await loaded.login('Alpha', password)).toEqual(host);
  expect(loaded.list()).toEqual([host, owner]);
});

test('invite consumption races atomically with another redemption and an ordinary profile edit', async () => {
  const { accounts, profiles, file } = fixture();
  const owner = await accounts.enroll({
    diagnosticsAccepted: true,
    login: 'owner',
    password,
    bootstrap,
  });
  const token = await accounts.createInvite(owner.profileId);
  const outcomes = await Promise.allSettled([
    accounts.enroll({ diagnosticsAccepted: true, login: 'first', password, invite: token }),
    accounts.enroll({ diagnosticsAccepted: true, login: 'second', password, invite: token }),
    profiles.edit(owner.profileId, 'Updated', 'p-3'),
  ]);
  expect(outcomes.slice(0, 2).filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(outcomes[2].status).toBe('fulfilled');
  const loaded = new AccountStore(new ProfileStore(file), bootstrap);
  expect(loaded.list()).toHaveLength(2);
  expect(loaded.get(owner.profileId)?.nick).toBe('Updated');
  expect(loaded.list().filter((a) => a.canHost)).toHaveLength(1);
  const bytes = readFileSync(file, 'utf8');
  for (const secret of [token, password, bootstrap]) expect(bytes).not.toContain(secret);
  expect(bytes).toContain('$argon2id$');
});

test('revocation cancels issued invites permanently and password recovery requires a live one-use reset', async () => {
  const { accounts, file } = fixture();
  const owner = await accounts.enroll({
    diagnosticsAccepted: true,
    login: 'owner',
    password,
    bootstrap,
  });
  const invite = await accounts.createInvite(owner.profileId);
  const guest = await accounts.enroll({
    diagnosticsAccepted: true,
    login: 'guest',
    password,
    invite,
  });
  await refuses(accounts.createInvite(guest.profileId));
  await refuses(accounts.setHost(guest.profileId, guest.profileId, true));
  await accounts.setHost(owner.profileId, guest.profileId, true);
  const cancelled = await accounts.createInvite(guest.profileId);
  await accounts.setHost(owner.profileId, guest.profileId, false);
  await accounts.setHost(owner.profileId, guest.profileId, true);
  await refuses(
    accounts.enroll({ diagnosticsAccepted: true, login: 'refused', password, invite: cancelled }),
  );
  const revoked = await accounts.createInvite(owner.profileId);
  await accounts.revokeInvite(owner.profileId, revoked);
  await refuses(
    accounts.enroll({ diagnosticsAccepted: true, login: 'refused', password, invite: revoked }),
  );
  await refuses(accounts.issueReset(guest.profileId, owner.profileId));
  const reset = await accounts.issueReset(owner.profileId, guest.profileId);
  expect(readFileSync(file, 'utf8')).not.toContain(reset);
  const loaded = new AccountStore(new ProfileStore(file), bootstrap);
  expect(await loaded.resetPassword(reset, 'replacement')).toBe(guest.profileId);
  await refuses(loaded.resetPassword(reset, password));
  await refuses(loaded.login('guest', password));
  await loaded.changePassword(guest.profileId, 'replacement', 'last-password');
  expect((await loaded.login('guest', 'last-password')).profileId).toBe(guest.profileId);
});

test('two claimants presenting the same code cannot bind different logins to one identity', async () => {
  const { accounts, profiles, file } = fixture();
  const legacy = await profiles.create({ nick: 'Original', role: 'guest', color: 'p-1' });
  const requests = ['first', 'second'].map((login) =>
    accounts.enroll({ diagnosticsAccepted: true, login, password, code: legacy.profileToken }),
  );
  const results = await Promise.allSettled(requests);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  const restored = new ProfileStore(file);
  expect(restored.getByToken(legacy.profileToken)).toBeUndefined();
  expect(new AccountStore(restored, bootstrap).list().map((a) => a.profileId)).toEqual([
    legacy.profileId,
  ]);
});
