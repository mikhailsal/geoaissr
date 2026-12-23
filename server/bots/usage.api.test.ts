import { expect, test } from 'bun:test';
import { createUsageParser } from './usage.ts';

const turn = { type: 'api_usage', inputTokens: 10, outputTokens: 3, cachedInputTokens: 8 };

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
