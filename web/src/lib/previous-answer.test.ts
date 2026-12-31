import { expect, test } from 'bun:test';
import type { Previous } from '../../../shared/dejavu';
import { previousAnswer } from './previous-answer';

const prior: Previous = {
  seenAtMs: Date.UTC(2026, 3, 12, 10),
  pin: { lat: 49, lng: 26 },
  distanceKm: 1842,
  camera: { mode: 'blink', movement: 'stationary', seconds: 3 },
  outcome: 'confirmed',
};

test('previous Blink labels use the drawn restrictions and the started second', () => {
  for (const [elapsedMs, second] of [
    [0, 1],
    [16400, 17],
    [17000, 17],
    [17001, 18],
  ] as const) {
    expect(previousAnswer({ ...prior, elapsedMs }, 36).context).toBe(
      `Blink · 3 с · Без движения · ответ на ${second}-й секунде`,
    );
  }
});

test('the change is now minus then, in kilometres, before rounding', () => {
  const better = previousAnswer(prior, 36);
  expect(better.then.replace(/\s/g, ' ')).toBe('1 842 км');
  expect(better.now).toBe('36 км');
  expect(better.change?.replace(/\s/g, ' ')).toBe('−1 806 км');
  expect(previousAnswer(prior, 1842.125).change).toBe('+0,125 км');
  expect(previousAnswer(prior, 1842).change).toBe('0 км');
});

test('an unanswered attempt has no invented distance, elapsed time or change', () => {
  const missing = previousAnswer({ ...prior, outcome: 'none', pin: null, distanceKm: null }, 1);
  expect(missing.then).toBe('Без ответа');
  expect(missing.context).toBe('Blink · 3 с · Без движения');
  expect(missing.change).toBeNull();
  const automatic = previousAnswer(
    { ...prior, camera: { mode: 'nmpz' }, outcome: 'automatic' },
    null,
  );
  expect(automatic.now).toBe('Без ответа');
  expect(automatic.context).toBe('NMPZ · Автозачёт');
  expect(automatic.change).toBeNull();
});

test('partial archive details do not imply a timeout or a new camera', () => {
  const unknown = { ...prior, camera: undefined, outcome: undefined };
  expect(previousAnswer(unknown, 0).context).toBe('Режим неизвестен · Время неизвестно');
  expect(previousAnswer({ ...unknown, elapsedMs: 1200 }, 0).context).toBe(
    'Режим неизвестен · ответ на 2-й секунде',
  );
  expect(previousAnswer({ ...prior, camera: { mode: 'blink', seconds: 4 } }, 0).context).toBe(
    'Blink · 4 с · Время неизвестно',
  );
});

test('a verified confirmation without its final answer keeps its time but not a distance', () => {
  const previous = { ...prior, pin: null, distanceKm: null, elapsedMs: 16400 };
  const comparison = previousAnswer(previous, 10);
  expect(comparison.then).toBe('Расстояние неизвестно');
  expect(comparison.change).toBeNull();
  expect(comparison.context).toContain('ответ на 17-й секунде');
  expect(
    previousAnswer({ ...previous, outcome: 'automatic', elapsedMs: undefined }, 10).context,
  ).toContain('Автозачёт');
});
