import { expect, test } from 'bun:test';
import type { TunnelStatusView } from '../../shared/protocol.ts';
import { GeoError } from '../errors.ts';
import type { ManagedProcess } from '../proc/spawn.ts';
import {
  checkDohAndHealthz,
  createCloudflaredManager,
  extractTryCloudflareUrl,
} from './cloudflared.ts';

test('extractTryCloudflareUrl parses subdomain URL and checkDohAndHealthz falls back to dns.google', async () => {
  const sample = '2026-11-13 INF |  https://warm-sky-cloud-42.trycloudflare.com  |';
  expect(extractTryCloudflareUrl(sample)).toBe('https://warm-sky-cloud-42.trycloudflare.com');

  const urlsCalled: string[] = [];
  const ok = await checkDohAndHealthz('https://warm-sky-cloud-42.trycloudflare.com', (u) => {
    urlsCalled.push(u);
    if (u.startsWith('https://cloudflare-dns.com')) {
      return Promise.resolve(new Response('fail', { status: 503 }));
    }
    if (u.startsWith('https://dns.google')) {
      return Promise.resolve(
        new Response(JSON.stringify({ Answer: [{ data: '198.51.100.1' }] }), { status: 200 }),
      );
    }
    return Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));
  });
  expect(ok).toBe(true);
  expect(urlsCalled.length).toBe(3);
});

test('createCloudflaredManager throws GEO_CLOUDFLARED_MISSING when binary is absent', () => {
  let caught: unknown;
  try {
    createCloudflaredManager({
      localPort: 3000,
      guestToken: 'gtok',
      onStatus: () => undefined,
      whichCloudflared: () => null,
    });
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(GeoError);
  expect((caught as GeoError).code).toBe('GEO_CLOUDFLARED_MISSING');
});

test('cloudflared manager emits ready with guest token URL upon warmup', async () => {
  const statuses: TunnelStatusView[] = [];
  let resolveExit!: (v: { code: number | null; signal: NodeJS.Signals | null }) => void;
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((r) => {
    resolveExit = r;
  });

  const mgr = createCloudflaredManager({
    localPort: 3100,
    initialDelayMs: 0,
    guestToken: 'guest-abc',
    whichCloudflared: () => '/usr/bin/cloudflared',
    fetchImpl: (u) => {
      if (u.includes('dns')) {
        return Promise.resolve(
          new Response(JSON.stringify({ Answer: [{ data: '1.2.3.4' }] }), { status: 200 }),
        );
      }
      return Promise.resolve(new Response('ok', { status: 200 }));
    },
    spawnFn: (opts) => {
      setTimeout(() => {
        opts.onStderrChunk?.('INF https://fast-cat-99.trycloudflare.com');
      }, 5);
      const fakeProc: ManagedProcess = {
        pid: 99999,
        command: 'cloudflared',
        exited,
        getStdout: () => '',
        getStderr: () => '',
        stop: () => {
          resolveExit({ code: 0, signal: null });
          return Promise.resolve();
        },
      };
      return fakeProc;
    },
    onStatus: (s) => statuses.push(s),
  });

  mgr.start();
  await new Promise((r) => setTimeout(r, 40));
  await mgr.stop();

  const ready = statuses.find((s) => s.status === 'ready');
  expect(ready?.inviteUrl).toBe('https://fast-cat-99.trycloudflare.com/#t=guest-abc');
});

function recoveryHarness() {
  let now = 0;
  const timers = new Map<() => void | Promise<void>, number>();
  const next = () => [...timers.entries()].sort((a, b) => a[1] - b[1])[0];
  let emit: (chunk: string) => void = () => undefined;
  let launches = 0;
  let healthy = false;
  let calls = 0;
  const statuses: TunnelStatusView[] = [];
  const diagnostics: Record<string, unknown>[] = [];
  const manager = createCloudflaredManager({
    localPort: 3000,
    guestToken: 'guest-secret',
    whichCloudflared: () => 'cloudflared',
    now: () => now,
    schedule: (callback, delay) => {
      timers.set(callback, now + delay);
      return () => {
        timers.delete(callback);
      };
    },
    onStatus: (status) => statuses.push(status),
    onDiagnostic: (data) => diagnostics.push(data),
    fetchImpl: (url) => {
      calls++;
      const body = healthy ? { Answer: [{ data: '192.0.2.1' }] } : { Status: 3 };
      return Promise.resolve(Response.json(url.endsWith('/healthz') ? { ok: true } : body));
    },
    spawnFn: (opts) => {
      launches++;
      emit = (chunk) => opts.onStderrChunk?.(chunk);
      const exit = Promise.withResolvers<{ code: number; signal: null }>();
      return {
        pid: launches,
        command: 'cloudflared',
        getStdout: () => '',
        getStderr: () => '',
        exited: exit.promise,
        stop: () => {
          exit.resolve({ code: 0, signal: null });
          return Promise.resolve();
        },
      };
    },
  });
  manager.start();
  return {
    manager,
    statuses,
    diagnostics,
    calls: () => calls,
    launches: () => launches,
    emit: (line: string) => {
      emit(line);
    },
    recover: () => {
      healthy = true;
    },
    delay: () => {
      const timer = next();
      return timer && timer[1] - now;
    },
    tick: async (at?: number) => {
      const timer = next();
      if (!timer) throw new Error('No timer pending');
      timers.delete(timer[0]);
      now = at ?? timer[1];
      await timer[0]();
    },
  };
}

test('negative DNS cache expires after startup timeout and the same URL recovers', async () => {
  const h = recoveryHarness();
  h.emit('INF https://late-dns.trycloudflare.com');
  expect(h.delay()).toBe(25_000);
  expect(h.calls()).toBe(0);
  await h.tick();
  expect(h.calls()).toBe(2);
  expect(h.delay()).toBe(2_000);
  await h.tick(179_000);
  expect(h.statuses.at(-1)?.status).toBe('checking');
  await h.tick();
  expect(h.statuses.at(-1)).toMatchObject({ status: 'error', inviteUrl: null });
  expect(h.statuses.at(-1)?.errorReason).toContain('NXDOMAIN');
  await h.tick();
  expect(h.delay()).toBe(10_000);
  h.recover();
  await h.tick();
  expect(h.statuses.at(-1)?.inviteUrl).toBe('https://late-dns.trycloudflare.com/#t=guest-secret');
  expect(h.launches()).toBe(1);
  expect(h.delay()).toBeUndefined();
  h.emit('2026 ERR connector lost');
  expect(h.diagnostics.at(-1)?.message).toContain('connector lost');
  expect(JSON.stringify(h.diagnostics)).not.toContain('guest-secret');
  await h.manager.stop();
});

test('a stuck live tunnel is replaced with bounded backoff and the last URL can recover', async () => {
  const h = recoveryHarness();
  let now = 0;
  for (const delay of [2000, 5000, 10000]) {
    h.emit('INF https://stuck.trycloudflare.com');
    if (now === 0) {
      await h.tick(179_000);
      await h.tick();
    }
    now += 300_000;
    await h.tick(now);
    expect(h.delay()).toBe(delay);
    await h.tick();
    now += delay;
  }
  h.emit('INF https://final.trycloudflare.com');
  await h.tick(now + 300_000);
  expect(h.launches()).toBe(4);
  expect(h.delay()).toBe(10_000);
  h.recover();
  await h.tick();
  expect(h.statuses.at(-1)?.inviteUrl).toBe('https://final.trycloudflare.com/#t=guest-secret');
  await h.manager.stop();
});

test('a missing URL triggers recovery and shutdown cancels a pending restart', async () => {
  const h = recoveryHarness();
  expect(h.delay()).toBe(180_000);
  await h.tick();
  expect(h.statuses.at(-1)?.status).toBe('error');
  await h.tick();
  expect(h.delay()).toBe(2_000);
  await h.manager.stop();
  expect(h.delay()).toBeUndefined();
  expect(h.launches()).toBe(1);
});
