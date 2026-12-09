import { expect, test } from 'bun:test';
import type { BotJournal } from './bot-journal.ts';
import {
  appendGuessPoint,
  botGuessTrail,
  MAX_GUESS_TRAIL_POINTS,
  privateGuessTrailSchema,
} from './guess-trail.ts';

const first = { lat: 1, lng: 180 };
const next = { lat: 2, lng: 1 };
const final = { lat: 3, lng: 2 };

test('trails skip repeated coordinates and retain the first and newest points at the cap', () => {
  let trail = appendGuessPoint([], first);
  expect(appendGuessPoint(trail, { lat: 1, lng: -180 })).toBe(trail);
  for (let lng = 0; lng < MAX_GUESS_TRAIL_POINTS + 5; lng++) {
    trail = appendGuessPoint(trail, { lat: 0, lng });
  }
  expect(trail).toHaveLength(MAX_GUESS_TRAIL_POINTS);
  expect(trail[0]).toEqual(first);
  expect(trail[1]).toEqual({ lat: 0, lng: 6 });
  expect(trail.at(-1)).toEqual({ lat: 0, lng: MAX_GUESS_TRAIL_POINTS + 4 });
});

test('bot trails connect checkpoints to the scored pin, including a scored fallback', () => {
  const journal: BotJournal = {
    steps: [first, undefined, next, next].map((currentGuess, index) => ({
      index,
      kind: 'look',
      frames: [],
      atMs: index,
      findingState: 'recorded',
      currentGuess,
    })),
  };
  expect(botGuessTrail(journal, final)).toEqual([first, next, final]);
  expect(botGuessTrail(journal, next)).toEqual([first, next]);
  expect(botGuessTrail(journal, { lat: null, lng: null })).toBeUndefined();
  expect(botGuessTrail({ steps: [] }, final)).toBeUndefined();
});

test('the archive rejects one-point trails, out-of-range coordinates and oversized trails', () => {
  expect(privateGuessTrailSchema.parse([first, next])).toEqual([first, next]);
  expect(privateGuessTrailSchema.safeParse([first]).success).toBe(false);
  expect(privateGuessTrailSchema.safeParse([first, { lat: 91, lng: 0 }]).success).toBe(false);
  expect(
    privateGuessTrailSchema.safeParse(Array(MAX_GUESS_TRAIL_POINTS + 1).fill(first)).success,
  ).toBe(false);
});
