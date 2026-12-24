import { entry, invitation, acceptedJoin } from './ws-test-entry.ts';
import { expect, spyOn, test } from 'bun:test';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { LogRecord } from '../log.ts';
import { connect, fixture, login, register, temporary } from './profile-login-fixtures.ts';

const report = {
  kind: 'error',
  screen: 'lobby',
  source: 'worker',
  count: 1,
  message: 'worker failed',
  stack: '',
};
const error = { type: 'telemetry', version: '0.7.20', report };
const renderer = {
  ...error,
  report: { kind: 'renderer', renderer: 'webgl', reason: null, gpu: null, workers: 1 },
};
const maps = {
  type: 'client_error',
  seq: 2,
  source: 'map',
  code: 'guess_map_load',
  message: 'private',
};

type Fixture = ReturnType<typeof fixture>;
async function withServer(run: (f: Fixture) => Promise<void>) {
  const dir = temporary();
  const f = fixture(dir);
  try {
    await run(f);
  } finally {
    f.stop();
    rmSync(dir, { recursive: true, force: true });
  }
}

function records(f: Fixture): LogRecord[] {
  const dir = f.logger.getLogsDir();
  return readdirSync(dir)
    .filter((name) => name.endsWith('.jsonl'))
    .flatMap((name) =>
      readFileSync(path.join(dir, name), 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as LogRecord),
    );
}
async function flush(c: Awaited<ReturnType<typeof connect>>) {
  c.send({ type: 'ping', clientNow: 1 });
  await c.next('pong', 'ack');
}

test('a verified code cannot report telemetry or Maps errors before acknowledgement', () =>
  withServer(async (f) => {
    const profile = await f.profiles.create({ role: 'guest', nick: 'Guest', color: 'p-1' });
    const c = await connect(f.url);
    c.send({ type: 'profile_login', ...entry(), profileToken: profile.profileToken });
    const { challenge } = await c.next('diagnostics_required', 'state');
    c.send(error);
    c.send(maps);
    await flush(c);
    expect(records(f)).toEqual([]);
    c.send({ type: 'accept_diagnostics', challenge, diagnosticsAccepted: true });
    await c.next('profile_login_ok');
    c.send(error);
    await flush(c);
    expect(records(f)).toHaveLength(1);
  }));

test('telemetry needs a joined seat, never changes state, and cannot claim an identity', () =>
  withServer(async (f) => {
    const c = await connect(f.url);
    c.send(error);
    c.send(invitation('guest'));
    await c.next('hello_ok');
    c.send(error);
    c.send(acceptedJoin(1, 'Игрок', 'p-1'));
    const owner = await c.next('join_ok');
    const before = f.shell.getState();
    c.send({ ...error, playerId: 'other' });
    c.send({ ...error, seq: 100 });
    c.send({ ...error, report: { ...report, count: 0 } });
    await flush(c);
    expect(records(f)).toEqual([]);
    f.logger.registerSecrets(['TestGPU']);
    c.send({ ...renderer, report: { ...renderer.report, gpu: 'TestGPU' } });
    c.send({
      ...error,
      report: {
        ...report,
        message: `worker failed https://host/${owner.playerSecret}`,
        stack: 'at test (https://secret.site/worker.js?token=leak:1:3)',
      },
    });
    await flush(c);
    expect(f.shell.getState()).toBe(before);
    const logs = records(f);
    expect(logs).toHaveLength(2);
    expect(logs[0]?.event).toBe('client_telemetry');
    expect(logs[0]?.data).toMatchObject({
      playerId: owner.playerId,
      name: 'Игрок',
      version: error.version,
    });
    expect(logs[0]?.data.connectionId).toMatch(/^[0-9a-f]{16}$/);
    expect(logs[1]?.data.connectionId).toBe(logs[0]?.data.connectionId);
    expect(JSON.stringify(logs)).not.toMatch(/https:|secret.site|leak|TestGPU/);
    expect(JSON.stringify(logs)).not.toContain(owner.playerSecret);
    c.socket.close();
  }));

test('collapse and budget survive reconnect, with independent Maps and action handling', () =>
  withServer(async (f) => {
    const { c, owner } = await register(f);
    c.send(error);
    c.send(error);
    await flush(c);
    const resumed = await login(f, owner.profile);
    resumed.c.send(error);
    for (let i = 0; i < 50; i++) resumed.c.send(renderer);
    await flush(resumed.c);
    const logs = records(f);
    expect(logs).toHaveLength(28);
    expect(logs[0]?.data.connectionId).not.toBe(logs[1]?.data.connectionId);
    expect(logs.slice(1).every((l) => l.data.connectionId === logs[1]?.data.connectionId)).toBe(
      true,
    );
    const client = resumed.c;
    client.send(maps);
    expect((await client.next('ack')).result).toBe('ok');
    expect(f.shell.getState().players[owner.playerId]?.mapsError).toBe('guess_map_load: private');
    client.send(maps);
    await client.next('ack');
    client.send({ ...maps, seq: 3, code: 'private' });
    await client.next('ack');
    client.send({ ...maps, seq: 4, code: 'OK' });
    await client.next('ack');
    expect(f.shell.getState().players[owner.playerId]?.mapsError).toBeUndefined();
    const failures = records(f).filter((l) => l.event === 'client_error');
    expect(failures.map((l) => l.data.code)).toEqual(['guess_map_load', 'unknown']);
    expect(JSON.stringify(failures)).not.toContain('private');
    client.socket.close();
  }));

test('logging failure cannot interrupt Maps or disconnect a player', () =>
  withServer(async (f) => {
    const { c, owner } = await register(f);
    let attempts = 0;
    f.logger.log = () => {
      attempts++;
      throw new Error('full disk');
    };
    c.send(error);
    c.send(maps);
    expect((await c.next('ack')).result).toBe('ok');
    expect(attempts).toBe(2);
    expect(f.shell.getState().players[owner.playerId]?.mapsError).toBe('guess_map_load: private');
    c.socket.close();
  }));

test('distinct stacks and one delayed count delta per error survive server collapse', () =>
  withServer(async (f) => {
    const c = await connect(f.url);
    c.send(invitation('guest'));
    await c.next('hello_ok');
    c.send(acceptedJoin(1, 'José', 'p-1'));
    await c.next('join_ok');
    const now = Date.now();
    const clock = spyOn(Date, 'now').mockReturnValue(now);
    try {
      for (let i = 1; i <= 11; i++) {
        c.send({ ...error, report: { ...report, stack: `at worker.js:${i}:2` } });
      }
      await flush(c);
      clock.mockReturnValue(now + 30_000);
      const delta = { ...error, report: { ...report, stack: 'at worker.js:1:2', count: 52 } };
      c.send(delta);
      await flush(c);
      clock.mockReturnValue(now + 50_000);
      c.send(delta);
      await flush(c);
      const logs = records(f).filter((l) => l.event === 'client_telemetry');
      expect(logs).toHaveLength(11);
      expect(logs[0]?.data).toMatchObject({ name: 'José', report: { stack: 'at worker.js:1:2' } });
      expect(logs[9]?.data.report).toMatchObject({ stack: 'at worker.js:10:2' });
      expect(logs[10]?.data.report).toEqual(delta.report);
    } finally {
      clock.mockRestore();
      c.socket.close();
    }
  }));
