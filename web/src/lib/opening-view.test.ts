import { expect, test } from 'bun:test';
import { OpeningOutbox, requestedOpening, type Opening } from './opening-view';
import { afterPaint } from './visible-frame';

const camera = { matchId: 'match', gen: 7, roundNumber: 2, viewerId: 'human', fakeMode: false };
const opening = requestedOpening(camera);
const live = {
  ...camera,
  phase: 'ROUND_ACTIVE' as const,
  viewerIsSpectator: false,
  players: [{ id: camera.viewerId, isSpectator: false }],
  active: { endsAt: 1000 },
};

function recorder() {
  const messages: Opening['fields'][] = [];
  const outbox = new OpeningOutbox((fields) => ({ sent: true, seq: messages.push(fields) }));
  return { messages, outbox };
}

test('requested geometry is captured from the initial renderer, never a live pan or a bot view', () => {
  const identity = { matchId: 'match', gen: 7, roundNumber: 2 };
  expect(opening.fields).toEqual({ ...identity, heading: 0, pitch: 0, horizontalFov: 180 });
  expect(requestedOpening({ ...camera, fakeMode: true }).fields).toEqual({
    ...identity,
    heading: 90,
    pitch: 0,
    horizontalFov: 90,
  });
  const nmpzFrame = { url: '/frame', width: 640, height: 360, heading: 123.5 };
  const loading = {
    waitingFor: [],
    startedLoadingAt: 0,
    countdownStartsAt: null,
    countdownSeconds: null,
    nmpzFrame,
  };
  const fixed = requestedOpening({ ...camera, fakeMode: true, loading });
  nmpzFrame.heading = 240;
  expect(fixed.fields).toEqual({ ...identity, heading: 123.5, pitch: 0, horizontalFov: 90 });
});

test('preloading, spectators, unknown seats, stale requests and expired views cannot report', () => {
  const { outbox, messages } = recorder();
  outbox.record(opening, null, 100);
  outbox.record(opening, { ...live, phase: 'ROUND_LOADING' }, 100);
  outbox.record(opening, { ...live, viewerIsSpectator: true }, 100);
  outbox.record(opening, { ...live, players: [] }, 100);
  outbox.record(opening, { ...live, players: [{ id: camera.viewerId, isSpectator: true }] }, 100);
  outbox.record(opening, { ...live, viewerId: 'other' }, 100);
  outbox.record(opening, { ...live, gen: 8 }, 100);
  outbox.record(opening, { ...live, roundNumber: 3 }, 100);
  outbox.record(opening, { ...live, matchId: 'other' }, 100);
  outbox.record(opening, live, 1000);
  const blink = { ...live, active: { endsAt: 1000, blinkEndsAt: 200 } };
  outbox.record(opening, blink, 200);
  expect(messages).toEqual([]);
  outbox.record(opening, blink, 199);
  expect(messages).toEqual([opening.fields]);
});

test('only an unacknowledged view for the same live round survives reconnect', () => {
  const { outbox, messages } = recorder();
  outbox.record(opening, live, 100);
  outbox.acknowledge(99);
  outbox.reconnect(live, 200);
  outbox.acknowledge(2);
  outbox.reconnect(live, 300);
  expect(messages).toEqual([opening.fields, opening.fields]);
  outbox.record(opening, live, 400);
  outbox.reconnect({ ...live, gen: 8 }, 500);
  outbox.reconnect(live, 600);
  expect(messages).toHaveLength(3);
});

test('an offline paint can reach the next socket without a pin or confirmation', () => {
  let calls = 0;
  const outbox = new OpeningOutbox(() => ({ sent: ++calls > 1, seq: calls }));
  outbox.record(opening, live, 10);
  outbox.reconnect(live, 20);
  outbox.acknowledge(2);
  outbox.reconnect(live, 30);
  expect(calls).toBe(2);
});

test('a frame must stay visible and current across paint, and unmount cancels reporting', () => {
  let next: FrameRequestCallback | undefined;
  let visible = false;
  let reports = 0;
  const schedule = () =>
    afterPaint(
      () => visible,
      () => {
        reports++;
      },
      (callback) => {
        next = callback;
        return 1;
      },
      () => {
        next = undefined;
      },
    );
  function step() {
    const frame = next;
    next = undefined;
    frame?.(0);
  }
  schedule();
  step();
  visible = true;
  step();
  expect(reports).toBe(0);
  schedule();
  step();
  visible = false;
  step();
  expect(reports).toBe(0);
  visible = true;
  const cancel = schedule();
  step();
  cancel();
  step();
  expect(reports).toBe(0);
  schedule();
  step();
  expect(reports).toBe(0);
  step();
  expect(reports).toBe(1);
});

test('a queued paint callback cannot report after the viewer has been replaced', () => {
  const queue: FrameRequestCallback[] = [];
  let reports = 0;
  const cancel = afterPaint(
    () => true,
    () => {
      reports++;
    },
    (callback) => queue.push(callback),
    () => {
      /* Already dispatched. */
    },
  );
  queue.shift()?.(0);
  expect(queue).toHaveLength(1);
  cancel();
  queue.shift()?.(0);
  expect(reports).toBe(0);
});
