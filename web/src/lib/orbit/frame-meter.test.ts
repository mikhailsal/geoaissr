import { expect, test } from 'bun:test';
import { FrameMeter } from './frame-meter';

/** The page shows `page` frames, and each figure draws its own count spread evenly among them. */
function draw(
  meter: FrameMeter,
  page: number,
  figures: Record<number, number>,
  moving = Object.keys(figures).map(Number),
): void {
  for (let i = 0; i < page; i++) {
    for (const [id, frames] of Object.entries(figures))
      if (Math.floor(((i + 1) * frames) / page) > Math.floor((i * frames) / page))
        meter.figure(Number(id));
    meter.page(moving);
  }
}

/** One second of drawing, and the reading at its end. */
function second(meter: FrameMeter, at: number, page: number, figures: Record<number, number>) {
  draw(meter, page, figures);
  return meter.sample(at, Object.keys(figures).map(Number));
}

test('the reading is the slowest moving figure and the page, per second', () => {
  const meter = new FrameMeter(0, [1, 2, 3]);
  expect(second(meter, 1000, 60, { 1: 58, 2: 41, 3: 60 })).toEqual({
    figures: 41,
    page: 60,
    slow: false,
  });
});

test('a longer window still reads frames per second', () => {
  const meter = new FrameMeter(0, [1]);
  draw(meter, 120, { 1: 90 });
  expect(meter.sample(2000, [1])).toEqual({ figures: 45, page: 60, slow: false });
});

test('each sample starts a new window', () => {
  const meter = new FrameMeter(0, [1]);
  second(meter, 1000, 60, { 1: 60 });
  expect(second(meter, 2000, 30, { 1: 12 })).toMatchObject({ figures: 12, page: 30 });
});

test('a moving figure that showed nothing reads zero, a still lobby reads no figure rate', () => {
  const meter = new FrameMeter(0, [1, 2]);
  draw(meter, 60, { 1: 60 }, [1, 2]);
  expect(meter.sample(1000, [1, 2]).figures).toBe(0);
  draw(meter, 60, { 1: 60 });
  expect(meter.sample(2000, []).figures).toBeNull();
});

test('figures are slow only after several low samples in a row', () => {
  const meter = new FrameMeter(0, [1]);
  second(meter, 1000, 60, { 1: 60 });
  expect(second(meter, 2000, 60, { 1: 8 }).slow).toBe(false);
  expect(second(meter, 3000, 60, { 1: 8 }).slow).toBe(false);
  expect(second(meter, 4000, 60, { 1: 8 }).slow).toBe(true);
  expect(second(meter, 5000, 60, { 1: 59 }).slow).toBe(false);
  expect(second(meter, 6000, 60, { 1: 8 }).slow).toBe(false);
});

test('a figure that keeps up with a slow display is not slow', () => {
  const meter = new FrameMeter(0, [1]);
  for (let at = 1; at <= 5; at++) expect(second(meter, at * 1000, 30, { 1: 30 }).slow).toBe(false);
});

test('a figure on a fast display is measured against its own 60 frames per second', () => {
  const meter = new FrameMeter(0, [1]);
  for (let at = 1; at <= 5; at++) expect(second(meter, at * 1000, 144, { 1: 60 }).slow).toBe(false);
  for (let at = 6; at <= 7; at++) second(meter, at * 1000, 144, { 1: 40 });
  expect(second(meter, 8000, 144, { 1: 40 }).slow).toBe(true);
});

test('no moving figure is never slow', () => {
  const meter = new FrameMeter(0, []);
  for (let at = 1; at <= 5; at++) expect(second(meter, at * 1000, 60, {}).slow).toBe(false);
});

test('pictures that arrive together between two page frames count as one shown frame', () => {
  const meter = new FrameMeter(0, [1]);
  for (let i = 0; i < 60; i++) {
    if (i % 2) for (let picture = 0; picture < 2; picture++) meter.figure(1);
    meter.page([1]);
  }
  expect(meter.sample(1000, [1])).toMatchObject({ figures: 30, page: 60 });
});

test('a tab in the background is not slow, and neither is its return', () => {
  const meter = new FrameMeter(0, [1]);
  second(meter, 1000, 60, { 1: 60 });
  for (let at = 2; at <= 6; at++)
    expect(meter.sample(at * 1000, [])).toEqual({ figures: null, page: 0, slow: false });
  expect(second(meter, 7000, 15, { 1: 15 })).toEqual({ figures: null, page: 15, slow: false });
  expect(second(meter, 8000, 60, { 1: 60 })).toEqual({ figures: 60, page: 60, slow: false });
});

test('a figure that came on screen during the window is not judged by it', () => {
  const meter = new FrameMeter(0, [9]);
  for (let at = 1; at <= 5; at++) {
    draw(meter, 45, { 9: 45 });
    draw(meter, 15, { 9: 15, [at]: 15 });
    expect(meter.sample(at * 1000, [9, at])).toEqual({ figures: 60, page: 60, slow: false });
  }
});

test('a figure that left the screen and came back during the window is not judged by it', () => {
  const meter = new FrameMeter(0, [1]);
  draw(meter, 20, { 1: 20 });
  draw(meter, 30, {});
  draw(meter, 10, { 1: 10 });
  expect(meter.sample(1000, [1]).figures).toBeNull();
});

test('a display that drops to 30 frames per second is slow only until its old rate is forgotten', () => {
  const meter = new FrameMeter(0, [1]);
  second(meter, 1000, 60, { 1: 60 });
  const slow = Array.from(
    { length: 12 },
    (_, i) => second(meter, (i + 2) * 1000, 30, { 1: 30 }).slow,
  );
  expect(slow[8]).toBe(true);
  expect(slow.slice(9)).toEqual([false, false, false]);
});

test('figures stay slow when the page is as slow as they are', () => {
  const meter = new FrameMeter(0, [1]);
  for (let at = 1; at <= 14; at++) second(meter, at * 1000, 8, { 1: 8 });
  expect(second(meter, 15_000, 8, { 1: 8 }).slow).toBe(true);
});

test('a page that shows one frame in two seconds is slow', () => {
  const meter = new FrameMeter(0, [1]);
  for (let at = 1; at <= 3; at++) second(meter, at * 1000, 60, { 1: 60 });
  const slow = [1, 0, 1, 0, 1, 0].map(
    (frames, i) => second(meter, (i + 4) * 1000, frames, { 1: frames }).slow,
  );
  expect(slow).toEqual([false, false, true, true, true, true]);
});
