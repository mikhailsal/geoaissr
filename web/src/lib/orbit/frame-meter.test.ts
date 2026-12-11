import { expect, test } from 'bun:test';
import { FrameMeter } from './frame-meter';

/** One second in which the page shows `page` frames and each figure its own count. */
function second(meter: FrameMeter, at: number, page: number, figures: Record<number, number>) {
  for (let i = 0; i < page; i++) meter.page();
  for (const [id, frames] of Object.entries(figures))
    for (let i = 0; i < frames; i++) meter.figure(Number(id));
  return meter.sample(at, Object.keys(figures).map(Number));
}

test('the reading is the slowest moving figure and the page, per second', () => {
  const meter = new FrameMeter(0);
  expect(second(meter, 1000, 60, { 1: 58, 2: 41, 3: 60 })).toEqual({
    figures: 41,
    page: 60,
    slow: false,
  });
});

test('a longer window still reads frames per second', () => {
  const meter = new FrameMeter(0);
  for (let i = 0; i < 120; i++) meter.page();
  for (let i = 0; i < 90; i++) meter.figure(1);
  expect(meter.sample(2000, [1])).toEqual({ figures: 45, page: 60, slow: false });
});

test('each sample starts a new window', () => {
  const meter = new FrameMeter(0);
  second(meter, 1000, 60, { 1: 60 });
  expect(second(meter, 2000, 30, { 1: 12 })).toMatchObject({ figures: 12, page: 30 });
});

test('a moving figure that showed nothing reads zero, a still lobby reads no figure rate', () => {
  const meter = new FrameMeter(0);
  for (let i = 0; i < 60; i++) meter.page();
  meter.figure(1);
  expect(meter.sample(1000, [1, 2]).figures).toBe(0);
  for (let i = 0; i < 60; i++) meter.figure(1);
  expect(meter.sample(2000, []).figures).toBeNull();
});

test('figures are slow only after several low samples in a row', () => {
  const meter = new FrameMeter(0);
  second(meter, 1000, 60, { 1: 60 });
  expect(second(meter, 2000, 60, { 1: 8 }).slow).toBe(false);
  expect(second(meter, 3000, 60, { 1: 8 }).slow).toBe(false);
  expect(second(meter, 4000, 60, { 1: 8 }).slow).toBe(true);
  expect(second(meter, 5000, 60, { 1: 59 }).slow).toBe(false);
  expect(second(meter, 6000, 60, { 1: 8 }).slow).toBe(false);
});

test('a figure that keeps up with a slow display is not slow', () => {
  const meter = new FrameMeter(0);
  for (let at = 1; at <= 5; at++) expect(second(meter, at * 1000, 30, { 1: 30 }).slow).toBe(false);
});

test('a figure on a fast display is measured against its own 60 frames per second', () => {
  const meter = new FrameMeter(0);
  for (let at = 1; at <= 5; at++) expect(second(meter, at * 1000, 144, { 1: 60 }).slow).toBe(false);
  for (let at = 6; at <= 7; at++) second(meter, at * 1000, 144, { 1: 40 });
  expect(second(meter, 8000, 144, { 1: 40 }).slow).toBe(true);
});

test('no moving figure is never slow', () => {
  const meter = new FrameMeter(0);
  for (let at = 1; at <= 5; at++) {
    for (let i = 0; i < 60; i++) meter.page();
    expect(meter.sample(at * 1000, []).slow).toBe(false);
  }
});
