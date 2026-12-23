import { expect, test } from 'bun:test';
import type { HarnessCatalogEntry } from '../../../shared/protocol.ts';
import { createApiCatalog, takeApiEnv } from './index.ts';
import { readConfig, type ApiEnv } from './config.ts';
import { loadCatalog, type CatalogDeps } from './load.ts';

const proxy = 'http://192.168.20.4:1987/v1';
const router = 'https://openrouter.ai/api/v1';
const env = { GEOAISSR_AI_KEY: 'test-credential', GEOAISSR_AI_BASE_URL: proxy };
const capable = {
  architecture: { input_modalities: ['text', 'image'] },
  supported_parameters: ['tools'],
};
const free = {
  ...capable,
  id: 'example/vision-3.2:free',
  pricing: { prompt: '0', completion: '0' },
};
const arena = { id: 'example/unknown+arena' };
const paid = {
  ...capable,
  id: 'example/cheap',
  pricing: { prompt: '0.0000001', completion: '0.000001' },
};

function fixture(
  routes: unknown[],
  metadata: unknown[] = [],
  overrides: Record<string, string | undefined> = {},
): CatalogDeps {
  return {
    env: { ...env, ...overrides },
    fetchImpl: (url) =>
      Promise.resolve(Response.json({ data: url === `${router}/models` ? metadata : routes })),
  };
}

test('server captures only private API settings and strips them before spawning children', () => {
  const values: ApiEnv = {
    ...env,
    GEOAISSR_AI_MODELS: '[]',
    GEOAISSR_AI_OTHER: 'test',
    KEEP: 'value',
  };
  expect(takeApiEnv(values)).toEqual({
    ...env,
    GEOAISSR_AI_MODELS: '[]',
    GEOAISSR_AI_OTHER: 'test',
  });
  expect(values).toEqual({ KEEP: 'value' });
  expect(readConfig(values)).toBeUndefined();
});

test('base URLs allow TLS, LAN and loopback HTTP only, without credentials or query data', () => {
  for (const url of [
    'http://localhost/v1/',
    'http://127.0.0.1:8000/v1',
    'http://[::1]/v1',
    'http://10.1.2.3/v1',
    'http://172.31.255.1/v1',
    proxy,
    router,
  ]) {
    expect(readConfig({ ...env, GEOAISSR_AI_BASE_URL: url })).toMatchObject({
      baseUrl: url.replace(/\/$/, ''),
    });
  }
  for (const url of [
    'http://example.org/v1',
    'http://10.example.org/v1',
    'http://172.32.0.1/v1',
    'http://[fc::1]/v1',
    'https://name:pass@example.org/v1',
    'https://example.org/v1?a=1',
    'https://example.org/v1#frag',
    'https://example.org/v1/chat/completions',
    'ftp://localhost/v1',
  ]) {
    expect(typeof readConfig({ ...env, GEOAISSR_AI_BASE_URL: url })).toBe('string');
  }
});

test('invalid local settings never trigger metadata or leak into catalog messages', async () => {
  let calls = 0;
  for (const override of [
    { GEOAISSR_AI_BASE_URL: '' },
    { GEOAISSR_AI_KEY: '' },
    { GEOAISSR_AI_KEY: 'test-credential\n' },
    { GEOAISSR_AI_FREE_MODELS: '["*"]' },
    { GEOAISSR_AI_ARENA_MODELS: '["example/auto+arena"]' },
    ...[
      'wrong',
      '{}',
      '[1]',
      '["../models"]',
      '["org/*"]',
      '["openrouter/auto"]',
      '["openrouter/free"]',
      '["arena-auto"]',
      '["x:online"]',
    ].map((GEOAISSR_AI_MODELS) => ({ GEOAISSR_AI_MODELS })),
  ]) {
    const result = await loadCatalog({
      env: { ...env, ...override },
      fetchImpl: () => {
        calls++;
        return Promise.resolve(Response.json({}));
      },
    });
    expect(result?.entry.available).toBe(false);
    expect(JSON.stringify(result)).not.toContain(env.GEOAISSR_AI_KEY);
  }
  expect(calls).toBe(0);
  expect(await loadCatalog({ env: {} })).toBeUndefined();
});

test('only server-resolved models work, with credentials exclusively on the private request', async () => {
  const catalog = createApiCatalog();
  const calls: { url: string; init?: RequestInit }[] = [];
  await catalog.refresh({
    env,
    fetchImpl: (url, init) => {
      calls.push({ url, init });
      const data =
        url === `${proxy}/models`
          ? [{ id: free.id }, arena, paid, { id: env.GEOAISSR_AI_KEY + '+arena' }]
          : [free, paid];
      return Promise.resolve(Response.json({ data }));
    },
  });
  expect(calls.map((c) => c.url)).toEqual([`${proxy}/models`, `${router}/models`]);
  for (const { init } of calls) {
    expect(init).toMatchObject({ method: 'GET', redirect: 'error', credentials: 'omit' });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  }
  expect(calls[0]?.init?.headers).toEqual({ Authorization: `Bearer ${env.GEOAISSR_AI_KEY}` });
  expect(calls[1]?.init?.headers).toEqual({});
  const entry = catalog.entry();
  expect(entry?.models).toEqual([free.id, arena.id]);
  expect(entry?.apiModels?.[0]).toMatchObject({
    id: free.id,
    source: 'free',
    inputUsdPerMillion: 0,
    outputUsdPerMillion: 0,
  });
  expect(entry?.apiModels?.[1]?.source).toBe('arena');
  expect(JSON.stringify(entry)).not.toContain(env.GEOAISSR_AI_KEY);
  expect(JSON.stringify(entry)).not.toContain(proxy);
  expect(catalog.resolve(arena.id)).toEqual({
    baseUrl: proxy,
    key: env.GEOAISSR_AI_KEY,
    model: arena.id,
  });
  entry?.models.push(paid.id);
  for (const id of [paid.id, 'example/unknown', free.id.toUpperCase(), 'https://example.org/v1'])
    expect(catalog.resolve(id)).toBeUndefined();
});

test('authoritative exact free prices require token zeros; all reported charges must be zero', async () => {
  const pricing = { ...free.pricing, image: 0, request: '0.0' };
  const other = { ...free, id: 'other/vision', pricing };
  const bad = [
    { prompt: '0' },
    { completion: '0' },
    { ...pricing, completion: '0.000001' },
    { ...pricing, image: 1 },
    { ...pricing, request: '0.001' },
    { ...pricing, input_cache_read: 0.1 },
    { ...pricing, prompt: '1e-999' },
    { ...pricing, image: null },
    { ...pricing, completion: '' },
    { ...pricing, prompt: -1 },
  ].map((p, i) => ({ ...free, id: `example/model-${i}:free`, pricing: p }));
  const aliases = [free, other, ...bad, { ...free, id: 'other/missing-image-and-request' }];
  const result = await loadCatalog(fixture(aliases, aliases));
  expect(result?.entry.models).toEqual([free.id, other.id]);
  for (const deps of [
    fixture([free], []),
    fixture([free], [other]),
    fixture([free], [free, free]),
    fixture([free, free], [free]),
    fixture([{ ...free, pricing: { image: '1' } }], [free]),
    fixture([free], [free], { GEOAISSR_AI_FREE_MODELS: '[]' }),
    fixture([paid], [paid], { GEOAISSR_AI_FREE_MODELS: JSON.stringify([paid.id]) }),
  ])
    expect((await loadCatalog(deps))?.entry.available).toBe(false);
});

test('Arena uses only explicit aliases and base capabilities, not base prices or fallback names', async () => {
  const native = { id: `${paid.id}+arena` };
  const noTools = { ...paid, id: 'example/no-tools', supported_parameters: ['temperature'] };
  const textOnly = { ...paid, id: 'example/text', architecture: { input_modalities: ['text'] } };
  const routes = [
    native,
    arena,
    { id: `${noTools.id}+arena` },
    { id: `${textOnly.id}+arena` },
    { id: 'auto+arena' },
    { id: 'arena-auto+arena' },
    { id: 'example/*+arena' },
    { id: 'no-vision+arena', architecture: textOnly.architecture },
  ];
  const metadata = [paid, noTools, textOnly];
  const all = await loadCatalog(fixture(routes, metadata));
  expect(all?.entry.models).toEqual([native.id, arena.id]);
  expect(all?.entry.apiModels?.[0]?.inputUsdPerMillion).toBeUndefined();
  expect(all?.entry.apiModels?.[0]?.outputUsdPerMillion).toBeUndefined();
  const restricted = await loadCatalog(
    fixture(routes, metadata, { GEOAISSR_AI_ARENA_MODELS: JSON.stringify([native.id]) }),
  );
  expect(restricted?.entry.models).toEqual([native.id]);
  const disabled = await loadCatalog(
    fixture(routes, metadata, {
      GEOAISSR_AI_ARENA_MODELS: '[]',
      GEOAISSR_AI_MODELS: JSON.stringify([native.id]),
    }),
  );
  expect(disabled?.entry.available).toBe(false);
});

test('additional configured models require exact ID, listed route and explicit vision and tools', async () => {
  const explicit = { ...paid, id: 'openai/example-5.1' };
  const other = { ...paid, id: 'anthropic/example' };
  const noTools = { ...free, id: 'example/no-tools:free', supported_parameters: ['temperature'] };
  const overrides = {
    GEOAISSR_AI_MODELS: JSON.stringify([explicit.id, other.id, 'unknown', noTools.id]),
    GEOAISSR_AI_FREE_MODELS: JSON.stringify([free.id]),
  };
  const routes = [{ id: explicit.id }, { id: 'unknown' }, free, noTools, paid];
  const result = await loadCatalog(
    fixture(
      routes,
      [free, explicit, other, paid, { ...noTools, supported_parameters: ['tools'] }],
      overrides,
    ),
  );
  expect(result?.entry.models).toEqual([explicit.id, free.id]);
  expect(result?.entry.apiModels?.[0]?.source).toBe('configured');
  expect(result?.entry.apiModels?.[0]?.outputUsdPerMillion).toBe(1);
});

test('explicit capability flags fill missing lists but never override a negative signal', async () => {
  const flags = { supports_vision: true, supports_tools: true };
  const routes = [
    { id: 'example/flags', ...flags },
    { id: 'example/upstream' },
    { id: 'example/missing-tools', supports_vision: true },
    { id: 'example/text', ...flags, input_modalities: ['text'] },
    { id: 'example/no-tools', ...flags, supported_parameters: [] },
    { id: 'example/vision-veto', ...capable, supports_vision: false },
    { id: 'example/tools-veto', ...capable, supports_tools: false },
    { id: 'example/upstream-veto', ...flags },
  ];
  const metadata = [
    { id: 'example/upstream', ...flags },
    { id: 'example/upstream-veto', supports_tools: false },
  ];
  const result = await loadCatalog(
    fixture(routes, metadata, {
      GEOAISSR_AI_MODELS: JSON.stringify(routes.map(({ id }) => id)),
    }),
  );
  expect(result?.entry.models).toEqual(['example/flags', 'example/upstream']);
});

test('API check identity is stable but invalidated by model, configuration or credential changes', async () => {
  const catalog = createApiCatalog();
  const ids = new Set<string | undefined>();
  for (const override of [
    {},
    {},
    { GEOAISSR_AI_KEY: 'rotated' },
    { GEOAISSR_AI_ARENA_MODELS: JSON.stringify([arena.id]) },
  ]) {
    await catalog.refresh(fixture([arena], [], override));
    ids.add(catalog.entry()?.apiModels?.[0]?.checkId);
  }
  expect(ids.size).toBe(3);
  expect(ids.has(undefined)).toBe(false);
});

test('authorization expires at 24 h and refresh failures revoke active routes', async () => {
  let time = 0;
  const catalog = createApiCatalog(() => time);
  const harnesses: HarnessCatalogEntry[] = [];
  await catalog.refresh(fixture([arena]));
  catalog.attach(harnesses);
  try {
    time += 86_399_999;
    expect(catalog.resolve(arena.id)).toBeDefined();
    time += 1;
    expect(catalog.resolve(arena.id)).toBeUndefined();
    expect(catalog.entry()?.available).toBe(false);
    await catalog.refresh(fixture([free], [free]));
    expect(catalog.resolve(free.id)).toBeDefined();
    expect(harnesses[0]?.models).toEqual([free.id]);
    await catalog.refresh({ env, fetchImpl: () => Promise.reject(new Error(env.GEOAISSR_AI_KEY)) });
    expect(catalog.resolve(free.id)).toBeUndefined();
    expect(harnesses[0]?.available).toBe(false);
    expect(JSON.stringify(harnesses)).not.toContain(env.GEOAISSR_AI_KEY);
  } finally {
    catalog.reset();
  }
  expect(catalog.entry()).toBeUndefined();
});

test('a late catalog response cannot override a newer denial or a reset', async () => {
  const catalog = createApiCatalog();
  const pending = catalog.refresh(fixture([arena]));
  await catalog.refresh({ env: { GEOAISSR_AI_BASE_URL: proxy } });
  await pending;
  expect(catalog.resolve(arena.id)).toBeUndefined();
  const another = catalog.refresh(fixture([arena]));
  catalog.reset();
  await another;
  expect(catalog.entry()).toBeUndefined();
});

test('malformed, redirected or unavailable sources never authorize a route', async () => {
  for (const reply of [
    () => Response.redirect('https://example.org/v1/models'),
    () => Response.json({ error: env.GEOAISSR_AI_KEY }),
    () => new Response(env.GEOAISSR_AI_KEY, { status: 429 }),
    () => new Response('{invalid JSON'),
  ]) {
    const result = await loadCatalog({
      env,
      fetchImpl: (url) =>
        Promise.resolve(
          url === `${proxy}/models` ? Response.json({ data: [arena, free] }) : reply(),
        ),
    });
    expect(result?.entry.available).toBe(false);
    expect(result?.connection).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain(env.GEOAISSR_AI_KEY);
  }
});

test('direct OpenRouter is not an Arena proxy and does not receive an extra enrichment request', async () => {
  const urls: string[] = [];
  const direct = await loadCatalog({
    env: { ...env, GEOAISSR_AI_BASE_URL: `${router}/` },
    fetchImpl: (url) => {
      urls.push(url);
      return Promise.resolve(Response.json({ data: [free, arena] }));
    },
  });
  expect(direct?.entry.models).toEqual([free.id]);
  expect(urls).toEqual([`${router}/models`]);
});

function scheduledCatalog() {
  let now = 0;
  let tick: () => Promise<void> = () => Promise.reject(new Error('Catalog is not attached'));
  let stopped = false;
  const catalog = createApiCatalog(
    () => now,
    (callback) => {
      tick = callback;
      return () => {
        stopped = true;
      };
    },
  );
  const rooms: HarnessCatalogEntry[] = [];
  return {
    catalog,
    rooms,
    stopped: () => stopped,
    advance(ms: number) {
      now += ms;
    },
    tick: () => tick(),
  };
}

test('failed loads retry after 1, 5 and then 15 minutes until recovery resets the schedule', async () => {
  const clock = scheduledCatalog();
  const { catalog, rooms } = clock;
  let calls = 0;
  let broken = true;
  await catalog.refresh({
    env: { ...env, GEOAISSR_AI_BASE_URL: router },
    fetchImpl: () => {
      calls++;
      return Promise.resolve(
        broken ? new Response(null, { status: 503 }) : Response.json({ data: [free] }),
      );
    },
  });
  catalog.attach(rooms);
  async function retry(minutes: number) {
    const before = calls;
    clock.advance(minutes * 60_000 - 1);
    await clock.tick();
    expect(calls).toBe(before);
    clock.advance(1);
    await clock.tick();
    expect(calls).toBe(before + 1);
  }
  for (const wait of [1, 5, 15]) {
    await retry(wait);
    expect(rooms[0]?.available).toBe(false);
    expect(catalog.resolve(free.id)).toBeUndefined();
  }
  broken = false;
  await retry(15);
  expect(rooms[0]?.models).toEqual([free.id]);
  expect(rooms[0]?.reason).toBeUndefined();
  expect(catalog.resolve(free.id)).toBeDefined();
  broken = true;
  await retry(24 * 60 - 1);
  expect(rooms[0]?.models).toEqual([]);
  expect(catalog.resolve(free.id)).toBeUndefined();
  await retry(1);
  catalog.reset();
});

test('idle expiry closes the lobby before refresh, skips overlapping ticks and ignores late success after reset', async () => {
  const clock = scheduledCatalog();
  const { catalog, rooms } = clock;
  const pending = Promise.withResolvers<Response>();
  let calls = 0;
  await catalog.refresh({
    env: { ...env, GEOAISSR_AI_BASE_URL: router },
    fetchImpl: () =>
      ++calls === 1 ? Promise.resolve(Response.json({ data: [free] })) : pending.promise,
  });
  catalog.attach(rooms);
  clock.advance(86_400_000);
  expect(rooms[0]?.available).toBe(false);
  expect(rooms[0]?.models).toEqual([]);
  const loading = clock.tick();
  await clock.tick();
  expect(calls).toBe(2);
  expect(catalog.resolve(free.id)).toBeUndefined();
  catalog.reset();
  expect(clock.stopped()).toBe(true);
  pending.resolve(Response.json({ data: [free] }));
  await loading;
  await clock.tick();
  expect(calls).toBe(2);
  expect(catalog.entry()).toBeUndefined();
  expect(rooms[0]?.available).toBe(false);
});

test('a wall-clock jump refreshes an idle shared entry without a reader', async () => {
  const clock = scheduledCatalog();
  const { catalog, rooms } = clock;
  let routes = [arena];
  await catalog.refresh({
    env,
    fetchImpl: (url) =>
      Promise.resolve(Response.json({ data: url === `${router}/models` ? [free] : routes })),
  });
  catalog.attach(rooms);
  routes = [free];
  clock.advance(2 * 86_400_000);
  await clock.tick();
  expect(rooms[0]?.models).toEqual([free.id]);
  expect(catalog.resolve(arena.id)).toBeUndefined();
  expect(catalog.resolve(free.id)).toBeDefined();
  catalog.reset();
});
