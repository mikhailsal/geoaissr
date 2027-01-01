import { expect, test } from 'bun:test';
import { createGatePair } from '../process.ts';
import { FINAL, REPORT, makeSession, stubImageService, until } from './test-helpers.ts';

test('Blink discards a late drive frame and the Detective can report and guess from memory', async () => {
  let expired = false;
  const images = stubImageService();
  const { session, log } = makeSession({
    blinkExpired: () => expired,
    imageService: {
      ...images,
      getMoveView: (opts) => {
        expired = true;
        return images.getMoveView(opts);
      },
    },
  });
  const start = session.state.opts.tracker.getPosition();
  await session.call('eyes', 'observe', {});
  expect(log.frames).toHaveLength(4);
  const move = await session.call('eyes', 'move', { heading: 90 });
  expect(move.text).toContain('from memory');
  expect(move.images).toBeUndefined();
  expect(session.state.opts.tracker.getPosition()).toEqual(start);
  expect((await session.call('eyes', 'look', { heading: 90 })).isError).toBe(true);
  expect((await session.call('eyes', 'observe', {})).isError).toBe(true);
  expect(log.frames).toHaveLength(4);
  expect(log.turns).toEqual([]);
  await session.call('eyes', 'report', REPORT);
  expect((await session.call('brain', 'briefing', {})).text).toContain('from memory');
  await session.call('brain', 'final_guess', FINAL);
  expect(log.guesses[0]?.finalized).toBe(true);
});

test('a Detective that missed the entire Blink window can still answer', async () => {
  const gate = createGatePair();
  const { session, log } = makeSession({
    waitStart: gate.waitObserveRelease,
    blinkExpired: gate.blinkExpired,
  });
  const observing = session.call('eyes', 'observe', {});
  gate.releaseObserve(Date.now() - 1);
  expect((await observing).images).toBeUndefined();
  expect((await session.call('brain', 'briefing', {})).text).toContain('final_guess');
  await session.call('brain', 'final_guess', FINAL);
  expect(log.guesses[0]?.finalized).toBe(true);
});

// Value: protects=an outstanding briefing when the first Blink image arrives late; fails_when=the brain waits for an impossible report or sees a late frame; why_new=previously briefing started after expiry; seam=none; no_claim=external model scheduling.
test('a late first frame releases the Detective waiting for a report', async () => {
  let expired = false;
  const images = stubImageService();
  const { session, log } = makeSession({
    briefingWaitMs: 60_000,
    blinkExpired: () => expired,
    imageService: {
      ...images,
      getObserveViews: (opts) => {
        expired = true;
        return images.getObserveViews(opts);
      },
    },
  });
  const briefing = session.call('brain', 'briefing', {});
  await until(() => session.state.reportWaiters.length > 0);
  const reply = await session.call('eyes', 'observe', {});
  expect(reply.images).toBeUndefined();
  expect(log.frames).toHaveLength(0);
  expect((await briefing).text).toContain('final_guess');
  await session.call('brain', 'final_guess', FINAL);
  expect(log.guesses[0]?.finalized).toBe(true);
});

// Value: protects=the final answer when the eyes never start; fails_when=the brain waits beyond expiry; why_new=earlier cases had a camera reply; seam=none; no_claim=live processes.
test('Blink releases a waiting brain even if the eyes never call observe', async () => {
  const camera = new AbortController();
  const { session, log } = makeSession({
    blinkExpired: () => camera.signal.aborted,
    blinkSignal: () => camera.signal,
    briefingWaitMs: 60_000,
  });
  const briefing = session.call('brain', 'briefing', {});
  await until(() => session.state.reportWaiters.length > 0);
  camera.abort();
  expect((await briefing).text).toContain('final_guess');
  await session.call('brain', 'final_guess', FINAL);
  expect(log.guesses[0]?.finalized).toBe(true);
});

// Value: protects=briefing after a failed first image; fails_when=an expired request strands the brain; why_new=the image service rejects; seam=none; no_claim=live network failures.
test('Blink wakes a pending briefing when the first image fails after expiry', async () => {
  let expired = false;
  const { session, log } = makeSession({
    briefingWaitMs: 60_000,
    blinkExpired: () => expired,
    imageService: {
      ...stubImageService(),
      getObserveViews: () => {
        expired = true;
        return Promise.reject(new Error('Image unavailable'));
      },
    },
  });
  const briefing = session.call('brain', 'briefing', {});
  await until(() => session.state.reportWaiters.length > 0);
  expect((await session.call('eyes', 'observe', {})).text).toContain('from memory');
  expect((await briefing).text).toContain('final_guess');
  expect(log.frames).toHaveLength(0);
});
