import { expect, test } from 'bun:test';
import { COUNTDOWN_MS, countNumeral } from './round-timing.ts';

test('the count shows nothing before it starts', () => {
  expect(countNumeral(-1)).toBeNull();
});

test('the count changes its numeral on the second, with the beeps of the count sound', () => {
  expect(countNumeral(0)).toBe(3);
  expect(countNumeral(999)).toBe(3);
  expect(countNumeral(1000)).toBe(2);
  expect(countNumeral(1999)).toBe(2);
  expect(countNumeral(2000)).toBe(1);
  expect(countNumeral(2999)).toBe(1);
});

test('the count shows zero from the moment the round is due', () => {
  expect(countNumeral(COUNTDOWN_MS)).toBe(0);
  expect(countNumeral(COUNTDOWN_MS + 5000)).toBe(0);
});
