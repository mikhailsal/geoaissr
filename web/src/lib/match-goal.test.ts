import { expect, test } from 'bun:test';
import { DEFAULT_SCORE_TARGET, DEFAULT_STARTING_HEALTH } from '../../../shared/storage-schemas';
import { formatNumberRu } from '../i18n/format';
import { endMatchPrompt, goalLabel, liveGoalLabel, roundTitle, spectatorLabel } from './match-goal';

const last = { roundNumber: 5, totalRounds: 5 };

test('legacy and explicit fixed games retain the final round and host count', () => {
  expect(goalLabel({})).toBe('');
  expect(goalLabel({ winCondition: 'rounds', startingHealth: 30 })).toBe('');
  expect(roundTitle(last)).toBe('раунд 5 из 5');
  expect(spectatorLabel(last)).toBe('Вы зритель до конца партии');
  expect(endMatchPrompt({}, 2, 5)).toBe('Завершить? Сыграно 2 из 5 раундов');
});

test('goals use active values, Russian cases and shared defaults', () => {
  expect(goalLabel({ winCondition: 'damage' })).toContain(
    `${formatNumberRu(DEFAULT_STARTING_HEALTH)} HP`,
  );
  expect(goalLabel({ winCondition: 'score' })).toContain(formatNumberRu(DEFAULT_SCORE_TARGET));
  expect(goalLabel({ winCondition: 'score', scoreTarget: 21 })).toBe('До 21 очка');
  expect(goalLabel({ winCondition: 'score', scoreTarget: 11 })).toBe('До 11 очков');
  expect(goalLabel({ winCondition: 'damage', startingHealth: 100 })).toContain('100 HP');
});

test('dynamic games never announce dormant limits, even beyond the fixed maximum', () => {
  for (const winCondition of ['damage', 'score'] as const) {
    const extra = { ...last, winCondition, roundNumber: 21 };
    expect(roundTitle(extra)).toBe('раунд 21');
    expect(spectatorLabel(extra)).toContain('Если игра продолжится');
    expect(endMatchPrompt(extra, 21, 5)).toContain('21 раунд. Победителя не будет.');
    expect(endMatchPrompt({ ...extra, goalReached: true }, 21, 5)).toContain('Цель достигнута');
  }
});

test('live health distinguishes the viewer, a knockout, a late seat and a spectator', () => {
  const view = {
    winCondition: 'damage' as const,
    viewerId: 'me',
    viewerIsSpectator: false,
    damage: [
      { id: 'other', health: 90, damage: 0, rank: 1, score: 60 },
      { id: 'me', health: 40, damage: 50, rank: 2, score: 10 },
      { id: 'out', health: 0, damage: 0, rank: 3, score: 0 },
    ],
  };
  expect(liveGoalLabel(view)).toBe('40 HP');
  expect(liveGoalLabel({ ...view, viewerId: 'out' })).toContain('Выбыли');
  expect(liveGoalLabel({ ...view, viewerId: 'late' })).toContain('Вне зачёта');
  expect(liveGoalLabel({ ...view, viewerIsSpectator: true })).toBe('На выбывание');
});

test('withheld HP does not label the live viewer as outside the competition', () => {
  expect(liveGoalLabel({ winCondition: 'damage', viewerId: 'me', viewerIsSpectator: false })).toBe(
    'На выбывание',
  );
});

test('only match-long spectators are told they cannot join the next round', () => {
  const second = { roundNumber: 2, totalRounds: 3 };
  expect(spectatorLabel(second)).toBe('Вы зритель. Играете со следующего раунда');
  expect(spectatorLabel({ ...second, viewerSpectatesUntilMatchEnd: true })).toBe(
    'Вы зритель до конца партии',
  );
});
