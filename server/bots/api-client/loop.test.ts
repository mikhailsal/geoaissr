import { expect, test } from 'bun:test';
import sharp from 'sharp';
import { createBotToolApiServer, type BotToolEndpoint } from '../api.ts';
import { createBotToolQueue, type ToolResponsePayload } from '../queue.ts';
import { runClient } from './loop.ts';
import type { Launch } from './transport.ts';

const providerKey = crypto.randomUUID();
const point = { lat: 39, lng: 12 };
const step = {
  operation_id: 'turn-1',
  heading: 90,
  finding: 'Cyrillic lettering',
  current_guess: point,
  hypothesis: 'I will check the sign',
};
const final = { ...point, summary: 'I recognized the city', finding: 'I saw the name' };

function call(id: string, name: string, args: unknown = {}) {
  return { id, type: 'function', function: { name, arguments: JSON.stringify(args) } };
}

function answer(...calls: ReturnType<typeof call>[]) {
  return Response.json({ choices: [{ message: { role: 'assistant', tool_calls: calls } }] });
}

function observe() {
  return answer(call('first', 'observe'));
}
function finish() {
  return answer(call('last', 'final_guess', final));
}

async function frame(r: number) {
  const buf = await sharp({
    create: { width: 8, height: 8, channels: 3, background: { r, g: 0, b: 0 } },
  })
    .jpeg()
    .toBuffer();
  return { name: 'host-only.jpg', mimeType: 'image/jpeg', base64: buf.toString('base64') };
}

interface Body {
  messages: {
    role: string;
    content: unknown;
    tool_calls?: ReturnType<typeof call>[];
    tool_call_id?: string;
  }[];
  tools: { function: { name: string } }[];
  model: string;
  max_tokens: number;
}
interface Fixture {
  requests: { path: string; auth: string | null; body: Body }[];
  config: Launch;
  calls: string[];
  rows: unknown[];
  run: (options?: Parameters<typeof runClient>[2]) => Promise<void>;
}

async function scripted(
  script: (Response | (() => Promise<Response>))[],
  action: (fixture: Fixture) => Promise<void>,
  endpoint?: BotToolEndpoint,
) {
  const image = await frame(30);
  const api = createBotToolApiServer();
  const calls: string[] = [];
  const botToken = api.registerBot({
    dispatch(name, args) {
      calls.push(name);
      if (endpoint) return endpoint.dispatch(name, args);
      return Promise.resolve({ text: 'Accepted', images: name === 'final_guess' ? [] : [image] });
    },
  });
  const requests: Fixture['requests'] = [];
  const provider = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const body = (await request.json()) as Body;
      const auth = request.headers.get('authorization');
      requests.push({
        auth,
        path: new URL(request.url).pathname,
        body,
      });
      const entry = script.shift();
      return typeof entry === 'function' ? entry() : (entry ?? new Response(null, { status: 500 }));
    },
  });
  const config = {
    baseUrl: `http://127.0.0.1:${provider.port ?? 0}/v1`,
    key: providerKey,
    model: 'vision+arena',
    apiUrl: api.baseUrl,
    botToken,
    prompt: 'Open the panorama',
    moveEnabled: true,
    nmpz: false,
    vision: false,
  };
  const rows: unknown[] = [];
  try {
    await action({
      requests,
      config,
      calls,
      rows,
      run: (options) => runClient(config, (row) => rows.push(row), options),
    });
  } finally {
    api.close();
    await provider.stop(true);
  }
}

function queue(
  opening: ToolResponsePayload,
  next: ToolResponsePayload,
  seconds = () => 60,
  move = next,
) {
  const guesses: boolean[] = [];
  const points: (typeof point)[] = [];
  const audits: unknown[] = [];
  const session = createBotToolQueue({
    onDispatch: (audit) => audits.push(audit),
    moveLimit: 12,
    moveEnabled: true,
    requireCompleteReasoning: true,
    handlers: {
      waitObserveRelease: () => Promise.resolve(),
      executeObserve: () => Promise.resolve(opening),
      executeLook: () => Promise.resolve(next),
      executeMove: () => Promise.resolve(move),
      onGuess: ({ lat, lng }, finalized) => {
        guesses.push(finalized);
        points.push({ lat, lng });
      },
      onTurnsChanged: () => undefined,
      getRemainingTimeSec: seconds,
    },
  });
  return { guesses, points, session, audits };
}

function imagesMessage(images: { base64: string }[]) {
  return {
    role: 'user',
    content: images.map(({ base64 }) => ({
      type: 'image_url',
      image_url: { url: `data:image/jpeg;base64,${base64}` },
    })),
  };
}

test('mixed frame history keeps the finding and replaces all four stale pixels with the latest JPEG', async () => {
  const opening = await Promise.all([0, 40, 80, 120].map(frame));
  const next = [await frame(200)];
  const { guesses, session } = queue(
    { text: 'Opening', images: opening },
    { text: 'Sign', images: next },
  );
  const look = call('look-1', 'look', step);
  const script = [
    observe(),
    answer(look),
    answer(call('checkpoint', 'final_guess', point)),
    finish(),
    finish(),
  ];
  await scripted(
    script,
    async ({ run, calls, config, requests }) => {
      await run();
      expect(calls).toEqual(['observe', 'look', 'final_guess', 'final_guess']);
      expect(guesses).toEqual([false, false, true]);
      expect(session.getTurnsUsed()).toBe(1);
      expect(requests).toHaveLength(4);
      for (const { body, auth, path } of requests) {
        expect(path).toBe('/v1/chat/completions');
        expect(auth).toBe(`Bearer ${providerKey}`);
        expect(body.model).toBe('vision+arena');
        expect(body.tools.map((t) => t.function.name)).toEqual([
          'observe',
          'look',
          'move',
          'final_guess',
        ]);
        const json = JSON.stringify(body);
        for (const secret of [
          config.botToken,
          config.key,
          config.apiUrl,
          config.baseUrl,
          'host-only.jpg',
        ]) {
          expect(json).not.toContain(secret);
        }
      }
      expect(requests[0]?.body.messages).toEqual([{ role: 'user', content: config.prompt }]);
      expect(requests[1]?.body.messages.slice(1)).toEqual([
        { role: 'assistant', content: null, tool_calls: [call('first', 'observe')] },
        { role: 'tool', tool_call_id: 'first', content: 'Opening\nTime left: 60 s.' },
        imagesMessage(opening),
      ]);
      expect(requests[2]?.body.messages.slice(-3)).toEqual([
        { role: 'assistant', content: null, tool_calls: [look] },
        { role: 'tool', tool_call_id: 'look-1', content: 'Sign\nTime left: 60 s.' },
        imagesMessage(next),
      ]);
      for (const { body } of requests.slice(2)) {
        expect(JSON.stringify(body)).toContain(step.finding);
        for (const image of opening) expect(JSON.stringify(body)).not.toContain(image.base64);
      }
      expect(requests[3]?.body.messages.at(-1)?.content).toContain('GEO_BOT_JOURNAL_FIELD_MISSING');
    },
    session,
  );
});

test('empty observe and recycled provider IDs keep matched history without double charging a replay', async () => {
  const image = await frame(20);
  const { session } = queue(
    { text: 'Opening', images: [image] },
    { text: 'Frame', images: [image] },
  );
  const opening = call('call_1', 'observe');
  opening.function.arguments = '';
  const look = call('call_1', 'look', step);
  const script = [
    answer(opening),
    answer(look),
    answer(look),
    answer(call('call_1', 'look', { ...step, operation_id: 'turn-2', heading: 180 })),
    answer(call('call_1', 'final_guess', final)),
  ];
  await scripted(
    script,
    async ({ run, requests, calls }) => {
      await run();
      expect(calls).toEqual(['observe', 'look', 'look', 'look', 'final_guess']);
      expect(session.getTurnsUsed()).toBe(2);
      const history = requests.at(-1)?.body.messages ?? [];
      const assistantCalls = history.flatMap((message) => message.tool_calls ?? []);
      expect(assistantCalls[0]).toEqual(call('call_1', 'observe'));
      const ids = assistantCalls.map(({ id }) => id);
      expect(ids).toHaveLength(4);
      expect(new Set(ids).size).toBe(4);
      expect(
        history.filter((message) => message.role === 'tool').map((message) => message.tool_call_id),
      ).toEqual(ids);
    },
    session,
  );
});

test('invalid calls recover without executing a batch, a blind final, unknown names or bad paid IDs', async () => {
  const badJson = call('broken', 'look');
  badJson.function.arguments = '{';
  const script = [
    answer(call('blind', 'final_guess', final)),
    answer(call('a', 'observe'), call('b', 'observe')),
    observe(),
    answer(call('again', 'observe')),
    answer(badJson),
    answer(call('valid', 'look', step)),
    answer(call('wrong', '../move')),
    answer(call('missing', 'move', { heading: 90 })),
    finish(),
  ];
  await scripted(script, async ({ run, requests, calls }) => {
    await run();
    expect(calls).toEqual(['observe', 'look', 'final_guess']);
    expect(requests.at(-1)?.body.messages.at(-1)?.content).toContain('operation_id');
  });
});

test('vision exposes only observe and final_guess; assistant prose and empty completions cannot submit', async () => {
  const prose = { role: 'assistant', content: JSON.stringify(call('fake', 'final_guess', final)) };
  await scripted(
    [
      observe(),
      Response.json({ choices: [{ message: prose }] }),
      Response.json({ choices: [] }),
      answer(call('look', 'look', step)),
      finish(),
    ],
    async ({ config, run, calls, requests }) => {
      config.vision = true;
      expect(await failure(run())).toContain('valid tool call');
      expect(calls).toEqual(['observe']);
      expect(requests).toHaveLength(4);
      expect(requests[1]?.body.tools.map((t) => t.function.name)).toEqual([
        'observe',
        'final_guess',
      ]);
      expect(JSON.stringify(requests)).not.toContain(prose.content);
    },
  );
});

async function failure(promise: Promise<void>) {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Error) return error.message;
    throw error;
  }
  throw new Error('Expected the API client to fail');
}

test('provider echoes never reach dispatch, the journal, audit logs or client diagnostics', async () => {
  const image = await frame(0);
  for (const field of ['key', 'baseUrl', 'apiUrl', 'botToken'] as const) {
    const { session, guesses, audits } = queue({ text: 'Opening', images: [image] }, { text: '' });
    const script: Parameters<typeof scripted>[0] = [observe()];
    await scripted(
      script,
      async ({ run, config, requests, calls, rows }) => {
        const secret = config[field];
        script.push(() => {
          const echo = field === 'key' ? requests.at(-1)?.auth : secret;
          const guess = call('last', 'final_guess', { ...final, summary: `Answer: ${echo ?? ''}` });
          // The wire JSON need not contain a literal copy of the credential.
          guess.function.arguments = guess.function.arguments.replace(
            secret,
            Array.from(secret)
              .map((char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)
              .join(''),
          );
          return Promise.resolve(answer(guess));
        });
        const error = await failure(run());
        expect(error).toBe('The AI service is unavailable or returned an invalid response.');
        expect(calls).toEqual(['observe']);
        expect(guesses).toEqual([]);
        expect(audits).toHaveLength(1);
        expect(JSON.stringify({ audits, rows, error })).not.toContain(secret);
      },
      session,
    );
  }
});

test('a short local credential in a decoded summary never reaches the game', async () => {
  const guess = call('last', 'final_guess', { ...final, summary: 'Answer: k7x9p.' });
  guess.function.arguments = guess.function.arguments.replace('k7x9p', 'k7\\u00789p');
  await scripted([observe(), answer(guess)], async ({ config, run, calls }) => {
    config.key = 'k7x9p';
    expect(await failure(run())).toBe(
      'The AI service is unavailable or returned an invalid response.',
    );
    expect(calls).toEqual(['observe']);
  });
});

test('a short local credential does not match ordinary argument substrings', async () => {
  await scripted([observe(), finish()], async ({ config, run, calls }) => {
    config.key = 'in';
    await run();
    expect(calls).toEqual(['observe', 'final_guess']);
  });
});

test('NMPZ does not relay a movement call and honors the configured free wire model verbatim', async () => {
  await scripted(
    [observe(), answer(call('wrong', 'move', step)), finish()],
    async ({ config, run, calls, requests }) => {
      config.nmpz = true;
      config.model = 'sample/test:free';
      await run();
      expect(calls).toEqual(['observe', 'final_guess']);
      expect(requests[0]?.body.model).toBe(config.model);
      expect(requests[0]?.body.tools.map((t) => t.function.name)).toEqual([
        'observe',
        'final_guess',
      ]);
    },
  );
});

test('history trims only complete exchanges and never accumulates images', async () => {
  const turns = Array.from({ length: 10 }, (_, i) =>
    answer(call(`id-${i}`, 'look', { ...step, operation_id: `op-${i}` })),
  );
  await scripted([observe(), ...turns, finish()], async ({ run, requests }) => {
    await run();
    expect(requests).toHaveLength(12);
    for (const { body } of requests.slice(1)) {
      const history = body.messages.slice(1, -1);
      expect(history.length).toBeLessThanOrEqual(12);
      expect(history.map((m) => m.role)).toEqual(
        Array.from({ length: history.length / 2 }, () => ['assistant', 'tool']).flat(),
      );
      expect(JSON.stringify(body).match(/data:image\/jpeg;base64,/g)).toHaveLength(1);
      expect(Buffer.byteLength(JSON.stringify(body))).toBeLessThan(128 * 1024);
    }
    expect(JSON.stringify(requests.at(-1)?.body)).not.toContain('id-0');
  });
});

test('limits cap malformed and valid exchanges and reject oversized context before transmission', async () => {
  const { session, guesses, points } = queue(
    { text: 'Start', images: [await frame(0)] },
    { text: '' },
  );
  await scripted(
    [observe(), answer(call('paid', 'move', step)), finish()],
    async ({ config, requests, calls, run }) => {
      const prompt = config.prompt;
      config.prompt = 'é'.repeat(100000);
      expect(await failure(run())).toContain('context limit');
      expect(requests).toHaveLength(0);
      config.prompt = prompt;
      expect(await failure(run({ turns: 2 }))).toContain('round limit');
      expect(requests).toHaveLength(2);
      expect(calls).toEqual(['observe', 'final_guess']);
      expect(session.getTurnsUsed()).toBe(0);
      expect(guesses).toEqual([false]);
      expect(points).toEqual([point]);
    },
    session,
  );
});

test('length stops discard truncated and apparently valid calls, requesting a shorter reply within the same cap', async () => {
  const cut = call('cut', 'look', step);
  cut.function.arguments = cut.function.arguments.slice(0, -1);
  const replies = [cut, call('partial', 'final_guess', final)].map((tool) =>
    Response.json({
      choices: [{ finish_reason: 'length', message: { role: 'assistant', tool_calls: [tool] } }],
      usage: { prompt_tokens: 12, completion_tokens: 1024 },
    }),
  );
  await scripted([observe(), ...replies, finish()], async ({ run, requests, calls, rows }) => {
    await run();
    expect(calls).toEqual(['observe', 'final_guess']);
    expect(requests).toHaveLength(4);
    for (const { body } of requests.slice(2)) {
      expect(body.max_tokens).toBe(1024);
      expect(body.messages.at(-1)?.content).toContain('Shorten');
      expect(JSON.stringify(body.messages)).not.toContain(step.operation_id);
    }
    expect(rows.slice(1, 3)).toEqual([
      expect.objectContaining({ outputTokens: 1024 }),
      expect.objectContaining({ outputTokens: 1024 }),
    ]);
  });
});

function limited(wait = '0') {
  return new Response('not for logs', { status: 429, headers: { 'Retry-After': wait } });
}

test('429 retries once; provider counters are sanitized even on a malformed call and explicit zero cost survives', async () => {
  const usage = {
    prompt_tokens: 15,
    completion_tokens: 6,
    prompt_tokens_details: { cached_tokens: 8 },
    cost: 0,
    secret: 'private',
  };
  const malformed = Response.json({ choices: [], usage });
  const ok = Response.json({
    choices: [{ message: { role: 'assistant', tool_calls: [call('o', 'observe')] } }],
    usage: { ...usage, cost: 0.01 },
  });
  await scripted([limited(), malformed, ok, finish()], async ({ run, requests, rows }) => {
    await run();
    expect(requests[0]).toEqual(requests[1]);
    const row = { type: 'api_usage', inputTokens: 15, outputTokens: 6, cachedInputTokens: 8 };
    expect(rows).toEqual([
      { ...row, costUsd: 0 },
      { ...row, costUsd: 0.01 },
      { type: 'api_usage' },
    ]);
  });
});

test('persistent 429 and long Retry-After are terminal, without forwarding response bodies', async () => {
  for (const failures of [[limited('9999')], [limited(), limited()]]) {
    const count = failures.length;
    await scripted([...failures, observe()], async ({ run, requests }) => {
      const message = await failure(run());
      expect(message).toContain('429');
      expect(message).not.toContain('not for logs');
      expect(requests).toHaveLength(count);
    });
  }
});

test('provider timeout aborts without a replay', async () => {
  await scripted(
    [
      async () => {
        await Bun.sleep(200);
        return observe();
      },
    ],
    async ({ run, requests, calls }) => {
      expect(await failure(run({ requestMs: 20 }))).toContain('respond in time');
      expect(requests.length).toBeLessThanOrEqual(1);
      expect(calls).toEqual([]);
    },
  );
});

test('a timeout on a paid action does not trigger another action or another model request', async () => {
  const image = await frame(50);
  await scripted(
    [observe(), answer(call('paid', 'look', step)), finish()],
    async ({ run, requests, calls }) => {
      expect(await failure(run({ toolMs: 150 }))).toContain('GEO_BOT_BRIDGE_UNREACHABLE');
      expect(calls).toEqual(['observe', 'look']);
      expect(requests).toHaveLength(2);
    },
    {
      async dispatch(name) {
        if (name === 'look') await Bun.sleep(500);
        return { text: 'Frame', images: [image] };
      },
    },
  );
});

test('a checkpoint remains saved after an upstream failure, and provider diagnostics stay private', async () => {
  const { session, guesses } = queue({ text: 'Start', images: [await frame(0)] }, { text: '' });
  await scripted(
    [
      observe(),
      answer(call('checkpoint', 'final_guess', point)),
      new Response('secret-provider-error', { status: 500 }),
    ],
    async ({ run }) => {
      expect(await failure(run())).toBe(
        'The AI service is unavailable or returned an invalid response.',
      );
      expect(guesses).toEqual([false]);
    },
    session,
  );
});

test('invalid JPEG or remote image never reaches the provider', async () => {
  for (const base64 of ['https://invalid.example/private', 'YWJj', '']) {
    await scripted(
      [observe(), finish()],
      async ({ run, requests }) => {
        expect(await failure(run())).toContain('JPEG');
        expect(requests).toHaveLength(1);
      },
      {
        dispatch: () =>
          Promise.resolve({
            text: 'Frame',
            images: [{ name: 'ignored.jpg', base64, mimeType: 'image/jpeg' }],
          }),
      },
    );
  }
});

test('reject non-loopback tool origins before requesting anything, and do not follow provider redirects', async () => {
  const trap = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch() {
      hits++;
      return observe();
    },
  });
  let hits = 0;
  try {
    await scripted(
      [Response.redirect(`http://127.0.0.1:${trap.port ?? 0}/capture`)],
      async ({ run, config, requests }) => {
        const url = config.apiUrl;
        config.apiUrl = 'http://127.0.0.1:1234@invalid.example';
        await failure(run());
        expect(requests).toHaveLength(0);
        config.apiUrl = url;
        expect(await failure(run())).toContain('The AI service');
        expect(requests).toHaveLength(1);
      },
    );
    expect(hits).toBe(0);
  } finally {
    await trap.stop(true);
  }
});

test('urgent queue time notice rejects a paid action while leaving the final guess available', async () => {
  const image = await frame(45);
  const { session, guesses, points } = queue(
    { text: 'Frame', images: [image] },
    { text: '' },
    () => 15,
  );
  const late = { lat: 0, lng: -8 };
  await scripted(
    [observe(), answer(call('paid', 'look', { ...step, current_guess: late })), finish()],
    async ({ run, requests, calls }) => {
      await run();
      expect(calls).toEqual(['observe', 'final_guess', 'final_guess']);
      expect(session.getTurnsUsed()).toBe(0);
      expect(guesses).toEqual([false, true]);
      expect(points).toEqual([late, point]);
      expect(requests[1]?.body.messages.at(-1)?.content).toContain('final_guess');
      expect(requests[2]?.body.messages.at(-1)?.content).toContain('final_guess');
    },
    session,
  );
});

test('an urgent move updates an older checkpoint before the final model request times out', async () => {
  const image = await frame(45);
  const view = { text: 'Frame', images: [image] };
  let remaining = 60;
  const { session, guesses, points } = queue(view, view, () => remaining);
  const newest = { lat: 52, lng: 13 };
  await scripted(
    [
      observe(),
      () => {
        remaining = 15;
        return Promise.resolve(answer(call('early', 'look', step)));
      },
      answer(call('late', 'move', { ...step, operation_id: 'turn-2', current_guess: newest })),
      async () => {
        await Bun.sleep(800);
        return finish();
      },
    ],
    async ({ run, requests, calls }) => {
      expect(await failure(run({ requestMs: 400 }))).toContain('respond in time');
      expect(requests).toHaveLength(4);
      expect(calls).toEqual(['observe', 'look', 'final_guess']);
      expect(session.getTurnsUsed()).toBe(1);
      expect(guesses).toEqual([false, false]);
      expect(points).toEqual([point, newest]);
      expect(requests.at(-1)?.body.messages.at(-1)?.content).toContain('final_guess');
    },
    session,
  );
});

test('no invalid or repeated urgent camera call can finalize a checkpoint on behalf of the model', async () => {
  const view = { text: 'Frame', images: [await frame(20)] };
  const { session, guesses, points } = queue(view, view, () => 15);
  await scripted(
    [
      observe(),
      answer(call('bad', 'move', { ...step, current_guess: { lat: 120, lng: 10 } })),
      answer(call('one', 'look', step)),
      answer(call('two', 'move', { ...step, operation_id: 'turn-2' })),
    ],
    async ({ run, calls }) => {
      expect(await failure(run())).toContain('valid tool call');
      expect(calls).toEqual(['observe', 'final_guess']);
      expect(guesses).toEqual([false]);
      expect(points).toEqual([point]);
      expect(session.getTurnsUsed()).toBe(0);
    },
    session,
  );
});

test('replaying a camera reply does not renew the pending step’s checkpoint allowance', async () => {
  const view = { text: 'Frame', images: [await frame(20)] };
  let remaining = 60;
  const { session, guesses, points } = queue(view, view, () => remaining);
  const saved = { lat: 47, lng: 8 };
  await scripted(
    [
      observe(),
      answer(call('early', 'look', step)),
      answer(call('saved', 'final_guess', saved)),
      () => {
        remaining = 15;
        return Promise.resolve(answer(call('replay', 'look', step)));
      },
      answer(call('late', 'move', { ...step, operation_id: 'turn-2' })),
      finish(),
    ],
    async ({ run, calls, requests }) => {
      await run();
      expect(requests).toHaveLength(6);
      expect(calls).toEqual(['observe', 'look', 'final_guess', 'look', 'final_guess']);
      expect(guesses).toEqual([false, false, true]);
      expect(points).toEqual([point, saved, point]);
      expect(session.getTurnsUsed()).toBe(1);
    },
    session,
  );
});

test('local tool redirects cannot forward the bot token or the provider key', async () => {
  let hits = 0;
  const bridge = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request) {
      hits++;
      return Response.redirect(new URL('/capture', request.url).href, 307);
    },
  });
  try {
    await scripted([observe()], async ({ run, config, requests }) => {
      config.apiUrl = `http://127.0.0.1:${bridge.port ?? 0}`;
      expect(await failure(run())).toContain('GEO_BOT_BRIDGE_UNREACHABLE');
      expect(hits).toBe(1);
      expect(requests).toHaveLength(1);
    });
  } finally {
    await bridge.stop(true);
  }
});

test('child stdin is private; stdout contains only usage JSONL and stderr only a fixed failure', async () => {
  const first = Response.json({
    choices: [
      { message: { role: 'assistant', tool_calls: [call('o', 'observe')], content: 'private' } },
    ],
    usage: { prompt_tokens: 7, completion_tokens: 4, cost: 0 },
  });
  await scripted(
    [first, new Response('provider diagnostics', { status: 403 })],
    async ({ config, calls }) => {
      const child = Bun.spawn([process.execPath, '--no-env-file', `${import.meta.dir}/main.ts`], {
        env: {},
        stdin: new TextEncoder().encode(JSON.stringify(config)),
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [code, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ]);
      expect(code).toBe(1);
      expect(calls).toEqual(['observe']);
      const start = JSON.stringify({ type: 'api_usage_start' });
      const usage = JSON.stringify({
        type: 'api_usage',
        inputTokens: 7,
        outputTokens: 4,
        cachedInputTokens: 0,
        costUsd: 0,
      });
      expect(stdout.trim()).toBe([start, usage, start].join('\n'));
      expect(stderr.trim()).toBe('The AI service is unavailable or returned an invalid response.');
    },
  );
});

test('replaying an old look preserves the current move frame and refreshes time even after history trims', async () => {
  const old = await frame(70);
  const current = await frame(200);
  let remaining = 60;
  const { session } = queue(
    { text: 'Start', images: [await frame(0)] },
    { text: 'Old frame', images: [old] },
    () => remaining--,
    { text: 'New frame', images: [current] },
  );
  const retries = Array.from({ length: 7 }, (_, i) => answer(call(`retry-${i}`, 'look', step)));
  await scripted(
    [
      observe(),
      answer(call('a', 'look', step)),
      answer(call('b', 'move', { ...step, operation_id: 'move' })),
      ...retries,
      finish(),
    ],
    async ({ run, requests }) => {
      await run();
      expect(session.getTurnsUsed()).toBe(2);
      expect(requests).toHaveLength(11);
      for (const [i, { body }] of requests.slice(4).entries()) {
        expect(body.messages.filter((m) => Array.isArray(m.content))).toEqual([
          imagesMessage([current]),
        ]);
        expect(JSON.stringify(body)).not.toContain(old.base64);
        expect(body.messages.at(-2)?.tool_calls).toEqual([call(`retry-${i}`, 'look', step)]);
        expect(body.messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: `retry-${i}` });
        expect(body.messages.at(-1)?.content).toContain(`Time left: ${57 - i} s.`);
        expect(body.messages.at(-1)?.content).not.toContain('Old frame');
      }
    },
    session,
  );
});

test('a corrected move reaching a dead end permits a new urgent checkpoint, but a validation refusal does not', async () => {
  const opening = { text: 'Start', images: [await frame(20)] };
  const newest = { lat: 52, lng: 13 };
  for (const accepted of [true, false]) {
    let remaining = 60;
    const { session, guesses, points } = queue(
      opening,
      { text: 'Dead end', isError: true },
      () => remaining,
    );
    const move = { ...step, operation_id: 'move', heading: accepted ? 90 : 400 };
    await scripted(
      [
        observe(),
        answer(call('incomplete', 'look', { operation_id: 'incomplete', heading: 0 })),
        () => {
          remaining = 15;
          return Promise.resolve(answer(call('corrected', 'move', move)));
        },
        answer(call('late', 'look', { ...step, current_guess: newest })),
      ],
      async ({ run, calls }) => {
        expect(await failure(run())).toContain('valid tool call');
        expect(calls).toEqual(['observe', 'look', 'move', ...(accepted ? ['final_guess'] : [])]);
        expect(guesses).toEqual(accepted ? [false, false] : []);
        expect(points).toEqual(accepted ? [point, newest] : []);
        expect(session.getTurnsUsed()).toBe(0);
      },
      session,
    );
  }
});

test('an unconfirmed correction allowance never authorizes a synthetic final guess', async () => {
  await scripted([observe(), answer(call('late', 'look', step))], async ({ run, calls }) => {
    expect(await failure(run({ turns: 2 }))).toContain('round limit');
    expect(calls).toEqual(['observe']);
  });
});
