import { expect, test } from 'bun:test';
import { clientMessageSchema, lobbySettingsPatchSchema } from './protocol.ts';
import {
  COUNTRY_SCORE_CAP_MAX,
  MAX_MATCH_ROUNDS,
  PUSH_SECONDS_MAX,
  PUSH_SECONDS_MIN,
  ROUND_GROWTH_PERCENT_MAX,
} from './storage-schemas.ts';

test('lobby country bonus keeps fractional multipliers and accepts a cap above the base maximum', () => {
  const patch = { countryBonusEnabled: true, countryMultiplier: 1.35, countryScoreCap: 6000 };
  expect(lobbySettingsPatchSchema.parse(patch)).toEqual(patch);
  for (const countryMultiplier of [0.9, Infinity, NaN]) {
    expect(lobbySettingsPatchSchema.safeParse({ countryMultiplier }).success).toBe(false);
  }
  for (const countryScoreCap of [-1, 3000.5, COUNTRY_SCORE_CAP_MAX + 1]) {
    expect(lobbySettingsPatchSchema.safeParse({ countryScoreCap }).success).toBe(false);
  }
});

// Value: protects=the wire takes a whole-number percent and a start round from 2 to the last
// possible round; fails_when=a fractional, zero or huge percent, or growth from round 1, reaches the
// engine; why_new=round growth is a new setting; seam=none; no_claim=the lobby inputs
test('lobby round growth accepts a whole percent and a start round after the first', () => {
  const patch = {
    roundGrowthEnabled: true,
    roundGrowthPercent: ROUND_GROWTH_PERCENT_MAX,
    roundGrowthStartRound: MAX_MATCH_ROUNDS,
  };
  expect(lobbySettingsPatchSchema.parse(patch)).toEqual(patch);
  for (const roundGrowthPercent of [0, 2.5, ROUND_GROWTH_PERCENT_MAX + 1, NaN]) {
    expect(lobbySettingsPatchSchema.safeParse({ roundGrowthPercent }).success).toBe(false);
  }
  for (const roundGrowthStartRound of [1, 2.5, MAX_MATCH_ROUNDS + 1]) {
    expect(lobbySettingsPatchSchema.safeParse({ roundGrowthStartRound }).success).toBe(false);
  }
});

test('lobby push seconds accepts integer bounds and rejects invalid values', () => {
  expect(lobbySettingsPatchSchema.parse({ pushSeconds: PUSH_SECONDS_MIN })).toEqual({
    pushSeconds: PUSH_SECONDS_MIN,
  });
  expect(lobbySettingsPatchSchema.parse({ pushSeconds: PUSH_SECONDS_MAX })).toEqual({
    pushSeconds: PUSH_SECONDS_MAX,
  });
  expect(lobbySettingsPatchSchema.safeParse({ pushSeconds: PUSH_SECONDS_MIN - 1 }).success).toBe(
    false,
  );
  expect(lobbySettingsPatchSchema.safeParse({ pushSeconds: PUSH_SECONDS_MAX + 1 }).success).toBe(
    false,
  );
  expect(lobbySettingsPatchSchema.safeParse({ pushSeconds: 1.5 }).success).toBe(false);
});

// Value: protects=the wire accepts ready_next with the next_round shape and rejects a missing or
// zero round number; fails_when=the enum drops ready_next, or ready_next stops needing roundNumber;
// why_new=no test parsed next_round or ready_next messages; seam=none;
// no_claim=server forwarding (ws-actions, exercised by web/tests/ready-next.spec.ts).
test('ready_next parses like next_round and needs a positive round number', () => {
  for (const type of ['next_round', 'ready_next']) {
    expect(clientMessageSchema.safeParse({ type, seq: 1, roundNumber: 2 }).success).toBe(true);
    expect(clientMessageSchema.safeParse({ type, seq: 1 }).success).toBe(false);
    expect(clientMessageSchema.safeParse({ type, seq: 1, roundNumber: 0 }).success).toBe(false);
  }
});

// Value: protects=the wire accepts «В лобби» with or without force and «Готов» on the final screen
// with its gen, and still accepts the plain play_again older clients send; fails_when=play_again
// is dropped from the union or ready_lobby loses its gen; why_new=the final screen's «Готов» is
// new; seam=none; no_claim=server forwarding (exercised by web/tests/ready-next.spec.ts).
test('play_again and ready_lobby parse with their optional fields', () => {
  for (const msg of [
    { type: 'play_again', seq: 1 },
    { type: 'play_again', seq: 1, force: true },
    { type: 'ready_lobby', seq: 1, gen: 7 },
  ]) {
    expect(clientMessageSchema.safeParse(msg).success).toBe(true);
  }
  expect(clientMessageSchema.safeParse({ type: 'ready_lobby', seq: 1, gen: -1 }).success).toBe(
    false,
  );
});
