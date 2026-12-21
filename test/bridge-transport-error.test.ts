import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'bun:test';
import { createBotToolQueue } from '../server/bots/queue.ts';
import { ERROR_CODES } from '../server/errors.ts';
import { BRIDGE_UNREACHABLE_CODE, transportErrorResult } from '../bot-tools/transport-error.ts';
import { connectBridgeMcp } from './fake-harness.ts';

// protects=bots get a recovery line and a stable code on transport failure; fails_when=raw exception text or no code reaches the model; no_claim=how each CLI shows isError.
test('transport error result carries the recovery line and a registered code', () => {
  const res = transportErrorResult('observe');
  expect(res.isError).toBe(true);
  const text = res.content[0]?.text ?? '';
  expect(text).toContain('Повторите вызов один раз');
  expect(text).toContain('final_guess');
  expect(text).toContain(`[${BRIDGE_UNREACHABLE_CODE}]`);
  expect(ERROR_CODES).toContain(BRIDGE_UNREACHABLE_CODE);
});

// Value: protects=a lost reply to a paid call does not invite a repeat that the server would charge again; fails_when=look or move are told to repeat the call; why_new=the line was the same for every tool; seam=none; no_claim=whether the caller keeps its ID.
test('a paid call is not told to repeat itself after a transport failure', () => {
  for (const tool of ['look', 'move']) {
    const text = transportErrorResult(tool).content[0]?.text ?? '';
    expect(text).not.toContain('Повторите вызов');
    expect(text).toContain('не повторяйте');
    expect(text).toContain('final_guess');
    expect(text).toContain(`[${BRIDGE_UNREACHABLE_CODE}]`);
  }
});

// Value: protects=the eyes of a Detective are never told to call a tool they do not have; fails_when=the recovery line of the eyes names final_guess; why_new=the line was written for the camera bot only; seam=none; no_claim=what a model does after the line.
test('the recovery line names only tools the role has', () => {
  for (const tool of ['observe', 'look', 'move', 'report', 'next_request', 'answer']) {
    const text = transportErrorResult(tool, 'eyes').content[0]?.text ?? '';
    expect(text).not.toContain('final_guess');
    expect(text).toContain(`[${BRIDGE_UNREACHABLE_CODE}]`);
  }
  expect(transportErrorResult('look', 'eyes').content[0]?.text).toContain('не повторяйте');
  expect(transportErrorResult('answer', 'eyes').content[0]?.text).toContain(
    'Повторите вызов один раз',
  );
  // The brain ends the round itself, like the camera bot.
  expect(transportErrorResult('ask', 'brain').content[0]?.text).toContain('final_guess');
});

// protects=the real bridge turns a dead server into the coded recovery result; fails_when=fetch errors escape as raw text or crash the bridge; no_claim=timeouts (deferred to Stage 2).
test('the bridge answers with the coded transport error when the server is down', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-bridge-down-'));
  try {
    const conn = await connectBridgeMcp({
      apiUrl: 'http://127.0.0.1:9',
      botToken: 'dead-token',
      workDir: dir,
    });
    try {
      const res = await conn.callTool('observe', {});
      expect(res.isError).toBe(true);
      expect(res.content.map((c) => c.text ?? '').join('')).toContain(BRIDGE_UNREACHABLE_CODE);
    } finally {
      await conn.close().catch(() => undefined);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 15_000);

// Drop the HTTP body only after the queue has charged the turn. No automatic second POST.
test('a new MCP request can recover a lost move reply by its original ID', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-bridge-replay-'));
  const queue = createBotToolQueue({
    moveLimit: 2,
    moveEnabled: true,
    handlers: {
      waitObserveRelease: () => Promise.resolve(),
      executeObserve: () => Promise.resolve({ text: 'observe' }),
      executeLook: () => Promise.resolve({ text: 'look' }),
      executeMove: () =>
        Promise.resolve({
          text: 'moved',
          images: [{ name: 'move.jpg', base64: 'YWJj', mimeType: 'image/jpeg' }],
        }),
      onGuess: () => {},
      onTurnsChanged: () => {},
      getRemainingTimeSec: () => 30,
    },
  });
  let posts = 0;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const result = await queue.dispatch('move', await req.json());
      posts++;
      return posts === 1 ? new Response('{') : Response.json(result);
    },
  });
  try {
    const conn = await connectBridgeMcp({
      apiUrl: server.url.origin,
      botToken: 'test',
      workDir: dir,
    });
    try {
      const { tools } = await conn.client.listTools();
      for (const name of ['look', 'move']) {
        const tool = tools.find((t) => t.name === name);
        expect(tool?.inputSchema.required).toContain('operation_id');
        expect((await conn.callTool(name, { heading: 0 })).isError).toBe(true);
      }
      expect(posts).toBe(0);
      const args = { heading: 0, operation_id: 'drive' };
      const lost = await conn.callTool('move', args);
      expect(lost.content[0]?.text).toContain(BRIDGE_UNREACHABLE_CODE);
      expect(posts).toBe(1);
      expect(queue.getTurnsUsed()).toBe(1);
      const recovered = await conn.callTool('move', args);
      expect(recovered.content[0]?.text).toContain('moved');
      expect(recovered.content[1]?.data).toBe('YWJj');
      expect(posts).toBe(2);
      expect(queue.getTurnsUsed()).toBe(1);
    } finally {
      await conn.close().catch(() => undefined);
    }
  } finally {
    await server.stop(true);
    rmSync(dir, { recursive: true, force: true });
  }
});
