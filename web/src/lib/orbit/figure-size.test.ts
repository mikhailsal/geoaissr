import { expect, test } from 'bun:test';
import { figureSize, sharedSize } from './figure-size';

test('a figure is drawn at its view size until the longer side reaches the limit', () => {
  expect(figureSize({ width: 482, height: 390 }, 960)).toEqual({ w: 482, h: 390 });
  expect(figureSize({ width: 1920, height: 1200 }, 960)).toEqual({ w: 960, h: 600 });
  expect(figureSize({ width: 600, height: 1500 }, 960)).toEqual({ w: 384, h: 960 });
});

test('a figure never collapses to an empty canvas', () => {
  expect(figureSize({ width: 0.2, height: 0.2 }, 960)).toEqual({ w: 1, h: 1 });
  expect(figureSize({ width: 4000, height: 1 }, 960)).toEqual({ w: 960, h: 1 });
});

test('the shared canvas holds the widest and the tallest figure', () => {
  const lineup = [
    { width: 482, height: 390 },
    { width: 401, height: 314 },
    { width: 578, height: 465 },
    { width: 300, height: 520 },
  ];
  expect(sharedSize(lineup, 960)).toEqual({ w: 578, h: 520 });
});

test('the shared canvas applies the limit to each figure before comparing them', () => {
  const lineup = [
    { width: 1920, height: 1200 },
    { width: 500, height: 700 },
  ];
  expect(sharedSize(lineup, 960)).toEqual({ w: 960, h: 700 });
});

test('the shared canvas keeps its size when the same figures come in another order', () => {
  const a = { width: 482, height: 390 };
  const b = { width: 578, height: 465 };
  expect(sharedSize([a, b], 960)).toEqual(sharedSize([b, a], 960));
});
