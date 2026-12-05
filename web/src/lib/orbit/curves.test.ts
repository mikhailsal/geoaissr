// Value: protects=track, pulse and hop shape every stunt's timing; fails_when=edges, midpoints or the hop apex shift
// Value: why_new=no test reads curves.ts directly; seam=none; no_claim=how routines use them (pure maths only)
import { expect, test } from 'bun:test';
import { hop, pulse, smooth, track } from './curves';

test('smooth clamps outside 0..1 and is half way at the middle', () => {
  expect(smooth(-3)).toBe(0);
  expect(smooth(7)).toBe(1);
  expect(smooth(0.5)).toBeCloseTo(0.5, 10);
});

test('track holds the first value before its keys and the last after them', () => {
  expect(track(-1, [0.2, 3], [0.8, 5])).toBe(3);
  expect(track(2, [0.2, 3], [0.8, 5])).toBe(5);
  expect(track(0.5, [0.2, 3], [0.8, 5])).toBeCloseTo(4, 10);
  expect(track(0.5)).toBe(0);
});

test('pulse rises to one, holds, and is back at zero by its end', () => {
  expect(pulse(0, 0.1, 0.3, 0.6, 0.9)).toBe(0);
  expect(pulse(0.45, 0.1, 0.3, 0.6, 0.9)).toBe(1);
  expect(pulse(0.9, 0.1, 0.3, 0.6, 0.9)).toBe(0);
  expect(pulse(0.2, 0.1, 0.3, 0.6, 0.9)).toBeCloseTo(0.5, 10);
});

test('a hop is zero on the floor, peaks at one half way and never goes below the floor', () => {
  expect(hop(0.1, 0.2, 0.6)).toBe(0);
  expect(hop(0.6, 0.2, 0.6)).toBe(0);
  expect(hop(0.4, 0.2, 0.6)).toBeCloseTo(1, 10);
  expect(hop(0.3, 0.2, 0.6)).toBeCloseTo(hop(0.5, 0.2, 0.6), 10);
});
