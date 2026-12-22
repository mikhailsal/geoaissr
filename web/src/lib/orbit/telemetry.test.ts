import { expect, test } from 'bun:test';
import {
  avatarSnapshot,
  connectOrbitTelemetry,
  orbitError,
  orbitFrame,
  readRenderer,
  subscribeOrbitTelemetry,
  type PaintInfo,
} from './telemetry';

test('snapshots follow active workers, visible canvas pixels and main-thread recovery', () => {
  const view = (visible: boolean, width: number, height: number) => ({
    state: { visible },
    canvas: { width, height },
  });
  const views = new Map([
    [1, view(true, 320, 140)],
    [2, view(false, 960, 960)],
    [3, view(true, 240, 300)],
  ]);
  const info: PaintInfo = { renderer: 'software', reason: 'no_webgl2', gpu: null };
  const workers: { info?: PaintInfo }[] = [{}];
  let main: PaintInfo | undefined;
  connectOrbitTelemetry({ views, workers, main: () => main });
  expect(readRenderer()).toBeNull();
  workers.splice(0, 1, { info }, { info });
  expect(readRenderer()).toEqual({ ...info, workers: 2 });
  expect(avatarSnapshot()).toEqual({ ids: [1, 3], width: 240, height: 300 });
  workers.pop();
  expect(readRenderer()?.workers).toBe(1);
  workers.pop();
  main = { renderer: 'webgl', reason: null, gpu: 'GPU' };
  expect(readRenderer()).toEqual({ ...main, workers: 0 });
  views.clear();
  main = undefined;
  expect(avatarSnapshot()).toEqual({ ids: [], width: 0, height: 0 });
  expect(readRenderer()).toBeNull();
});

test('observer failures and disposal do not interrupt frame presentation or worker fallback', () => {
  const events: (number | string)[] = [];
  const fail = () => {
    throw new Error('observer unavailable');
  };
  const stopBroken = subscribeOrbitTelemetry({ frame: fail, error: fail });
  const stop = subscribeOrbitTelemetry({
    frame: (id) => events.push(id),
    error: (source) => events.push(source),
  });
  try {
    orbitFrame(7);
    orbitError('worker', new Error('worker unavailable'));
    orbitError('fallback', new Error('switching to main thread'));
    stop();
    orbitFrame(8);
    orbitError('context_lost', new Error('context lost'));
    expect(events).toEqual([7, 'worker', 'fallback']);
  } finally {
    stopBroken();
    stop();
  }
});
