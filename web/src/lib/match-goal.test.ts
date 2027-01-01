import { expect, test } from 'bun:test';
import { DEFAULT_SCORE_TARGET, DEFAULT_STARTING_HEALTH } from '../../../shared/storage-schemas';
import { formatNumber } from '../i18n/format';
import { endMatchPrompt, goalLabel, liveGoalLabel, roundTitle, spectatorLabel } from './match-goal';

const last = { roundNumber: 5, totalRounds: 5 };

test('legacy and explicit fixed games retain the final round and host count', () => {
  expect(goalLabel({})).toBe('');
  expect(goalLabel({ winCondition: 'rounds', startingHealth: 30 })).toBe('');
  expect(roundTitle(last)).toBe('Round 5 of 5');
  expect(spectatorLabel(last)).toBe('Spectating until the end of the match');
  expect(endMatchPrompt({}, 2, 5)).toBe('End match? 2 of 5 rounds played');
});

test('goals use active values, English plurals and shared defaults', () => {
  expect(goalLabel({ winCondition: 'damage' })).toContain(
    `${formatNumber(DEFAULT_STARTING_HEALTH)} HP`,
  );
  expect(goalLabel({ winCondition: 'score' })).toContain(formatNumber(DEFAULT_SCORE_TARGET));
  expect(goalLabel({ winCondition: 'score', scoreTarget: 21 })).toBe('First to 21 points');
  expect(goalLabel({ winCondition: 'score', scoreTarget: 11 })).toBe('First to 11 points');
  expect(goalLabel({ winCondition: 'damage', startingHealth: 100 })).toContain('100 HP');
});

test('dynamic games never announce dormant limits, even beyond the fixed maximum', () => {
  for (const winCondition of ['damage', 'score'] as const) {
    const extra = { ...last, winCondition, roundNumber: 21 };
    expect(roundTitle(extra)).toBe('Round 21');
    expect(spectatorLabel(extra)).toContain('If the match continues');
    expect(endMatchPrompt(extra, 21, 5)).toContain('21 rounds played. There will be no winner.');
    expect(endMatchPrompt({ ...extra, goalReached: true }, 21, 5)).toContain('Goal reached');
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
  expect(liveGoalLabel({ ...view, viewerId: 'out' })).toContain('Eliminated');
  expect(liveGoalLabel({ ...view, viewerId: 'late' })).toContain('Unranked');
  expect(liveGoalLabel({ ...view, viewerIsSpectator: true })).toBe('Damage');
});

test('withheld HP does not label the live viewer as outside the competition', () => {
  expect(liveGoalLabel({ winCondition: 'damage', viewerId: 'me', viewerIsSpectator: false })).toBe(
    'Damage',
  );
});

test('only match-long spectators are told they cannot join the next round', () => {
  const second = { roundNumber: 2, totalRounds: 3 };
  expect(spectatorLabel(second)).toBe('Spectating. You play next round.');
  expect(spectatorLabel({ ...second, viewerSpectatesUntilMatchEnd: true })).toBe(
    'Spectating until the end of the match',
  );
});
