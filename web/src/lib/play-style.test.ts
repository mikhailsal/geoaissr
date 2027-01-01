import { expect, test } from 'bun:test';
import { RUSSIAN } from '../i18n/russian';
import {
  DETECTIVE_BUDGET_HINT,
  detectiveFrameNote,
  fallbackNote,
  minBudgetSec,
  playedStyle,
  styleSuffix,
} from './play-style';

const DETECTIVE = { playStyle: 'detective', budgetSec: 120 } as const;

test('a Detective needs 90 s of budget, an Intuit 60 s', () => {
  expect(minBudgetSec(DETECTIVE)).toBe(90);
  expect(minBudgetSec({ ...DETECTIVE, playStyle: 'intuit' })).toBe(60);
  expect(minBudgetSec({ budgetSec: 60 })).toBe(60);
  expect(DETECTIVE_BUDGET_HINT).toBe('Detective needs at least 90 s');
});

test('a slot that plays what it is set to has no note', () => {
  expect(playedStyle(DETECTIVE, 120)).toBe('detective');
  expect(fallbackNote(DETECTIVE, 120)).toBeNull();
  expect(playedStyle({ budgetSec: 60 }, 60)).toBe('intuit');
  expect(fallbackNote({ budgetSec: 60 }, 60)).toBeNull();
});

test('a Detective that will play Intuit says why', () => {
  expect(playedStyle(DETECTIVE, 60)).toBe('intuit');
  expect(fallbackNote(DETECTIVE, 60)).toBe(
    'The round lasts 60 s, but Detective needs at least 90 s. This AI will play as Intuit for this match.',
  );
});

test('the lobby line names the eyes only when they run on another model', () => {
  const slot = {
    ...DETECTIVE,
    harness: 'claude',
    model: 'claude-opus-5-5',
    effort: 'high',
  } as const;
  expect(styleSuffix(slot, 120)).toBe(' · Detective');
  const split = { ...slot, eyes: { harness: 'codex', model: 'gpt-6-luna' } } as const;
  expect(styleSuffix(split, 120)).toBe(' · Detective, eyes: codex · gpt-6-luna');
  expect(styleSuffix(split, 60)).toBe('');
  expect(styleSuffix({ ...split, playStyle: 'intuit' }, 120)).toBe('');
});

// Value: protects=the editor explains one-frame cooperation without claiming a style fallback;
// fails_when=normal games or a bot that won't play Detective get the NMPZ note; seam=UI style text.
test('NMPZ explains the shared frame only when both Detective roles will play', () => {
  expect(detectiveFrameNote(DETECTIVE, 120, true)).toBe(
    'In NMPZ, the eyes describe one shared frame and the brain places the pin from that description.',
  );
  expect(detectiveFrameNote(DETECTIVE, 120, false)).toBeNull();
  expect(detectiveFrameNote(DETECTIVE, 60, true)).toBeNull();
  expect(detectiveFrameNote({ ...DETECTIVE, playStyle: 'intuit' }, 120, true)).toBeNull();
});

test('Russian Detective notes retain the round and minimum budgets', () => {
  const { minBudgetHint, fallbackBudget } = RUSSIAN.playStyle;
  expect(minBudgetHint(90)).toBe('Детективу нужно не меньше 90 с');
  expect(fallbackBudget(60, 90)).toBe(
    'Раунд длится 60 с, а Детективу нужно не меньше 90 с: в этой партии бот сыграет как Интуит',
  );
});
