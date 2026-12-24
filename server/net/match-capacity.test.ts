import { entry, invitation, acceptedJoin } from './ws-test-entry.ts';
import { formatProfileToken } from '../../shared/profile-token.ts';
import { expect, test } from 'bun:test';
import path from 'node:path';
import { readFileSync, rmSync } from 'node:fs';
import { FAKE_HARNESS_CATALOG } from '../dev/fake.ts';
import { connect, fixture, login, register, temporary } from './profile-login-fixtures.ts';

test('a full match rejects a new invitation without creating a profile but the seated host can reconnect', async () => {
  const root = temporary();
  const f = fixture(root, '', undefined, FAKE_HARNESS_CATALOG);
  try {
    const { owner } = await register(f, 'host');
    const playerId = owner.playerId;
    for (let i = 0; i < 11; i++) expect(f.shell.dispatch({ type: 'add_bot', playerId })).toBe('ok');
    expect(f.shell.dispatch({ type: 'start_match', playerId })).toBe('ok');
    const profiles = path.join(root, 'profiles.json');
    const before = readFileSync(profiles, 'utf8');
    const guest = await connect(f.url);
    guest.send(invitation('guest'));
    await guest.next('hello_ok');
    guest.send(acceptedJoin(1, 'Late', 'p-1'));
    expect((await guest.next('join_error')).code).toBe('room_full');
    expect(readFileSync(profiles, 'utf8')).toBe(before);
    const resumed = await login(f, owner.profile);
    expect(resumed.ok.resumedSeat).toBe(true);
    expect(resumed.ok.playerId).toBe(playerId);
    expect(f.shell.getState().playerOrder).toEqual([playerId]);
  } finally {
    f.stop();
    rmSync(root, { recursive: true, force: true });
  }
});

test('a late profile can fill the twelfth seat but the next profile must wait', async () => {
  const root = temporary();
  const f = fixture(root, '', undefined, FAKE_HARNESS_CATALOG);
  try {
    const { owner } = await register(f, 'host');
    const playerId = owner.playerId;
    for (let i = 0; i < 10; i++) expect(f.shell.dispatch({ type: 'add_bot', playerId })).toBe('ok');
    expect(f.shell.dispatch({ type: 'start_match', playerId })).toBe('ok');
    const guest = await f.profiles.create({
      diagnosticsAccepted: true,
      nick: 'Late',
      color: 'p-1',
      role: 'guest',
    });
    const extra = await f.profiles.create({
      diagnosticsAccepted: true,
      nick: 'Later',
      color: 'p-2',
      role: 'guest',
    });
    const { ok } = await login(f, guest);
    expect(f.shell.getState().players[ok.playerId]?.isSpectator).toBe(true);
    const rejected = await connect(f.url);
    rejected.send({
      type: 'profile_login',
      ...entry(),
      profileToken: formatProfileToken(extra.profileToken),
    });
    expect((await rejected.next('profile_login_error')).code).toBe('room_full');
    expect(f.shell.getState().playerOrder).toHaveLength(2);
  } finally {
    f.stop();
    rmSync(root, { recursive: true, force: true });
  }
});
