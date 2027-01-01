import { expect, test } from 'bun:test';
import { MAX_PAID_OPERATIONS } from './paid-replay.ts';
import { createBotToolQueue, type BotSessionHandlers } from './queue.ts';

function makeHandlers(overrides: Partial<BotSessionHandlers> = {}): BotSessionHandlers {
  return {
    waitObserveRelease: () => Promise.resolve(),
    executeObserve: () => Promise.resolve({ text: 'observe-ok' }),
    executeLook: () => Promise.resolve({ text: 'look-ok' }),
    executeMove: () => Promise.resolve({ text: 'move-ok' }),
    onGuess: () => undefined,
    onTurnsChanged: () => undefined,
    getRemainingTimeSec: () => 45,
    ...overrides,
  };
}

test('only successful look and move consume turns', async () => {
  let turns = 0;
  const q = createBotToolQueue({
    moveLimit: 2,
    moveEnabled: true,
    handlers: makeHandlers({
      onTurnsChanged: (t) => {
        turns = t;
      },
    }),
  });

  // 3 invalid look calls -> 0 turns charged
  for (let i = 0; i < 3; i += 1) {
    const bad = await q.dispatch('look', { heading: 999 });
    expect(bad.isError).toBe(true);
    expect(turns).toBe(0);
  }

  // Additional failures remain free.
  const fourth = await q.dispatch('look', { heading: 999 });
  expect(fourth.isError).toBe(true);
  expect(turns).toBe(0);

  // Successful moves and looks consume the budget.
  const mv = await q.dispatch('move', { heading: 90 });
  expect(mv.isError).toBeUndefined();
  expect(turns).toBe(1);
  expect((await q.dispatch('look', { heading: 180 })).isError).toBeUndefined();
  expect(turns).toBe(2);

  // Next look blocked
  const over = await q.dispatch('look', { heading: 180 });
  expect(over.isError).toBe(true);
  expect(over.text).toContain('Turn limit');
});

test('observe blocks on waitObserveRelease until released and final_guess stays free', async () => {
  let released = false;
  let releaseFn: (() => void) | undefined;
  let recordedLat = 0;

  const q = createBotToolQueue({
    moveLimit: 1,
    moveEnabled: false,
    handlers: makeHandlers({
      waitObserveRelease: () =>
        new Promise((resolve) => {
          releaseFn = () => {
            released = true;
            resolve();
          };
        }),
      onGuess: (g) => {
        recordedLat = g.lat;
      },
    }),
  });

  const obsPromise = q.dispatch('observe', {});
  await new Promise((r) => setTimeout(r, 10));
  expect(released).toBe(false);
  releaseFn?.();
  const obs = await obsPromise;
  expect(released).toBe(true);
  expect(obs.text).toContain('observe-ok');

  const mvDisabled = await q.dispatch('move', { heading: 0 });
  expect(mvDisabled.isError).toBe(true);
  expect(q.getTurnsUsed()).toBe(0);

  const g = await q.dispatch('final_guess', {
    lat: 55.75,
    lng: 190,
    summary: 'Road signs',
  });
  expect(g.isError).toBeUndefined();
  expect(recordedLat).toBe(55.75);
  expect(q.getTurnsUsed()).toBe(0);
});

test('look and final_guess wait for round start release before executing', async () => {
  let released = false;
  let releaseFn: (() => void) | undefined;
  let guessCalls = 0;
  const q = createBotToolQueue({
    moveLimit: 1,
    moveEnabled: false,
    handlers: makeHandlers({
      waitObserveRelease: () =>
        new Promise((resolve) => {
          releaseFn = () => {
            released = true;
            resolve();
          };
        }),
      onGuess: () => {
        guessCalls += 1;
      },
    }),
  });

  const pendingGuess = q.dispatch('final_guess', { lat: 10, lng: 20, summary: 'Wait' });
  await new Promise((r) => setTimeout(r, 15));
  expect(released).toBe(false);
  expect(guessCalls).toBe(0);
  releaseFn?.();
  const res = await pendingGuess;
  expect(res.isError).toBeUndefined();
  expect(guessCalls).toBe(1);
});

// protects=checkpoint fallback and final immutability; fails_when=checkpoint terminates or final is overwritten; no_claim=engine scoring.
test('checkpoints stay free, final is accepted at the limit and closes the queue', async () => {
  const guesses: Array<{ lat: number; finalized: boolean }> = [];
  const q = createBotToolQueue({
    moveLimit: 1,
    moveEnabled: true,
    handlers: makeHandlers({
      onGuess: (g, finalized) => guesses.push({ lat: g.lat, finalized }),
    }),
  });
  expect((await q.dispatch('draft_guess', { lat: 1, lng: 190 })).isError).toBe(true);
  expect(
    (await q.dispatch('look', { heading: 0, current_guess: { lat: 1, lng: 190 } })).isError,
  ).toBeUndefined();
  expect(
    (await q.dispatch('final_guess', { lat: 3, lng: 0, summary: 'Road' })).isError,
  ).toBeUndefined();
  expect((await q.dispatch('look', { heading: 0 })).isError).toBe(true);
  expect(guesses).toEqual([
    { lat: 1, finalized: false },
    { lat: 3, finalized: true },
  ]);
  expect(q.getTurnsUsed()).toBe(1);
});

// protects=zoom precedence and tolerant hypothesis; fails_when=fov is defaulted before zoom or malformed optional text rejects a call; no_claim=image rendering.
test('look resolves zoom and explicit fov and tolerates absent hypothesis', async () => {
  const views: Array<{ fov: number; hypothesis?: string }> = [];
  const q = createBotToolQueue({
    moveLimit: 4,
    moveEnabled: true,
    handlers: makeHandlers({
      executeLook: (args) => {
        views.push(args);
        return Promise.resolve({ text: 'ok' });
      },
    }),
  });
  await q.dispatch('look', { heading: 10, zoom: 3, hypothesis: '  sign  ' });
  await q.dispatch('look', { heading: 10, zoom: 3, fov: 200, hypothesis: '' });
  await q.dispatch('look', { heading: 10, fov: 5 });
  expect(views.map((v) => v.fov)).toEqual([30, 120, 10]);
  expect(views[0]?.hypothesis).toBe('sign');
  expect(views[1]?.hypothesis).toBeUndefined();
});

// protects=original tool audit; fails_when=a rejected final is reported as a successful draft.
test('audit preserves rejected final guess and checkpoint with structured reasoning', async () => {
  const audits: import('./queue.ts').ToolDispatchAudit[] = [];
  const args = { lat: 1, lng: 2, finding: 'road' };
  const q = createBotToolQueue({
    moveLimit: 1,
    moveEnabled: true,
    requireCompleteReasoning: true,
    handlers: makeHandlers(),
    onDispatch: (audit) => audits.push(audit),
  });
  const result = await q.dispatch('final_guess', args);
  expect(result.isError).toBe(true);
  expect(audits).toHaveLength(1);
  expect(audits[0]).toMatchObject({
    tool: 'final_guess',
    args,
    checkpointSaved: true,
    result: { isError: true, text: result.text, images: [] },
  });
  expect(audits[0]?.durationMs).toBeGreaterThanOrEqual(0);
});

test('audit covers invalid, unknown, aborted, image and thrown calls without changing behavior', async () => {
  const audits: import('./queue.ts').ToolDispatchAudit[] = [];
  const q = createBotToolQueue({
    moveLimit: 1,
    moveEnabled: true,
    handlers: makeHandlers({
      executeObserve: () =>
        Promise.resolve({
          text: 'ok',
          images: [{ name: 'frame.jpg', mimeType: 'image/jpeg', base64: 'SECRET_IMAGE_DATA' }],
        }),
      executeLook: () => Promise.reject(new Error('broken handler')),
    }),
    onDispatch: (audit) => {
      audits.push(audit);
      throw new Error('broken logger');
    },
  });
  expect((await q.dispatch('observe', {})).text).toContain('ok');
  expect((await q.dispatch('look', { heading: 999 })).isError).toBe(true);
  expect((await q.dispatch('unknown', {})).isError).toBe(true);
  const thrown = await q.dispatch('look', { heading: 0 }).catch((err: unknown) => err);
  expect(thrown).toEqual(new Error('broken handler'));
  q.abort('ended');
  expect((await q.dispatch('observe', {})).isError).toBe(true);
  expect(audits.map((a) => a.tool)).toEqual(['observe', 'look', 'unknown', 'look', 'observe']);
  expect(audits[0]?.result?.images).toEqual([{ name: 'frame.jpg', mimeType: 'image/jpeg' }]);
  expect(JSON.stringify(audits)).not.toContain('SECRET_IMAGE_DATA');
  expect(audits[1]?.result?.isError).toBe(true);
  expect(audits[2]?.result?.isError).toBe(true);
  expect(audits[3]?.error).toBe('broken handler');
  expect(audits[4]?.result?.isError).toBe(true);
});

// Value: protects=a long move reaches the handler with its distance, and a distance outside the advertised range is clamped instead of costing the bot a failed call; fails_when=distance_m is dropped by the queue or an over-long distance is rejected; seam=none; no_claim=what the handler does with it.
test('move passes distance_m through, clamped to the advertised range', async () => {
  const seen: Array<number | undefined> = [];
  let turns = 0;
  const q = createBotToolQueue({
    moveLimit: 5,
    moveEnabled: true,
    handlers: makeHandlers({
      executeMove: (args) => {
        seen.push(args.distance_m);
        return Promise.resolve({ text: 'move-ok' });
      },
      onTurnsChanged: (t) => {
        turns = t;
      },
    }),
  });
  expect((await q.dispatch('move', { heading: 90 })).isError).toBeUndefined();
  expect((await q.dispatch('move', { heading: 90, distance_m: 750 })).isError).toBeUndefined();
  expect((await q.dispatch('move', { heading: 90, distance_m: 99_999 })).isError).toBeUndefined();
  expect((await q.dispatch('move', { heading: 90, distance_m: 3 })).isError).toBeUndefined();
  expect(seen).toEqual([undefined, 750, 2000, 20]);
  expect(turns).toBe(4);

  const bad = await q.dispatch('move', { heading: 90, distance_m: -50 });
  expect(bad.isError).toBe(true);
  expect(bad.text).toContain('No turn spent');
  expect(turns).toBe(4);
});

// Value: protects=the fixed camera even against a direct bot tool call, bypassing MCP discovery;
// fails_when=look/move is dispatched or consumes a turn; seam=server tool queue.
test('NMPZ rejects direct camera tool calls but allows observing and guessing', async () => {
  const calls: string[] = [];
  const q = createBotToolQueue({
    nmpz: true,
    moveLimit: 10,
    moveEnabled: true,
    handlers: makeHandlers({
      executeLook: () => {
        calls.push('look');
        return Promise.resolve({ text: 'look' });
      },
      executeMove: () => {
        calls.push('move');
        return Promise.resolve({ text: 'move' });
      },
      onGuess: () => {
        calls.push('guess');
      },
    }),
  });
  expect((await q.dispatch('observe', {})).isError).toBeUndefined();
  expect((await q.dispatch('look', { heading: 90 })).isError).toBe(true);
  expect((await q.dispatch('move', { heading: 90 })).isError).toBe(true);
  expect(q.getTurnsUsed()).toBe(0);
  expect(
    (
      await q.dispatch('final_guess', {
        lat: 1,
        lng: 2,
        finding: 'The frame shows a road',
        summary: 'I see a road',
      })
    ).isError,
  ).toBeUndefined();
  expect(calls).toEqual(['guess']);
});

test('Blink blocks cached and in-flight frames while keeping final_guess open', async () => {
  let closed = false;
  let answered = false;
  const q = createBotToolQueue({
    moveLimit: 3,
    moveEnabled: true,
    handlers: makeHandlers({
      blinkExpired: () => closed,
      executeLook: () => {
        closed = true;
        return Promise.resolve({ text: 'late frame' });
      },
      onGuess: (_guess, finalized) => {
        answered = finalized;
      },
    }),
  });
  expect((await q.dispatch('observe', {})).text).toContain('observe-ok');
  expect((await q.dispatch('look', { heading: 0 })).text).toContain('from memory');
  expect((await q.dispatch('observe', {})).text).toContain('from memory');
  expect((await q.dispatch('move', { heading: 90 })).text).toContain('from memory');
  expect(q.getTurnsUsed()).toBe(0);
  expect(q.getFailedCalls()).toBe(0);
  await q.dispatch('final_guess', { lat: 40, lng: 20, summary: 'Mountains', finding: 'Mountains' });
  expect(answered).toBe(true);
});

// Value: protects=final guesses behind a stalled first frame; fails_when=the camera keeps the queue after Blink; why_new=no earlier call stays unresolved; seam=none; no_claim=network delivery.
test('Blink releases a queued final guess without waiting for the first image', async () => {
  const camera = new AbortController();
  let answered = false;
  const q = createBotToolQueue({
    moveLimit: 2,
    moveEnabled: true,
    handlers: makeHandlers({
      blinkExpired: () => camera.signal.aborted,
      blinkSignal: () => camera.signal,
      executeObserve: () => {
        queueMicrotask(() => {
          camera.abort();
        });
        return new Promise(() => {});
      },
      onGuess: (_guess, finalized) => {
        answered = finalized;
      },
    }),
  });
  const observe = q.dispatch('observe', {});
  const guess = q.dispatch('final_guess', { lat: 40, lng: 20, summary: 'Mountains' });
  expect((await observe).text).toContain('from memory');
  expect((await guess).isError).toBeUndefined();
  expect(answered).toBe(true);
  expect(q.getTurnsUsed()).toBe(0);
});

test('paid IDs coalesce concurrent moves, not intentional repeats or other sessions', async () => {
  let moves = 0;
  let closed = false;
  const handlers = makeHandlers({
    blinkExpired: () => closed,
    executeMove: () => Promise.resolve({ text: `frame ${++moves}` }),
  });
  const opts = { moveLimit: 4, moveEnabled: true, handlers };
  const queue = createBotToolQueue(opts);
  const args = { heading: 90, operation_id: 'drive', current_guess: { lat: 1, lng: 2 } };
  const [first, duplicate] = await Promise.all([
    queue.dispatch('move', args),
    queue.dispatch('move', { ...args, current_guess: { lng: 2, lat: 1 } }),
  ]);
  expect(first.text).toContain('frame 1');
  expect(duplicate).toEqual(first);
  expect((await queue.dispatch('look', args)).isError).toBe(true);
  expect((await queue.dispatch('move', { ...args, heading: 12 })).isError).toBe(true);
  await queue.dispatch('move', { ...args, operation_id: 'next' });
  expect(await queue.dispatch('move', args)).toEqual(first);
  expect(queue.getTurnsUsed()).toBe(2);
  const other = createBotToolQueue(opts);
  expect((await other.dispatch('move', args)).text).toContain('frame 3');
  queue.abort('round ended');
  expect((await queue.dispatch('move', args)).isError).toBe(true);
  closed = true;
  expect((await other.dispatch('move', args)).isError).toBe(true);
  expect(moves).toBe(3);
});

test('paid retries and refusals get live time and their own audit without a checkpoint', async () => {
  const audits: import('./queue.ts').ToolDispatchAudit[] = [];
  let remaining = 45;
  let guesses = 0;
  const queue = createBotToolQueue({
    moveLimit: 2,
    moveEnabled: true,
    handlers: makeHandlers({
      getRemainingTimeSec: () => remaining,
      onGuess: () => {
        guesses++;
      },
    }),
    onDispatch: (audit) => audits.push(audit),
  });
  const args = { operation_id: 'drive', heading: 0, current_guess: { lat: 1, lng: 2 } };
  const next = { operation_id: 'next', heading: 30 };
  const conflict = { ...args, heading: 90 };
  const [first] = await Promise.all([
    queue.dispatch('move', args),
    queue.dispatch('move', next),
    queue.dispatch('move', args),
  ]);
  expect(first.text).toContain('Time left: 45 s.');
  remaining = 10;
  const replay = await queue.dispatch('move', args);
  expect(replay.text).toContain('move-ok\nTime left: 10 s. Submit your best guess immediately');
  remaining = 5;
  const refused = await queue.dispatch('move', conflict);
  expect(refused.isError).toBe(true);
  expect(refused.text).toContain('Time left: 5 s. Submit your best guess immediately');
  expect(audits.map((a) => [a.args, a.disposition, a.checkpointSaved])).toEqual([
    [args, 'queued', true],
    [args, 'replayed', false],
    [next, 'queued', false],
    [args, 'replayed', false],
    [conflict, 'refused', false],
  ]);
  expect(audits[3]?.result?.text).toBe(replay.text);
  expect(audits[4]?.result?.isError).toBe(true);
  expect(guesses).toBe(1);
  expect(queue.getTurnsUsed()).toBe(2);
});

test('bad IDs and overflow fail closed without evicting earlier paid results', async () => {
  const queue = createBotToolQueue({ moveLimit: 2, moveEnabled: true, handlers: makeHandlers() });
  const look = (id: string, heading = 0) => queue.dispatch('look', { operation_id: id, heading });
  expect((await look('')).isError).toBe(true);
  expect((await look('x'.repeat(65))).isError).toBe(true);
  const oversized = await queue.dispatch('look', {
    operation_id: 'first',
    heading: 0,
    hypothesis: 'x'.repeat(16_385),
  });
  expect(oversized.isError).toBe(true);
  expect(oversized.text).toContain('Request too long');
  expect(queue.getTurnsUsed()).toBe(0);
  const first = await look('first');
  expect(first.text).toContain('look-ok');
  for (let i = 1; i < MAX_PAID_OPERATIONS; i++) await look(String(i), 999);
  expect((await look('overflow')).isError).toBe(true);
  expect(await look('first')).toEqual(first);
  expect(queue.getTurnsUsed()).toBe(1);
  expect((await queue.dispatch('final_guess', { lat: 1, lng: 2 })).isError).toBeUndefined();
  expect((await look('first')).isError).toBe(true);
});

test('a failure after the turn was charged cannot reopen the operation', async () => {
  const audits: import('./queue.ts').ToolDispatchAudit[] = [];
  const failure = new Error('after charge');
  const queue = createBotToolQueue({
    moveLimit: 2,
    moveEnabled: true,
    handlers: makeHandlers({
      onTurnsChanged: () => {
        throw failure;
      },
    }),
    onDispatch: (audit) => audits.push(audit),
  });
  const args = { operation_id: 'move1', heading: 0, current_guess: { lat: 1, lng: 2 } };
  for (let attempt = 0; attempt < 2; attempt++) {
    const outcome = await queue.dispatch('move', args).catch((err: unknown) => err);
    expect(outcome).toBe(failure);
  }
  expect(queue.getTurnsUsed()).toBe(1);
  expect(audits.map((a) => [a.error, a.disposition, a.checkpointSaved])).toEqual([
    ['after charge', 'queued', true],
    ['after charge', 'replayed', false],
  ]);
});

test('Blink NMPZ denies even cached observations after cutoff while keeping guesses open', async () => {
  let closed = false;
  const images = [{ name: 'frame-1.jpg', base64: 'YWJj', mimeType: 'image/jpeg' as const }];
  const q = createBotToolQueue({
    nmpz: true,
    moveEnabled: true,
    moveLimit: 3,
    handlers: makeHandlers({
      blinkExpired: () => closed,
      executeObserve: () => Promise.resolve({ text: 'shared still', images }),
    }),
  });
  expect((await q.dispatch('observe', {})).images).toEqual(images);
  for (const tool of ['look', 'move']) {
    expect((await q.dispatch(tool, { heading: 90 })).isError).toBe(true);
  }
  closed = true;
  const late = await q.dispatch('observe', {});
  expect(late.isError).toBe(true);
  expect(late.images).toBeUndefined();
  expect(q.getTurnsUsed()).toBe(0);
  const final = await q.dispatch('final_guess', {
    lat: 40,
    lng: 20,
    summary: 'Mountains',
    finding: 'Mountains',
  });
  expect(final.isError).toBeUndefined();
});
