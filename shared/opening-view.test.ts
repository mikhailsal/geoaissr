import { expect, test } from 'bun:test';
import { clientMessageSchema } from './protocol.ts';

const report = {
  type: 'view_rendered' as const,
  seq: 1,
  matchId: 'match',
  gen: 3,
  roundNumber: 1,
  heading: 137,
  pitch: 0,
  horizontalFov: 90,
};

test('render receipt needs the complete round identity and finite opening geometry', () => {
  expect(clientMessageSchema.parse(report)).toEqual(report);
  for (const edit of [
    { matchId: '' },
    { gen: undefined },
    { gen: 1.5 },
    { roundNumber: 0 },
    { heading: -1 },
    { heading: 360 },
    { pitch: Infinity },
    { horizontalFov: 0 },
    { horizontalFov: 181 },
  ]) {
    expect(clientMessageSchema.safeParse({ ...report, ...edit }).success).toBe(false);
  }
});

test('a client cannot attach a participant, scene or time to the render receipt', () => {
  expect(
    clientMessageSchema.parse({
      ...report,
      profileId: 'other',
      playerId: 'other',
      panoId: 'other',
      exposedAtMs: 0,
    }),
  ).toEqual(report);
});
