import { expect, test } from 'bun:test';
import {
  formatDistanceRu,
  formatNumberRu,
  formatPointsRu,
  formatRoundsRu,
  formatScorePercentRu,
  formatTimerClock,
  formatTurnsRu,
} from './format.ts';

test('Russian pluralization formats rounds, points, and turns correctly', () => {
  expect(formatRoundsRu(1)).toBe('1 раунд');
  expect(formatRoundsRu(2)).toBe('2 раунда');
  expect(formatRoundsRu(5)).toBe('5 раундов');
  expect(formatRoundsRu(21)).toBe('21 раунд');

  expect(formatPointsRu(4872)).toMatch(/^4[\s\u00a0\u202f]872 очка$/);
  expect(formatPointsRu(5000)).toMatch(/^5[\s\u00a0\u202f]000 очков$/);
  expect(formatPointsRu(1)).toBe('1 очко');

  expect(formatTurnsRu(0)).toBe('0 ходов');
  expect(formatTurnsRu(1)).toBe('1 ход');
  expect(formatTurnsRu(4)).toBe('4 хода');
});

test('distance and timer formatting match specification', () => {
  expect(formatDistanceRu(0.84)).toBe('840 м');
  expect(formatDistanceRu(12345.4)).toMatch(/^12[\s\u00a0\u202f]345 км$/);
  expect(formatTimerClock(72_000)).toBe('1:12');
  expect(formatTimerClock(4_100)).toBe('0:05');
  expect(formatTimerClock(-500)).toBe('0:00');
});

test('score percentages use the full score and distinguish close calls from perfect results', () => {
  expect(formatScorePercentRu(0, 0)).toBe('—');
  expect(formatScorePercentRu(0, 5000)).toBe('0%');
  expect(formatScorePercentRu(1, 5000)).toBe('<0,1%');
  expect(formatScorePercentRu(38043, 62886)).toBe('60,5%');
  expect(formatScorePercentRu(38043 + 34263 + 34148, 62886 * 3)).toBe('56,4%');
  expect(formatScorePercentRu(4999, 5000)).toBe('>99,9%');
  expect(formatScorePercentRu(5000, 5000)).toBe('100%');
  const capacity = 400000000000001n * 12n * 2n;
  expect(formatScorePercentRu(capacity - 1n, capacity)).toBe('>99,9%');
  expect(formatNumberRu(capacity - 1n).replace(/\s/g, '')).toBe('9600000000000023');
});
