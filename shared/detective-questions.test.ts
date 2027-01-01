import { expect, test } from 'bun:test';
import { hasQuestionForm } from './detective-tools.ts';

test('the English topic rule rejects opening auxiliaries and question words without a question mark', () => {
  for (const first of [
    'is',
    'are',
    'do',
    'does',
    'did',
    'can',
    'could',
    'have',
    'has',
    'would',
    'should',
    'who',
    'what',
    'which',
    'when',
    'where',
    'why',
    'how',
  ]) {
    expect(hasQuestionForm(`  “${first.toUpperCase()} the vehicles`)).toBe(true);
  }
  for (const text of [
    'A road? Or a path',
    'traffic lights？',
    'Isn’t there a sign',
    "Can't you see the road",
    'Whe\u200bre the poles are located',
    'Ｉｓ there a sign',
  ])
    expect(hasQuestionForm(text)).toBe(true);
});

test('an English topic may contain a question word later, or start with a longer word', () => {
  for (const text of [
    'island in the road',
    'areas of shadow',
    'doors and windows',
    'canopy over the shop',
    'white lines: where they end',
    'lettering on the sign',
    'road surface: how worn',
    'whatnot on display',
    'driveway: which side',
    'wheel arches',
  ])
    expect(hasQuestionForm(text)).toBe(false);
});
