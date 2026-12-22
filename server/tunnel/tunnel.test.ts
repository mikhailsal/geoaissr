import { expect, test } from 'bun:test';
import type { TunnelStatusView } from '../../shared/protocol.ts';
import { GeoError } from '../errors.ts';
import type { ManagedProcess } from '../proc/spawn.ts';
import {
  createCloudflaredManager,
  extractTryCloudflareUrl,
  probePublicReadiness,
} from './cloudflared.ts';

test('extractTryCloudflareUrl parses the URL and readiness falls back to dns.google', async () => {
  const sample = '2026-11-13 INF |  https://warm-sky-cloud-42.trycloudflare.com  |';
  const base = 'https://warm-sky-cloud-42.trycloudflare.com';
  expect(extractTryCloudflareUrl(sample)).toBe(base);

  const urlsCalled: string[] = [];
  const { ok } = await probePublicReadiness(base, (u) => {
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
  expect(urlsCalled).toEqual([
    'https://cloudflare-dns.com/dns-query?name=warm-sky-cloud-42.trycloudflare.com&type=A',
    'https://dns.google/resolve?name=warm-sky-cloud-42.trycloudflare.com&type=A',
    `${base}/healthz`,
  ]);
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
      return Promise.resolve(Response.json({ ok: true }));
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

function recoveryHarness(drained?: Promise<void>) {
  let now = 0;
  const timers = new Map<() => void | Promise<void>, number>();
  const next = () => [...timers.entries()].sort((a, b) => a[1] - b[1])[0];
  let emit: (chunk: string) => void = () => undefined;
  let crash: () => void = () => undefined;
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
      crash = exit.resolve.bind(null, { code: 1, signal: null });
      return {
        pid: launches,
        command: 'cloudflared',
        getStdout: () => '',
        getStderr: () => '',
        exited: exit.promise,
        drained,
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
    writer: () => emit,
    crash: () => {
      crash();
      return Promise.resolve();
    },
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
  h.emit('2026 ER');
  h.emit('R connector lost\n');
  expect(h.diagnostics.at(-1)?.message).toContain('connector lost');
  expect(JSON.stringify(h.diagnostics)).not.toContain('guest-secret');
  await h.manager.stop();
});

test('a stuck live tunnel is replaced with bounded backoff and the last URL can recover', async () => {
  const h = recoveryHarness();
  let now = 0;
  for (const delay of [2000, 5000, 10000]) {
    h.emit('INF https://stuck.trycloudflare.com');
    await h.tick(now + 179_000);
    await h.tick();
    expect(h.statuses.at(-1)?.status).toBe('error');
    now += 300_000;
    await h.tick(now);
    expect(h.delay()).toBe(delay);
    await h.tick();
    now += delay;
  }
  h.emit('INF https://final.trycloudflare.com');
  await h.tick(now + 179_000);
  await h.tick();
  expect(h.statuses.at(-1)?.status).toBe('error');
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

test('readiness reports mixed DNS failures separately from an unhealthy public route', async () => {
  const url = 'https://not-yet.trycloudflare.com';
  const failed = await probePublicReadiness(url, (u) =>
    Promise.resolve(
      u.includes('dns.google') ? Response.json({ Status: 3 }) : new Response(null, { status: 503 }),
    ),
  );
  expect(failed.stage).toBe('dns');
  expect(failed.detail).toContain('cloudflare-dns.com HTTP 503');
  expect(failed.detail).toContain('dns.google NXDOMAIN');
  const routed = await probePublicReadiness(url, (u) =>
    Promise.resolve(
      u.endsWith('/healthz')
        ? new Response(null, { status: 530 })
        : Response.json({ Answer: [{ data: '192.0.2.1' }] }),
    ),
  );
  expect(routed.stage).toBe('http');
  expect(routed.detail).toContain('530');
});

test('only changes to the last probe result produce a new diagnostic', async () => {
  const h = recoveryHarness();
  h.emit('INF https://late-dns.trycloudflare.com');
  await h.tick();
  await h.tick();
  h.recover();
  await h.tick();
  expect(h.diagnostics.map((item) => item.stage)).toEqual(['dns', 'ok']);
  expect(h.delay()).toBeUndefined();
  await h.manager.stop();
});

test('early exits preserve the first startup deadline and exhaustion cancels retries', async () => {
  const h = recoveryHarness();
  await h.crash();
  await h.tick();
  expect(h.delay()).toBe(178_000);
  await h.tick();
  expect(h.statuses.at(-1)?.status).toBe('error');
  for (const backoff of [5000, 10000]) {
    await h.crash();
    expect(h.delay()).toBe(backoff);
    await h.tick();
  }
  await h.crash();
  expect(h.launches()).toBe(4);
  expect(h.delay()).toBeUndefined();
  expect(h.statuses.at(-1)?.errorReason).toContain('после 3 перезапусков');
  await h.manager.stop();
});

test('a previous connector cannot publish a late successful probe or output', async () => {
  const h = recoveryHarness();
  h.recover();
  const previous = h.writer();
  previous('INF https://old.trycloudflare.com');
  const probe = h.tick();
  await h.crash();
  await probe;
  await h.tick();
  previous('2026 ERR stale connector');
  expect(h.diagnostics.some((item) => item.message)).toBe(false);
  expect(h.statuses.some((item) => item.status === 'ready')).toBe(false);
  expect(h.launches()).toBe(2);
  await h.manager.stop();
});

test('a ready tunnel cancels startup warnings and flags only a changed invitation', async () => {
  const h = recoveryHarness();
  h.recover();
  for (const name of ['first', 'first', 'replacement']) {
    if (h.statuses.at(-1)?.status === 'ready') {
      await h.crash();
      await h.tick();
    }
    h.emit('INF https://' + name + '.trycloudflare.com');
    await h.tick();
    expect(h.statuses.at(-1)).toMatchObject({
      status: 'ready',
      changedSinceStart: name === 'replacement',
    });
    expect(h.delay()).toBeUndefined();
  }
  await h.manager.stop();
});

test('blocked DoH can recover through the public game health endpoint only', async () => {
  const url = 'https://blocked-doh.trycloudflare.com';
  const fetchImpl = (u: string) =>
    Promise.resolve(
      u.endsWith('/healthz') ? Response.json({ ok: true }) : new Response(null, { status: 403 }),
    );
  expect((await probePublicReadiness(url, fetchImpl)).ok).toBe(false);
  expect((await probePublicReadiness(url, fetchImpl, true)).ok).toBe(true);
  expect(
    (await probePublicReadiness(url, () => Promise.resolve(new Response('login')), true)).ok,
  ).toBe(false);
});

test('the last URL-less connector warns and accepts a late address', async () => {
  const h = recoveryHarness();
  for (let i = 0; i < 3; i++) {
    await h.tick();
    await h.tick();
    await h.tick();
  }
  await h.tick();
  await h.tick();
  expect(h.launches()).toBe(4);
  expect(h.statuses.at(-1)?.status).toBe('error');
  expect(h.delay()).toBeUndefined();
  h.recover();
  h.emit('INF https://late.trycloudflare.com');
  await h.tick();
  expect(h.statuses.at(-1)?.status).toBe('ready');
  await h.manager.stop();
});

test('a public negative answer with an alias never permits a local health fallback', async () => {
  for (const Status of [0, 2, 3, 5]) {
    const urls: string[] = [];
    const result = await probePublicReadiness(
      'https://alias.trycloudflare.com',
      (url) => {
        urls.push(url);
        return Promise.resolve(
          Response.json({ Status, Answer: [{ type: 5, data: 'target.example.' }] }),
        );
      },
      true,
    );
    expect(result.stage).toBe('dns');
    expect(urls.some((url) => url.endsWith('/healthz'))).toBe(false);
  }
});

test('a custom IPv6-only proxy needs a real AAAA answer followed by public health', async () => {
  const calls: string[] = [];
  const base = 'https://v6.example';
  const probe = await probePublicReadiness(base, (url) => {
    calls.push(url);
    if (url === base + '/healthz') return Promise.resolve(Response.json({ ok: true }));
    const alias = { type: 5, data: 'proxy.example.' };
    const address = { type: 28, data: '2001:db8::7' };
    return Promise.resolve(
      Response.json({ Status: 0, Answer: url.endsWith('type=AAAA') ? [alias, address] : [alias] }),
    );
  });
  expect(probe.ok).toBe(true);
  expect(calls.at(-2)).toContain('type=AAAA');
  expect(calls.at(-1)).toBe(base + '/healthz');
});

test('an alias alone cannot authenticate a public address for either record type', async () => {
  const calls: string[] = [];
  const probe = await probePublicReadiness('https://alias.example', (url) => {
    calls.push(url);
    return Promise.resolve(
      Response.json({ Status: 0, Answer: [{ type: 5, data: 'proxy.example.' }] }),
    );
  });
  expect(probe.stage).toBe('dns');
  expect(calls.some((url) => url.endsWith('type=AAAA'))).toBe(true);
  expect(calls.some((url) => url.endsWith('/healthz'))).toBe(false);
});

test('restarting a stopped manager arms a new startup warning', async () => {
  const h = recoveryHarness();
  await h.manager.stop();
  h.manager.start();
  await h.tick();
  expect(h.statuses.at(-1)?.status).toBe('error');
  await h.manager.stop();
});

test('a blocked resolver cannot redirect the fallback health check to another site', async () => {
  const base = 'https://redirect.trycloudflare.com';
  const calls: string[] = [];
  const probe = await probePublicReadiness(
    base,
    (url, init) => {
      calls.push(url);
      if (url !== base + '/healthz') return Promise.resolve(new Response(null, { status: 403 }));
      if (init?.redirect === 'error') return Promise.reject(new TypeError('Redirect refused'));
      return Promise.resolve(Response.json({ ok: true }));
    },
    true,
  );
  expect(calls.at(-1)).toBe(base + '/healthz');
  expect(probe.ok).toBe(false);
});

test('a failed public health request after successful DNS reports the HTTP stage', async () => {
  const probe = await probePublicReadiness('https://proxy.example', (url) => {
    if (url.endsWith('/healthz')) return Promise.reject(new Error('Connection closed'));
    return Promise.resolve(Response.json({ Status: 0, Answer: [{ type: 1, data: '192.0.2.7' }] }));
  });
  expect(probe).toMatchObject({ ok: false, stage: 'http' });
  expect(probe.detail).toContain('Connection closed');
});

test('the connector can finish a diagnostic after exit and before the streams drain', async () => {
  const drain = Promise.withResolvers<undefined>();
  const h = recoveryHarness(drain.promise);
  const write = h.writer();
  write('2026 ERR final');
  await h.crash();
  write(' message');
  expect(h.diagnostics.some((entry) => entry.message)).toBe(false);
  drain.resolve(undefined);
  await drain.promise;
  expect(h.diagnostics.filter((entry) => entry.message)).toEqual([
    { message: '2026 ERR final message' },
  ]);
  write('2026 ERR after drain\n');
  expect(h.diagnostics.filter((entry) => entry.message)).toHaveLength(1);
  await h.manager.stop();
});

test('a public proxy returning a sign-in page or redirect never publishes a game link', async () => {
  for (const redirect of [true, false]) {
    const probe = await probePublicReadiness('https://public.example', (url, init) => {
      if (!url.endsWith('/healthz'))
        return Promise.resolve(
          Response.json({ Status: 0, Answer: [{ type: 1, data: '192.0.2.5' }] }),
        );
      if (!redirect) return Promise.resolve(new Response('<title>Login</title>'));
      if (init?.redirect === 'error') return Promise.reject(new TypeError('Redirect refused'));
      return Promise.resolve(Response.json({ ok: true }));
    });
    expect(probe).toMatchObject({ ok: false, stage: 'http' });
  }
});

test('the public address deadline cancels a pending lookup before starting another', async () => {
  const deadline = new AbortController();
  const calls: string[] = [];
  const probe = await probePublicReadiness(
    'https://proxy.example',
    (url, init) => {
      calls.push(url);
      const signal = init?.signal;
      deadline.abort();
      if (signal?.aborted) return Promise.reject(new Error('Lookup canceled'));
      return Promise.resolve(
        Response.json({ Status: 0, Answer: [{ type: 1, data: '192.0.2.8' }] }),
      );
    },
    false,
    deadline.signal,
  );
  expect(calls).toHaveLength(1);
  expect(probe.stage).toBe('dns');
  expect(probe.ok).toBe(false);
});

test('a custom proxy can serve plain OK but a Quick Tunnel must return game JSON', async () => {
  const fetchImpl = (url: string) =>
    Promise.resolve(
      url.endsWith('/healthz')
        ? new Response('OK\n')
        : Response.json({ Status: 0, Answer: [{ type: 1, data: '192.0.2.8' }] }),
    );
  expect((await probePublicReadiness('https://proxy.example', fetchImpl)).ok).toBe(true);
  expect((await probePublicReadiness('https://game.trycloudflare.com', fetchImpl, true)).ok).toBe(
    false,
  );
});

test('health checks reject oversized or invalid game responses', async () => {
  for (const payload of [{ ok: true, extra: 'a'.repeat(8192) }, { ok: 'true' }, { ok: false }]) {
    const result = await probePublicReadiness(
      'https://game.trycloudflare.com',
      (url) =>
        Promise.resolve(
          Response.json(url.endsWith('/healthz') ? payload : { Answer: [{ data: '192.0.2.8' }] }),
        ),
      true,
    );
    expect(result).toMatchObject({ ok: false, stage: 'http' });
  }
});

test('a public IP address requires a direct health check without DNS', async () => {
  for (const base of ['https://192.0.2.6', 'https://[2001:db8::6]:8443']) {
    const calls: string[] = [];
    const result = await probePublicReadiness(base, (url) => {
      calls.push(url);
      return Promise.resolve(Response.json({ ok: true }));
    });
    expect(result.ok).toBe(true);
    expect(calls).toEqual([base + '/healthz']);
    expect(
      (await probePublicReadiness(base, () => Promise.resolve(new Response(null, { status: 502 }))))
        .ok,
    ).toBe(false);
  }
});

test('repeated connector diagnostics are capped and counted across a minute', async () => {
  const h = recoveryHarness();
  h.emit('2026 ERR repeated\n'.repeat(500));
  expect(h.diagnostics).toHaveLength(10);
  h.emit('INF https://rate.trycloudflare.com\n');
  await h.tick(60_000);
  h.emit('2026 WRN next\n');
  expect(h.diagnostics.at(-1)).toEqual({ message: '2026 WRN next', suppressed: 490 });
  await h.manager.stop();
});

test('a custom hostname can prove game readiness when both public resolvers are blocked', async () => {
  for (const status of [403, 200]) {
    const result = await probePublicReadiness(
      'https://proxy.example',
      (url) => {
        if (url.endsWith('/healthz')) return Promise.resolve(Response.json({ ok: true }));
        return Promise.resolve(
          status === 403 ? new Response(null, { status }) : Response.json({ Status: 2 }),
        );
      },
      'custom',
    );
    expect(result.ok).toBe(status === 403);
  }
});

test('a public hostname pointing only to this computer cannot invite guests', async () => {
  for (const data of ['127.0.0.1', '::1', '::ffff:127.0.0.1', '0:0:0:0:0:0:0:1']) {
    const result = await probePublicReadiness(
      'https://proxy.example',
      (url) =>
        Promise.resolve(
          Response.json(
            url.endsWith('/healthz') ? { ok: true } : { Status: 0, Answer: [{ data }] },
          ),
        ),
      'custom',
    );
    expect(result).toMatchObject({ ok: false, stage: 'dns' });
  }
});
