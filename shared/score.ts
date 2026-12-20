import { normalizeLongitude } from './bot-tools.ts';
import {
  COUNTRY_SCORE_CAP_MAX,
  MAX_MATCH_ROUNDS,
  type RoundGrowthSettings,
  type CountryBonusSettings,
} from './storage-schemas.ts';

export const WORLD_DIAGONAL_KM = 14_916.862;
export const PERFECT_DISTANCE_KM = 0.025;
export const MAX_ROUND_SCORE = 5000;
const EARTH_RADIUS_KM = 6371;

export interface LatLng {
  lat: number;
  lng: number;
}

export function haversineDistanceKm(a: LatLng, b: LatLng): number {
  const toRad = (deg: number): number => (deg * Math.PI) / 180;
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLat = lat2 - lat1;
  const dLng = toRad(normalizeLongitude(b.lng) - normalizeLongitude(a.lng));
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function calculateRoundScore(distanceKm: number, diagonalKm: number): number {
  if (distanceKm < PERFECT_DISTANCE_KM) {
    return MAX_ROUND_SCORE;
  }
  const safeDiag = diagonalKm > 0 ? diagonalKm : WORLD_DIAGONAL_KM;
  const raw = Math.round(MAX_ROUND_SCORE * Math.exp((-10 * distanceKm) / safeDiag));
  return Math.max(0, Math.min(MAX_ROUND_SCORE, raw));
}

/**
 * How many times the round grows by the percent: 0 before the start round or with growth off. A
 * round number past the longest match (a damaged archive) grows no further, so the exponent stays small.
 */
export function roundGrowthSteps(roundNumber: number, settings: RoundGrowthSettings): number {
  if (!settings.roundGrowthEnabled) return 0;
  return Math.max(0, Math.min(MAX_MATCH_ROUNDS, roundNumber) - settings.roundGrowthStartRound + 1);
}

/** What a round's points are multiplied by, for display. Scoring uses `applyRoundGrowth`. */
export function roundGrowthFactor(roundNumber: number, settings: RoundGrowthSettings): number {
  return (1 + settings.roundGrowthPercent / 100) ** roundGrowthSteps(roundNumber, settings);
}

/**
 * Grows a round score by the percent once per step, rounding down once at the end: at 5 % the
 * 5000 maximum becomes 5250 in the first growing round and 5512 in the next. Integer arithmetic
 * keeps it exact; the cap keeps the sum of a whole match a safe integer.
 */
export function applyRoundGrowth(
  score: number,
  roundNumber: number,
  settings: RoundGrowthSettings,
): number {
  const steps = BigInt(roundGrowthSteps(roundNumber, settings));
  if (steps === 0n || score <= 0) return score;
  const grown =
    (BigInt(score) * BigInt(100 + settings.roundGrowthPercent) ** steps) / 100n ** steps;
  return grown > BigInt(COUNTRY_SCORE_CAP_MAX) ? COUNTRY_SCORE_CAP_MAX : Number(grown);
}

export function roundScoreMaximum(
  view: CountryBonusSettings & RoundGrowthSettings & { roundNumber: number },
): number {
  // As in createPinScorer, the country cap limits the bonus, never the base score.
  const boosted = view.countryBonusEnabled
    ? Math.min(view.countryScoreCap, Math.round(MAX_ROUND_SCORE * view.countryMultiplier))
    : MAX_ROUND_SCORE;
  return applyRoundGrowth(Math.max(MAX_ROUND_SCORE, boosted), view.roundNumber, view);
}

type RoundEntry = { roundScore: number; distanceKm: number | null; name: string };

export function compareRoundEntries(a: RoundEntry, b: RoundEntry): number {
  if (b.roundScore !== a.roundScore) return b.roundScore - a.roundScore;
  if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
  if (a.distanceKm !== null) return -1;
  if (b.distanceKm !== null) return 1;
  return a.name.localeCompare(b.name, 'ru');
}

export interface StandingMetrics {
  id: string;
  totalScore: number;
  answeredRounds: number;
  totalAnsweredDistanceKm: number;
}

export interface RankedStanding<T extends StandingMetrics> {
  rank: number;
  item: T;
}

export function compareStandings(a: StandingMetrics, b: StandingMetrics): number {
  if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
  if (b.answeredRounds !== a.answeredRounds) return b.answeredRounds - a.answeredRounds;
  return a.totalAnsweredDistanceKm - b.totalAnsweredDistanceKm;
}

export function rankStandings<T extends StandingMetrics>(items: readonly T[]): RankedStanding<T>[] {
  const sorted = [...items].sort(compareStandings);
  const ranked: RankedStanding<T>[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    if (!item) continue;
    const prev = ranked[i - 1];
    const tied =
      prev !== undefined &&
      prev.item.totalScore === item.totalScore &&
      prev.item.answeredRounds === item.answeredRounds &&
      Math.abs(prev.item.totalAnsweredDistanceKm - item.totalAnsweredDistanceKm) < 1e-6;
    ranked.push({
      rank: tied ? prev.rank : i + 1,
      item,
    });
  }
  return ranked;
}

export interface RoundSideInput {
  isAi: boolean;
  playedRound: boolean;
  score: number;
}

export interface HumanVsAiRound {
  humansMean: number | null;
  aiMean: number | null;
}

export interface HumanVsAiMatch {
  visible: boolean;
  humansTotal: number;
  aiTotal: number;
  perRound: HumanVsAiRound[];
}

export function computeHumanVsAiRound(entries: readonly RoundSideInput[]): HumanVsAiRound {
  const humans = entries.filter((e) => !e.isAi && e.playedRound);
  const bots = entries.filter((e) => e.isAi && e.playedRound);
  const humansMean =
    humans.length > 0
      ? Math.round(humans.reduce((acc, e) => acc + e.score, 0) / humans.length)
      : null;
  const aiMean =
    bots.length > 0 ? Math.round(bots.reduce((acc, e) => acc + e.score, 0) / bots.length) : null;
  return { humansMean, aiMean };
}

export function computeHumanVsAiMatch(
  rounds: readonly (readonly RoundSideInput[])[],
  hasHumanParticipant: boolean,
  hasAiParticipant: boolean,
): HumanVsAiMatch {
  const visible = hasHumanParticipant && hasAiParticipant;
  const perRound = rounds.map(computeHumanVsAiRound);
  let humansTotal = 0;
  let aiTotal = 0;
  for (const r of perRound) {
    humansTotal += r.humansMean ?? 0;
    aiTotal += r.aiMean ?? 0;
  }
  return { visible, humansTotal, aiTotal, perRound };
}
