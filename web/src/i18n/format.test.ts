import { expect, test } from 'bun:test';
import {
  formatDistance,
  formatNumber,
  formatPercent,
  formatPoints,
  formatRounds,
  formatScorePercent,
  formatSecondsOnly,
  formatTimerClock,
  formatTurns,
  participantDisplayAria,
  pluralizeRu,
  russianFormat,
} from './format.ts';

test('English is the default for counts, units and participant labels', () => {
  expect(formatRounds(1)).toBe('1 round');
  expect(formatRounds(2)).toBe('2 rounds');
  expect(formatRounds(5)).toBe('5 rounds');
  expect(formatRounds(21)).toBe('21 rounds');
  expect(formatPoints(4872)).toBe('4,872 points');
  expect(formatPoints(5000)).toBe('5,000 points');
  expect(formatPoints(1.2)).toBe('1 point');
  expect(formatTurns(0)).toBe('0 turns');
  expect(formatTurns(1)).toBe('1 turn');
  expect(formatTurns(4)).toBe('4 turns');
  expect(formatDistance(0.84)).toBe('840 m');
  expect(formatDistance(12345.4)).toBe('12,345 km');
  expect(formatSecondsOnly(2.7)).toBe('3 s');
  expect(participantDisplayAria('Лена', true)).toBe('Лена, AI');
  expect(participantDisplayAria('Лена', false)).toBe('Лена');
});

test('English percentages use a decimal point even for close calls', () => {
  expect(formatPercent(10.25)).toBe('10.3');
  expect(formatScorePercent(0, 0)).toBe('—');
  expect(formatScorePercent(0, 5000)).toBe('0%');
  expect(formatScorePercent(1, 5000)).toBe('<0.1%');
  expect(formatScorePercent(38043, 62886)).toBe('60.5%');
  expect(formatScorePercent(38043 + 34263 + 34148, 62886 * 3)).toBe('56.4%');
  expect(formatScorePercent(4999, 5000)).toBe('>99.9%');
  expect(formatScorePercent(5000, 5000)).toBe('100%');
  const capacity = 400000000000001n * 12n * 2n;
  expect(formatScorePercent(capacity - 1n, capacity)).toBe('>99.9%');
  expect(formatNumber(capacity - 1n)).toBe('9,600,000,000,000,023');
});

test('Russian pluralization formats rounds, points, and turns correctly', () => {
  const { formatRounds, formatPoints, formatTurns } = russianFormat;
  expect(pluralizeRu(31, 'игрок', 'игрока', 'игроков')).toBe('31 игрок');
  expect(formatRounds(1)).toBe('1 раунд');
  expect(formatRounds(2)).toBe('2 раунда');
  expect(formatRounds(5)).toBe('5 раундов');
  expect(formatRounds(21)).toBe('21 раунд');

  expect(formatPoints(4872)).toMatch(/^4[\s\u00a0\u202f]872 очка$/);
  expect(formatPoints(5000)).toMatch(/^5[\s\u00a0\u202f]000 очков$/);
  expect(formatPoints(1)).toBe('1 очко');

  expect(formatTurns(0)).toBe('0 ходов');
  expect(formatTurns(1)).toBe('1 ход');
  expect(formatTurns(4)).toBe('4 хода');
});

test('distance and timer formatting match specification', () => {
  const { formatDistance, formatSecondsOnly, participantDisplayAria } = russianFormat;
  expect(formatSecondsOnly(2.7)).toBe('3 с');
  expect(participantDisplayAria('Лена', true)).toBe('Лена, ИИ');
  expect(participantDisplayAria('Лена', false)).toBe('Лена');
  expect(formatDistance(0.84)).toBe('840 м');
  expect(formatDistance(12345.4)).toMatch(/^12[\s\u00a0\u202f]345 км$/);
  expect(formatTimerClock(72_000)).toBe('1:12');
  expect(formatTimerClock(4_100)).toBe('0:05');
  expect(formatTimerClock(-500)).toBe('0:00');
});

test('score percentages use the full score and distinguish close calls from perfect results', () => {
  const { formatScorePercent, formatNumber } = russianFormat;
  expect(formatScorePercent(0, 0)).toBe('—');
  expect(formatScorePercent(0, 5000)).toBe('0%');
  expect(formatScorePercent(1, 5000)).toBe('<0,1%');
  expect(formatScorePercent(38043, 62886)).toBe('60,5%');
  expect(formatScorePercent(38043 + 34263 + 34148, 62886 * 3)).toBe('56,4%');
  expect(formatScorePercent(4999, 5000)).toBe('>99,9%');
  expect(formatScorePercent(5000, 5000)).toBe('100%');
  const capacity = 400000000000001n * 12n * 2n;
  expect(formatScorePercent(capacity - 1n, capacity)).toBe('>99,9%');
  expect(formatNumber(capacity - 1n).replace(/\s/g, '')).toBe('9600000000000023');
});
