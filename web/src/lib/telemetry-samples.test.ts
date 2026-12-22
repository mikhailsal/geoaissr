import { expect, test } from 'bun:test';
import { ErrorBucket, RefreshSample, ScreenFrames } from './telemetry-samples';

const visible = { ids: [1, 2], width: 256, height: 180 };

test('FPS counts page frames and the slowest individual avatar across the whole screen', () => {
  const meter = new ScreenFrames();
  meter.start(0, visible);
  for (let page = 0; page < 120; page++) {
    if (page < 60) {
      meter.figure(1);
      meter.figure(1);
    } else meter.figure(2);
    meter.figure(33);
    meter.page();
    if (page === 59) meter.sample(1000, visible);
  }
  meter.sample(2000, visible);
  expect(meter.report(2000, 'round')).toEqual({
    kind: 'fps',
    screen: 'round',
    pageFps: 60,
    avatarFps: 30,
    avatars: 2,
    canvasWidth: 256,
    canvasHeight: 180,
    seconds: 2,
  });
});

test('a stalled avatar is zero, an unsampled avatar is unknown, hidden time is discarded', () => {
  const meter = new ScreenFrames();
  meter.start(0, visible);
  meter.figure(1);
  meter.page();
  meter.sample(1000, visible);
  expect(meter.report(1000, 'lobby')).toMatchObject({ avatarFps: 0, pageFps: 1 });
  meter.start(100_000, visible);
  expect(meter.report(100_010, 'results')).toBeNull();
  meter.sample(101_000, { ...visible, ids: [3] });
  expect(meter.report(101_000, 'results')).toMatchObject({
    avatarFps: null,
    pageFps: 0,
    avatars: 1,
    seconds: 1,
  });
  expect(meter.report(170_000, 'results')).toBeNull();
});

test('refresh uses the median of RAF gaps, not page count or a fixed display default', () => {
  const sample = new RefreshSample();
  sample.page(0);
  expect(sample.hz()).toBeNull();
  for (let i = 1; i <= 12; i++) sample.page(500 + (i * 1000) / 120);
  expect(sample.hz()).toBe(120);
});

test('errors collapse within a batch without forwarding arbitrary private messages, paths or query strings', () => {
  const errors = new ErrorBucket();
  const error = new TypeError('Cannot read properties of undefined (reading friend@example.org)');
  error.stack =
    'TypeError: personal data\n    at paint (https://host.example/private/main.js?token=secret:4:21)';
  for (let i = 0; i < 5; i++) errors.add(i, 'round', 'error', error);
  errors.add(6, 'round', 'rejection', { name: 'private name', message: 'private data' });
  errors.add(7, 'round', 'rejection', new Error('I saw a friend in Frankfurt'));
  const reports = errors.drain();
  expect(reports[0]).toEqual({
    kind: 'error',
    screen: 'round',
    source: 'error',
    message: 'TypeError: Cannot read properties of undefined',
    stack: 'at paint (main.js:4:21)',
    count: 5,
  });
  expect(reports[1]?.message).toBe('Unknown error');
  expect(reports[2]?.message).toBe('Error');
  expect(errors.drain()).toEqual([]);
});

test('diagnostic budget spans batches, includes orbit failures and replenishes', () => {
  const errors = new ErrorBucket();
  for (let i = 0; i < 10; i++) {
    const worker = new Error();
    worker.stack = `at paint (worker.js:${i + 1}:2)`;
    errors.add(i, 'lobby', 'worker', worker);
    expect(errors.drain()).toHaveLength(1);
  }
  errors.add(59_999, 'round', 'fallback', null);
  expect(errors.drain()).toEqual([]);
  errors.add(60_000, 'round', 'context_lost', null);
  expect(errors.drain()).toMatchObject([{ source: 'context_lost', message: 'WebGL context lost' }]);
});

test('fixed avatars count towards visibility but not animation FPS', () => {
  const meter = new ScreenFrames();
  const fixed = { ...visible, ids: [], visibleCount: 2 };
  meter.start(0, fixed);
  meter.page();
  meter.sample(1000, fixed);
  expect(meter.report(1000, 'lobby')).toMatchObject({ avatars: 2, avatarFps: null });
});

test('Firefox property access failures do not expose property or object names', () => {
  const errors = new ErrorBucket();
  const error = new TypeError(`can't access property "email", friend is null`);
  errors.add(0, 'round', 'error', error);
  expect(errors.drain()[0]?.message).toBe('TypeError: Cannot access property');
});

test('a noisy worker sends deltas across ticks without hiding a later context loss', () => {
  const errors = new ErrorBucket();
  errors.add(0, 'round', 'worker', null);
  const first = errors.drain(0);
  for (let tick = 1; tick <= 90; tick++) {
    const now = tick * 1000;
    for (let i = 0; i < 100; i++) errors.add(now, 'round', 'worker', null);
    if (tick === 20) errors.add(now, 'round', 'context_lost', null);
    const reports = errors.drain(now);
    if (tick === 20) expect(reports).toMatchObject([{ source: 'context_lost', count: 1 }]);
    else if (tick === 30) expect(reports).toMatchObject([{ source: 'worker', count: 3000 }]);
    else if (tick === 90) expect(reports).toMatchObject([{ source: 'worker', count: 6000 }]);
    else expect(reports).toEqual([]);
  }
  expect(first).toMatchObject([{ source: 'worker', count: 1 }]);
  errors.add(91_000, 'round', 'worker', null);
  expect(errors.drain(91_000)).toEqual([]);
  expect(errors.drain(150_000)).toMatchObject([{ count: 1 }]);
});

test('repeat deltas are staggered even after a long pause', () => {
  const errors = new ErrorBucket();
  for (const now of [0, 1000]) {
    errors.add(now, 'round', 'worker', null);
    errors.add(now, 'round', 'fallback', null);
    expect(errors.drain(now)).toHaveLength(now === 0 ? 2 : 0);
  }
  expect(errors.drain(120_000)).toMatchObject([{ source: 'worker', count: 1 }]);
  expect(errors.drain(121_000)).toMatchObject([{ source: 'fallback', count: 1 }]);
  expect(errors.drain(122_000)).toEqual([]);
});
