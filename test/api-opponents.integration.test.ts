import { expect, spyOn, test } from 'bun:test';
import * as crypto from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import type { BotSlotConfig } from '../shared/storage-schemas.ts';
import {
  apiCatalogEntry,
  refreshApiCatalog,
  resetApiCatalog,
} from '../server/bots/api-catalog/index.ts';
import { createBotToolApiServer } from '../server/bots/api.ts';
import { createBotRunner, type BotRunner } from '../server/bots/runner.ts';
import { renderVisionDigitsImage } from '../server/bots/vision-check.ts';
import type { EngineEvent } from '../server/engine/types.ts';
import { createThumbStore } from '../server/http/thumbs.ts';
import { createBotImageService } from '../server/images/bot-image-service.ts';
import { createFakeLocationService } from '../server/location.ts';
import { createServerLogger } from '../server/log.ts';
import { createRoomTools } from '../server/rooms/runtime-tools.ts';
import { createQuotaManager } from '../server/storage/quota.ts';

const key = 'fixture-provider-credential';
const model = 'fixture/native:free';
const digits = '7823';
const answer = { lat: 0, lng: 0, summary: digits, finding: 'I see the code.' };
const guess = { lat: 12, lng: 34, summary: 'I chose the coast.', finding: 'I see the sea.' };
const slot: BotSlotConfig = {
  id: 'b1',
  name: 'API',
  color: 'p-3',
  enabled: true,
  harness: 'api',
  model,
  effort: 'low',
  moveLimit: 2,
  imageSize: 256,
  budgetSec: 60,
  difficultyPreset: 'amateur',
  personalityPreset: 'neutral',
  personalityText: '',
};

async function configure(baseUrl: string) {
  const metadata = {
    id: model,
    architecture: { input_modalities: ['text', 'image'] },
    supported_parameters: ['tools'],
    pricing: { prompt: '0', completion: '0', image: '0', request: '0' },
  };
  await refreshApiCatalog({
    env: { GEOAISSR_AI_BASE_URL: baseUrl, GEOAISSR_AI_KEY: key },
    // Neither the proxy nor OpenRouter discovery may touch the network.
    fetchImpl: (url) =>
      Promise.resolve(
        Response.json({
          data: [url === `${baseUrl}/models` ? { id: model } : metadata],
        }),
      ),
  });
  const entry = apiCatalogEntry();
  expect(entry?.models).toEqual([model]);
  const checkId = entry?.apiModels?.[0]?.checkId;
  if (!checkId) throw new Error('Missing API check identity');
  return checkId;
}

function call(id: string, name: string, args: string) {
  return {
    role: 'assistant',
    content: null,
    tool_calls: [{ type: 'function', id, function: { name, arguments: args } }],
  };
}

const observe = call('initial', 'observe', '{}');
type Mode = 'native' | 'text' | 'malformed';

function reply(mode: Mode, turn: number, sawChallenge: boolean) {
  if (turn === 1 || (mode === 'native' && turn === 3)) return observe;
  const args = JSON.stringify(sawChallenge ? answer : guess);
  if (mode === 'text') return { role: 'assistant', content: `final_guess(${args}) ${key}` };
  return call(`submit-${turn}`, 'final_guess', mode === 'malformed' ? `${args}${key}` : args);
}

function provider(mode: Mode, challenge: string) {
  const requests: string[] = [];
  const headers: string[] = [];
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      if (req.method !== 'POST' || new URL(req.url).pathname !== '/v1/chat/completions') {
        return new Response(null, { status: 404 });
      }
      headers.push(JSON.stringify(Object.fromEntries(req.headers)));
      if (req.headers.get('authorization') !== `Bearer ${key}`) {
        return new Response(null, { status: 401 });
      }
      const body = await req.text();
      requests.push(body);
      const message = reply(mode, requests.length, body.includes(challenge));
      return Response.json({
        choices: [
          {
            index: 0,
            message,
            finish_reason: mode === 'text' && requests.length > 1 ? 'stop' : 'tool_calls',
          },
        ],
        usage: {
          prompt_tokens: 13,
          completion_tokens: 5,
          prompt_tokens_details: { cached_tokens: 2 },
          cost: mode === 'native' && requests.length > 2 ? 0 : 0.125,
        },
      });
    },
  });
  return { server, baseUrl: `http://127.0.0.1:${server.port}/v1`, requests, headers };
}

function roomToolServer(roomId: string, paths: string[]) {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(req): Promise<Response> {
      const url = new URL(req.url);
      paths.push(url.pathname);
      return room.botTools(req, url);
    },
  });
  const room = createRoomTools(roomId, server.port ?? 0);
  return {
    ...room.api,
    close() {
      room.api.close();
      void server.stop(true);
    },
  };
}

function harness(dir: string, roomId?: string) {
  const paths: string[] = [];
  const api = roomId ? roomToolServer(roomId, paths) : createBotToolApiServer();
  const tokens: string[] = [];
  const actions: { name: string; args: unknown }[] = [];
  const events: EngineEvent[] = [];
  const finished = Promise.withResolvers<undefined>();
  const locationService = createFakeLocationService();
  const probes: Record<string, unknown>[] = [];
  const runner = createBotRunner({
    logger: {
      ...createServerLogger(path.join(dir, 'logs')),
      log(event, data) {
        if (event === 'harness_usage' && data.scope === 'vision') probes.push(data);
      },
    },
    api: {
      ...api,
      registerBot(endpoint) {
        const token = api.registerBot({
          dispatch(name, args) {
            actions.push({ name, args });
            return endpoint.dispatch(name, args);
          },
        });
        tokens.push(token);
        return token;
      },
    },
    runDir: path.join(dir, 'run'),
    childrenFile: path.join(dir, 'children.json'),
    // Keep the real adapter, process monitor, HTTP bridge and queue. Fake only the world.
    fakeMode: false,
    locationService,
    imageService: createBotImageService({
      serverKey: null,
      fakeMode: true,
      thumbStore: createThumbStore(),
      quotaManager: createQuotaManager(path.join(dir, 'quota.json')),
    }),
    dispatch(event) {
      events.push(event);
      if (event.type === 'bot_finished') finished.resolve(undefined);
    },
  });
  return {
    runner,
    actions,
    paths,
    events,
    tokens,
    probes,
    locationService,
    finished: finished.promise,
  };
}

function vision(runner: BotRunner) {
  // Pin only the challenge generator. The provider must receive the rendered JPEG to identify it.
  const random = spyOn(
    crypto as unknown as { randomInt: (min: number, max: number) => number },
    'randomInt',
  ).mockReturnValue(Number(digits));
  try {
    return runner.runVisionCheck(slot);
  } finally {
    random.mockRestore();
  }
}

type Game = ReturnType<typeof harness>;

async function play(game: Game, apiCheckId: string, elapsedMs: number) {
  const target = await game.locationService.prepareRoundLocation({
    map: 'standard',
    region: 'world',
    excludeCountryIds: [],
  });
  const lastVisionCheck = {
    passed: true,
    elapsedMs,
    checkedAt: new Date().toISOString(),
    apiCheckId,
    model,
    effort: slot.effort,
    imageSize: slot.imageSize,
  };
  game.runner.startRoundBots({
    matchId: 'm1',
    gen: 1,
    roundNumber: 1,
    target,
    moveEnabled: true,
    bots: [{ ...slot, lastVisionCheck }],
  });
  game.runner.releaseObserve('m1', 1, 1);
  await game.finished;
  expect(game.events.find((e) => e.type === 'bot_finished')).toMatchObject({ aborted: false });
  expect(game.events.find((e) => e.type === 'bot_guess_recorded')).toMatchObject({
    finalized: true,
    guess: { lat: guess.lat, lng: guess.lng, summary: guess.summary },
  });
  expect(game.events.find((e) => e.type === 'bot_accounting')).toMatchObject({
    accounting: {
      tokenUsage: { inputTokens: 26, outputTokens: 10, cachedInputTokens: 4, totalTokens: 36 },
      costUsd: 0,
    },
  });
}

const request = z.object({
  model: z.literal(model),
  tools: z.array(
    z.object({ type: z.literal('function'), function: z.object({ name: z.string() }) }),
  ),
  messages: z.array(z.unknown()),
});
const frames = z.object({
  role: z.literal('user'),
  content: z.array(
    z.object({ type: z.literal('image_url'), image_url: z.object({ url: z.string() }) }),
  ),
});

function assertExchange(bodies: string[], challenge?: string) {
  const names = challenge ? ['observe', 'final_guess'] : ['observe', 'look', 'move', 'final_guess'];
  const [first = '', second = ''] = bodies;
  expect(first.includes('base64,')).toBe(false);
  expect(request.parse(JSON.parse(first)).tools.map((tool) => tool.function.name)).toEqual(names);
  const { messages } = request.parse(JSON.parse(second));
  expect(messages.at(-3)).toMatchObject(observe);
  const result = z
    .object({ role: z.literal('tool'), tool_call_id: z.string(), content: z.string().min(1) })
    .parse(messages.at(-2));
  expect(result.tool_call_id).toBe('initial');
  const text = JSON.stringify(messages.slice(0, -1));
  expect(text.includes('base64,')).toBe(false);
  const images = frames.parse(messages.at(-1)).content;
  expect(images).toHaveLength(challenge ? 1 : 4);
  for (const {
    image_url: { url },
  } of images) {
    expect(url.startsWith('data:image/jpeg;base64,/9j/')).toBe(true);
    expect(text.includes(url.split(',')[1] ?? '')).toBe(false);
  }
  if (challenge) {
    expect(text.includes(digits)).toBe(false);
    expect(images[0]?.image_url.url === challenge).toBe(true);
  }
}

function assertIsolation(game: Game, mock: ReturnType<typeof provider>, result: unknown) {
  const exposed = JSON.stringify([apiCatalogEntry(), result, game.events, game.actions]);
  const bodies = mock.requests.join('\n');
  for (const privateValue of [mock.baseUrl, key, game.runner.getApiBaseUrl(), ...game.tokens]) {
    expect(exposed.includes(privateValue)).toBe(false);
    expect(bodies.includes(privateValue)).toBe(false);
  }
  for (const token of game.tokens) expect(mock.headers.join('\n').includes(token)).toBe(false);
}

async function exercise(mode: Mode, roomId?: string) {
  const jpeg = await renderVisionDigitsImage(digits, slot.imageSize);
  const challenge = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-api-opponent-'));
  const mock = provider(mode, challenge);
  const game = harness(dir, roomId);
  try {
    const checkId = await configure(mock.baseUrl);
    const result = await vision(game.runner);
    expect(result.passed).toBe(mode === 'native');
    expect(mock.requests.length).toBeGreaterThanOrEqual(2);
    const turns = mock.requests.length;
    expect(game.probes).toEqual([
      {
        scope: 'vision',
        harness: 'api',
        slotId: slot.id,
        model,
        passed: result.passed,
        tokenUsage: {
          inputTokens: 13 * turns,
          outputTokens: 5 * turns,
          cachedInputTokens: 2 * turns,
          totalTokens: 18 * turns,
        },
        costUsd: 0.125 * turns,
      },
    ]);
    expect(game.events.some((e) => e.type === 'bot_accounting')).toBe(false);
    assertExchange(mock.requests, challenge);
    if (mode === 'native') {
      expect(mock.requests).toHaveLength(2);
      await play(game, checkId, result.elapsedMs);
      expect(mock.requests).toHaveLength(4);
      assertExchange(mock.requests.slice(2));
      expect(game.actions.map((action) => action.name)).toEqual([
        'observe',
        'final_guess',
        'observe',
        'final_guess',
      ]);
      if (roomId) {
        expect(game.paths).toEqual(
          game.actions.map(({ name }) => `/api/rooms/${roomId}/tool/${name}`),
        );
      }
      expect(new Set(game.tokens).size).toBe(2);
    } else {
      expect(game.actions.map((action) => action.name)).toEqual(['observe']);
      expect(game.tokens).toHaveLength(1);
    }
    expect(game.probes).toHaveLength(1);
    assertIsolation(game, mock, result);
  } finally {
    await game.runner.close();
    await mock.server.stop(true);
    resetApiCatalog();
    rmSync(dir, { recursive: true, force: true });
  }
}

test('API subprocess passes JPEG vision, then submits a native round guess and actual usage', () =>
  exercise('native'));
test('API subprocess routes JPEG vision and native round tools to the selected room', () =>
  exercise('native', crypto.randomUUID()));
test('API vision rejects a correct answer sent as text instead of a tool call', () =>
  exercise('text'));
test('API vision rejects a correct answer inside malformed native arguments', () =>
  exercise('malformed'));
