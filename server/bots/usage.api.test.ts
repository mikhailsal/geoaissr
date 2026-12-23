import { expect, test } from 'bun:test';
import { apiUsage, complete } from './api-client/provider.ts';
import { createUsageParser } from './usage.ts';

const turn = { type: 'api_usage' as const, inputTokens: 10, outputTokens: 3, cachedInputTokens: 8 };

test('API counts cached input once and aggregates split usage and cost across JSONL turns', () => {
  const usage = createUsageParser('api');
  const first = JSON.stringify({ ...turn, costUsd: 0.25 });
  const last = JSON.stringify({ ...turn, costUsd: 0.5, prompt: 'private' });
  usage.push(first.slice(0, 12));
  usage.push(first.slice(12) + '\r\n' + last);
  expect(usage.finish()).toEqual({
    inputTokens: 20,
    outputTokens: 6,
    cachedInputTokens: 16,
    totalTokens: 26,
  });
  expect(usage.getCostUsd()).toBe(0.75);
  expect(usage.getDiagnostics()).toMatchObject({ status: 'reported', terminalRecordCount: 2 });
  expect(JSON.stringify(usage.getDiagnostics())).not.toContain('private');
});

test('API distinguishes free replies from missing, corrupt or partial cost', () => {
  for (const costUsd of [undefined, null, -1, '0', 0]) {
    const usage = createUsageParser('api');
    usage.push(JSON.stringify({ ...turn, costUsd }) + '\n');
    usage.push(JSON.stringify({ ...turn, costUsd: 0 }) + '\n');
    expect(usage.finish()?.totalTokens).toBe(26);
    expect(usage.getCostUsd()).toBe(costUsd === 0 ? 0 : undefined);
  }
});

test('malformed API counters and truncated records never yield a partial bill', () => {
  const valid = JSON.stringify({ ...turn, costUsd: 0.125 });
  for (const line of [
    JSON.stringify({ ...turn, cachedInputTokens: 11 }),
    JSON.stringify({ ...turn, inputTokens: Number.MAX_SAFE_INTEGER }),
    JSON.stringify({ ...turn, outputTokens: 0.5 }),
    valid.slice(0, -2),
    valid.slice(0, 4),
    '{}',
    `{"type":"api_usage","unused":"${'x'.repeat(270000)}"}`,
  ]) {
    const usage = createUsageParser('api');
    usage.push(`${valid}\n${line}`);
    expect(usage.finish()).toBeUndefined();
    expect(usage.getCostUsd()).toBeUndefined();
  }
});

test('missing provider usage never turns into reported zero or a partial round total', () => {
  for (const missing of [undefined, null, 'private', {}, []]) {
    const row = apiUsage(missing);
    expect(row).toEqual({ type: 'api_usage' });
    const parser = createUsageParser('api');
    parser.push(JSON.stringify(row) + '\n');
    parser.push(JSON.stringify({ ...turn, costUsd: 0 }));
    expect(parser.finish()).toBeUndefined();
    expect(parser.getDiagnostics().status).toBe('invalid');
    expect(parser.getCostUsd()).toBeUndefined();
  }
});

test('missing and null provider cache details both count as zero cached tokens', () => {
  const counts = { prompt_tokens: 10, completion_tokens: 3, cost: 0.25 };
  for (const details of [
    {},
    { prompt_tokens_details: null },
    { prompt_tokens_details: {} },
    { prompt_tokens_details: { cached_tokens: null } },
  ]) {
    expect(apiUsage({ ...counts, ...details })).toEqual({
      ...turn,
      cachedInputTokens: 0,
      costUsd: 0.25,
    });
  }
});

test('incomplete or malformed provider counters invalidate tokens but preserve a complete bill', () => {
  const counts = { prompt_tokens: 3, completion_tokens: 2 };
  for (const partial of [
    { prompt_tokens: 3 },
    { completion_tokens: 2 },
    { ...counts, prompt_tokens: -1 },
    { ...counts, completion_tokens: 'private' },
    { ...counts, completion_tokens: 0.5 },
    { ...counts, prompt_tokens_details: 'private' },
    { ...counts, prompt_tokens_details: { cached_tokens: 4 } },
    { ...counts, prompt_tokens_details: { cached_tokens: 'private' } },
  ]) {
    const parser = createUsageParser('api');
    const row = apiUsage({ ...partial, cost: 0.25 });
    expect(JSON.stringify(row)).not.toContain('private');
    parser.push(JSON.stringify({ ...turn, costUsd: 0.5 }) + '\n');
    parser.push(JSON.stringify(row));
    expect(parser.finish()).toBeUndefined();
    expect(parser.getCostUsd()).toBe(0.75);
  }
});

test('explicit zero counters and cost survive independently of missing fields', () => {
  const counts = { prompt_tokens: 0, completion_tokens: 0 };
  for (const cost of [0, undefined, -1, '0']) {
    const parser = createUsageParser('api');
    parser.push(JSON.stringify(apiUsage({ ...counts, cost })));
    expect(parser.finish()).toEqual({
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
      totalTokens: 0,
    });
    expect(parser.getCostUsd()).toBe(cost === 0 ? 0 : undefined);
  }
  const parser = createUsageParser('api');
  parser.push(JSON.stringify(apiUsage({ cost: 0 })));
  expect(parser.finish()).toBeUndefined();
  expect(parser.getCostUsd()).toBe(0);
});

const start = JSON.stringify({ type: 'api_usage_start' });
const billed = JSON.stringify({ ...turn, costUsd: 0.25 });

test('a child killed during a request leaves no partial bill or token total', () => {
  for (const tail of [start, `${start}\n`, `${start}\n${start}\n${billed}`]) {
    const parser = createUsageParser('api');
    parser.push(`${start}\n${billed}\n${tail}`);
    expect(parser.finish()).toBeUndefined();
    expect(parser.getCostUsd()).toBeUndefined();
    expect(parser.getDiagnostics().status).toBe('truncated');
  }
});

async function failedCompletion(reply: () => Response | Promise<Response>, timeoutMs = 2000) {
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: reply });
  const parser = createUsageParser('api');
  parser.push(`${start}\n${billed}\n`);
  const report = Object.assign(
    (row: unknown) => {
      parser.push(`${JSON.stringify(row)}\n`);
    },
    {
      start: () => {
        parser.push(`${start}\n`);
      },
    },
  );
  const config = {
    baseUrl: `http://127.0.0.1:${server.port ?? 0}/v1`,
    key: 'test',
    model: 'test',
    apiUrl: 'http://127.0.0.1:1',
    botToken: 'test',
    prompt: 'test',
    moveEnabled: false,
    nmpz: false,
    vision: false,
  };
  try {
    const failure = await complete(config, '{}', report, timeoutMs).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(Error);
    return parser;
  } finally {
    await server.stop(true);
  }
}

test('unreadable and timed-out provider replies invalidate earlier totals', async () => {
  const unreadable = await failedCompletion(() => new Response('not JSON'));
  const timeout = await failedCompletion(async () => {
    await Bun.sleep(100);
    return Response.json({ choices: [] });
  }, 10);
  for (const parser of [unreadable, timeout]) {
    expect(parser.finish()).toBeUndefined();
    expect(parser.getDiagnostics().status).toBe('truncated');
    expect(parser.getCostUsd()).toBeUndefined();
  }
});

test('malformed choices fail after valid usage and cost have reached the parser', async () => {
  const parser = await failedCompletion(() =>
    Response.json({
      choices: [null],
      usage: { prompt_tokens: 4, completion_tokens: 1, cost: 0.5 },
    }),
  );
  expect(parser.finish()?.totalTokens).toBe(18);
  expect(parser.getCostUsd()).toBe(0.75);
  expect(parser.getDiagnostics()).toMatchObject({ status: 'reported', terminalRecordCount: 2 });
});
