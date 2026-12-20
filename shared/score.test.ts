import { expect, test } from 'bun:test';
import {
  MAX_ROUND_SCORE,
  WORLD_DIAGONAL_KM,
  applyRoundGrowth,
  calculateRoundScore,
  computeHumanVsAiMatch,
  computeHumanVsAiRound,
  haversineDistanceKm,
  rankStandings,
  roundGrowthFactor,
  roundGrowthSteps,
  roundScoreMaximum,
} from './score.ts';
import { COUNTRY_SCORE_CAP_MAX, MAX_MATCH_ROUNDS } from './storage-schemas.ts';
import { finalGuessInputSchema, parseGuessInput, personalityTextSchema } from './bot-tools.ts';

test('calculateRoundScore awards 5000 under 25m and decays exponentially', () => {
  expect(calculateRoundScore(0, WORLD_DIAGONAL_KM)).toBe(5000);
  expect(calculateRoundScore(0.024, WORLD_DIAGONAL_KM)).toBe(5000);
  const at1000 = calculateRoundScore(1000, WORLD_DIAGONAL_KM);
  expect(at1000).toBe(Math.round(5000 * Math.exp((-10 * 1000) / WORLD_DIAGONAL_KM)));
});

test('haversineDistanceKm computes great-circle distance across antimeridian', () => {
  const d = haversineDistanceKm({ lat: 0, lng: 179.5 }, { lat: 0, lng: -179.5 });
  expect(d).toBeGreaterThan(100);
  expect(d).toBeLessThan(120);
});

test('rankStandings breaks ties by answeredRounds then distance and shares exact ties', () => {
  const ranked = rankStandings([
    { id: 'c', totalScore: 5000, answeredRounds: 1, totalAnsweredDistanceKm: 10 },
    { id: 'a', totalScore: 5000, answeredRounds: 2, totalAnsweredDistanceKm: 50 },
    { id: 'b', totalScore: 5000, answeredRounds: 2, totalAnsweredDistanceKm: 50 },
    { id: 'd', totalScore: 5000, answeredRounds: 2, totalAnsweredDistanceKm: 80 },
  ]);
  expect(ranked.map((r) => [r.rank, r.item.id])).toEqual([
    [1, 'a'],
    [1, 'b'],
    [3, 'd'],
    [4, 'c'],
  ]);
});

test('computeHumanVsAiRound excludes spectators and counts unanswered as 0', () => {
  const r = computeHumanVsAiRound([
    { isAi: false, playedRound: true, score: 4000 },
    { isAi: false, playedRound: true, score: 0 },
    { isAi: false, playedRound: false, score: 0 },
    { isAi: true, playedRound: true, score: 3000 },
    { isAi: true, playedRound: true, score: 0 },
  ]);
  expect(r.humansMean).toBe(2000);
  expect(r.aiMean).toBe(1500);
});

test('computeHumanVsAiMatch hides when one side is absent and sums round means', () => {
  const hidden = computeHumanVsAiMatch(
    [[{ isAi: false, playedRound: true, score: 4000 }]],
    true,
    false,
  );
  expect(hidden.visible).toBe(false);

  const visible = computeHumanVsAiMatch(
    [
      [
        { isAi: false, playedRound: true, score: 4000 },
        { isAi: true, playedRound: true, score: 3000 },
      ],
      [
        { isAi: false, playedRound: true, score: 2000 },
        { isAi: true, playedRound: true, score: 4000 },
      ],
    ],
    true,
    true,
  );
  expect(visible.visible).toBe(true);
  expect(visible.humansTotal).toBe(6000);
  expect(visible.aiTotal).toBe(7000);
});

// protects=strict final schema and tolerant ingress bounds; fails_when=invalid coordinates or empty summaries pass, or text exceeds its limit; no_claim=does not test model compliance
test('strict final schema and tolerant ingress retain coordinate and text bounds', () => {
  const structured = { summary: 'France', finding: 'Road signs', lat: 55, lng: 190 };
  expect(finalGuessInputSchema.safeParse({ ...structured, lat: 91 }).success).toBe(false);
  expect(finalGuessInputSchema.safeParse({ ...structured, summary: '   ' }).success).toBe(false);
  expect(finalGuessInputSchema.safeParse({ ...structured, conclusion: 'old' }).success).toBe(false);
  const norm = parseGuessInput({
    lat: 55,
    lng: 190,
    summary: 'x'.repeat(700),
    quip: 'q'.repeat(200),
  });
  expect(norm?.lng).toBe(-170);
  expect(norm?.summary).toHaveLength(600);
  expect(norm?.quip).toHaveLength(120);
  expect(parseGuessInput({ lat: 91, lng: 0, summary: 'x' })).toBeUndefined();
  expect(parseGuessInput({ lat: 10, lng: 0, summary: '   ' })?.explanation).toBe('');
});

test('personalityTextSchema rejects newlines and >200 chars', () => {
  expect(personalityTextSchema.safeParse('hello\nworld').success).toBe(false);
  expect(personalityTextSchema.safeParse('a'.repeat(201)).success).toBe(false);
  expect(personalityTextSchema.safeParse('Говори как профессор географии').success).toBe(true);
});

const growth = (percent: number, startRound: number, enabled = true) => ({
  roundGrowthEnabled: enabled,
  roundGrowthPercent: percent,
  roundGrowthStartRound: startRound,
});

// Value: protects=each growing round adds the percent to the previous round's maximum, from the
// chosen round on; fails_when=growth starts a round early or late, compounds on round 1, or rounds
// up (the owner's example: 5000, 5250, 5512 at 5 %); why_new=round growth is a new setting;
// seam=none; no_claim=the room engine (round-growth.test.ts)
test('round growth compounds the percent from the start round and rounds down', () => {
  const maxima = (settings: ReturnType<typeof growth>) =>
    [1, 2, 3, 4, 5, 6].map((round) => applyRoundGrowth(MAX_ROUND_SCORE, round, settings));
  expect(maxima(growth(5, 2))).toEqual([5000, 5250, 5512, 5788, 6077, 6381]);
  expect(maxima(growth(5, 5))).toEqual([5000, 5000, 5000, 5000, 5250, 5512]);
  expect(maxima(growth(5, 2, false))).toEqual([5000, 5000, 5000, 5000, 5000, 5000]);
  expect(applyRoundGrowth(1234, 3, growth(10, 2))).toBe(1493);
  expect(applyRoundGrowth(0, 6, growth(50, 2))).toBe(0);
  expect(roundGrowthFactor(1, growth(5, 2))).toBe(1);
  expect(roundGrowthFactor(3, growth(10, 2))).toBeCloseTo(1.21, 12);
});

// Value: protects=the largest growth on the largest score still sums to a safe integer over a
// whole match; fails_when=a grown round score passes the per-round cap; why_new=growth multiplies
// scores the country cap used to bound; seam=none; no_claim=the lobby input limits
test('round growth never passes the per-round cap', () => {
  const grown = applyRoundGrowth(COUNTRY_SCORE_CAP_MAX, MAX_MATCH_ROUNDS, growth(100, 2));
  expect(grown).toBe(COUNTRY_SCORE_CAP_MAX);
  expect(Number.isSafeInteger(grown * MAX_MATCH_ROUNDS)).toBe(true);
});

// Value: protects=a damaged archive with a huge round number still renders its replay; fails_when=the round number reaches the BigInt exponent unbounded (RangeError or a hang); why_new=archived round numbers have no upper bound; seam=none; no_claim=the archive schema
test('a round number past the longest match grows no further', () => {
  const settings = growth(5, 2);
  expect(roundGrowthSteps(1_000_000_000, settings)).toBe(
    roundGrowthSteps(MAX_MATCH_ROUNDS, settings),
  );
  expect(applyRoundGrowth(MAX_ROUND_SCORE, 1_000_000_000, settings)).toBe(
    applyRoundGrowth(MAX_ROUND_SCORE, MAX_MATCH_ROUNDS, settings),
  );
  expect(Number.isFinite(roundGrowthFactor(1_000_000_000, growth(100, 2)))).toBe(true);
});

const maximumSettings = {
  countryBonusEnabled: true,
  countryMultiplier: 1.3,
  countryScoreCap: 6000,
  roundGrowthEnabled: true,
  roundGrowthStartRound: 2,
  roundGrowthPercent: 5,
  roundNumber: 3,
};

test('country cap limits the bonus before growth but cannot lower a perfect score', () => {
  expect(roundScoreMaximum(maximumSettings)).toBe(6615);
  expect(roundScoreMaximum({ ...maximumSettings, countryScoreCap: 4000 })).toBe(5512);
  expect(roundScoreMaximum({ ...maximumSettings, countryBonusEnabled: false })).toBe(5512);
});

test('a high cap does not award more than the rounded multiplier allows', () => {
  const highCap = { ...maximumSettings, countryScoreCap: 10000, countryMultiplier: 1.30015 };
  expect(roundScoreMaximum({ ...highCap, roundNumber: 1 })).toBe(6501);
  expect(roundScoreMaximum({ ...highCap, roundGrowthEnabled: false })).toBe(6501);
});
