import { stats } from '../i18n/statistics';
import { locale } from '../i18n/locale';
import { countryLabel } from '../i18n/geography';
import { isCompletedMatch, isDynamicGoal } from '../../../shared/match-goals';
import { statisticsFailure } from '../i18n/service';
import { mapTitle } from './ghost';
import type { RegionId } from '../../../shared/region-ids';
import { getRegionDiagonalKm, isKnownRegion } from '../../../shared/regions';
import { calculateRoundScore } from '../../../shared/score';
import {
  encodeStatisticsViewer,
  statisticsCameraModes,
  statisticsViewerHeader,
  type StatisticsMode,
  type StatisticsPlayer,
  type StatisticsMatch,
  type StatisticsMatchDetail,
  type StatisticsOverview,
  type StatisticsUpdate,
} from '../../../shared/statistics';
import {
  MAX_MATCH_ROUNDS,
  type ArchivedAnswer,
  type MatchGoalSettings,
} from '../../../shared/storage-schemas';
import { formatNumber, formatRounds, formatSecondsOnly } from '../i18n/format';
import { goalLabel } from './match-goal';

export interface TrendRange {
  limit: number;
  loading: boolean;
  error: boolean;
  select: (count: number) => void;
}

// Keep the archive's primary order (viewer first, then most games). Break ties in the UI locale.
export function displayPlayers(players: StatisticsPlayer[]): StatisticsPlayer[] {
  return [...players].sort(
    (a, b) =>
      Number(b.id === 'self') - Number(a.id === 'self') ||
      b.games - a.games ||
      a.name.localeCompare(b.name, locale),
  );
}

export function compareCountries(a: string, b: string): number {
  return countryLabel(a).localeCompare(countryLabel(b), locale);
}

const matchDate = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });

export function formatMatchDate(iso: string): string {
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? matchDate.format(date) : stats.unknownDate;
}

export function formatStatsMode(mode: StatisticsMode & MatchGoalSettings): string {
  const cameras = statisticsCameraModes(mode);
  const moving = stats.moving;
  const stationary = stats.stationary;
  const movement = mode.blinkNmpz ? 'NMPZ' : mode.blinkMoveEnabled === false ? stationary : moving;
  const time = mode.blinkSeconds ? ` · ${formatSecondsOnly(mode.blinkSeconds)}` : '';
  const unknownMovement =
    cameras.length > 1 && !mode.blinkNmpz && mode.blinkMoveEnabled === undefined;
  const blink = unknownMovement ? `Blink${time}` : `Blink${time} · ${movement}`;
  const labels = { moving, stationary, nmpz: 'NMPZ', blink };
  const selection = cameras.map((camera) => labels[camera]).join(', ');
  const map = [goalLabel(mode), mapTitle(mode)].filter(Boolean).join(' · ');
  if (cameras.length === 1) return `${map} · ${selection}`;
  const order = mode.cameraShuffle ? stats.shuffle : stats.ordered;
  return `${map} · ${order}: ${selection}`;
}

export function formatStatsRounds(
  game: StatisticsMatch,
  style: 'count' | 'full' | 'sidebar' = 'full',
): string {
  const { playedRounds, plannedRounds } = game;
  const count = style === 'full' ? formatRounds(playedRounds) : formatNumber(playedRounds);
  if (isDynamicGoal(game)) {
    const rounds = style === 'sidebar' ? formatRounds(playedRounds) : count;
    return isCompletedMatch(game) ? rounds : `${rounds} · ${stats.interrupted}`;
  }
  if (playedRounds < plannedRounds) return `${count} ${stats.outOf} ${formatNumber(plannedRounds)}`;
  return style === 'sidebar' ? '' : count;
}

export function formatStatsPlace(
  game: StatisticsMatch,
  style: 'short' | 'full' | 'viewer' = 'short',
): string {
  const viewer = style === 'viewer' ? game.viewer : undefined;
  const rank = viewer?.rank ?? game.rank;
  if (game.winCondition === 'damage' && game.damage) {
    // The selected subject's public summary has no seat id. Practice ranks follow the field.
    const competing = viewer
      ? game.damage.some(({ id }) => id === viewer.id)
      : rank <= game.damage.length;
    if (!competing) return stats.unranked;
  }
  return style === 'full' ? stats.place(rank) : `#${rank}`;
}

export function archiveRoundNumbers(
  match: MatchGoalSettings & { playedRounds: number; rounds: readonly { roundNumber: number }[] },
): number[] {
  const count = match.playedRounds;
  if (!Number.isSafeInteger(count) || count <= 0) return [];
  if (count > MAX_MATCH_ROUNDS) {
    if (!isDynamicGoal(match)) return [];
    // Avoid allocating from an unbounded declared length in a damaged archive.
    if (match.rounds.length < count) {
      return match.rounds.map(({ roundNumber }) => roundNumber);
    }
  }
  return Array.from({ length: count }, (_, i) => i + 1);
}

export function archivedCountryBonusPoints(
  answer: ArchivedAnswer,
  isAi: boolean,
  region: RegionId,
): number | undefined {
  if (answer.countryBonusPoints !== undefined) return answer.countryBonusPoints;
  // Before bots were eligible, their saved scores could include round growth alone.
  if (isAi || answer.growthPoints) return undefined;
  if (answer.correctCountry !== true || answer.distanceKm === null || !isKnownRegion(region)) {
    return undefined;
  }

  // Earlier archives store the distance and the awarded score. Their distance formula and
  // region scales match this calculation. New archives save the bonus explicitly, even when zero.
  const baseScore = calculateRoundScore(answer.distanceKm, getRegionDiagonalKm(region));
  return baseScore > 0 && answer.roundScore > baseScore ? answer.roundScore - baseScore : undefined;
}

export type StatisticsAccess = { token: () => string } | { viewer: string; stale: () => void };

async function requestStatistics(url: string, access: StatisticsAccess, init: RequestInit) {
  const headers = new Headers(init.headers);
  if ('viewer' in access)
    headers.set(statisticsViewerHeader, encodeStatisticsViewer(access.viewer));
  else headers.set('authorization', `Bearer ${access.token()}`);
  const response = await fetch(url, { ...init, headers });
  if ('viewer' in access && (response.status === 412 || response.status === 401)) {
    if (!init.signal?.aborted) access.stale();
  }
  return response;
}

async function readStatistics<T>(response: Response): Promise<T> {
  if (!response.ok) throw new Error(statisticsFailure('request', response.status));
  return (await response.json()) as T;
}

export async function fetchStatisticsOverview(
  player: string,
  offset: number,
  access: StatisticsAccess,
  signal: AbortSignal,
  limit?: number,
): Promise<StatisticsOverview> {
  const query = new URLSearchParams({ player, offset: String(offset) });
  if (limit !== undefined) query.set('limit', String(limit));
  const response = await requestStatistics(`/api/statistics?${query}`, access, { signal });
  // The last shared match may just have left the sample.
  if (response.status === 404 && player !== 'self') {
    return fetchStatisticsOverview('self', 0, access, signal);
  }
  return readStatistics<StatisticsOverview>(response);
}

export async function saveStatisticsUpdate(
  update: StatisticsUpdate,
  access: StatisticsAccess,
  signal: AbortSignal,
) {
  const response = await requestStatistics('/api/statistics/preferences', access, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(update),
  });
  if (!response.ok) throw new Error(statisticsFailure('update', response.status));
}

export async function fetchStatisticsMatch(
  id: string,
  access: StatisticsAccess,
  signal: AbortSignal,
) {
  const response = await requestStatistics(
    `/api/statistics/matches/${encodeURIComponent(id)}`,
    access,
    { signal },
  );
  return readStatistics<StatisticsMatchDetail>(response);
}

export type LoadArchivedFrame = (url: string, signal: AbortSignal) => Promise<Blob>;

export async function fetchArchivedFrame(
  matchId: string,
  round: number,
  thumbUrl: string,
  access: StatisticsAccess,
  signal: AbortSignal,
): Promise<Blob> {
  const id = thumbUrl.slice('/thumb/'.length);
  const response = await requestStatistics(
    `/api/statistics/matches/${encodeURIComponent(matchId)}/frames/${round}/${encodeURIComponent(id)}`,
    access,
    { signal },
  );
  if (response.status === 409) throw new Error(stats.frameLobby);
  if (response.status === 429) throw new Error(stats.frameQuota);
  if (!response.ok) throw new Error(stats.frameUnavailable);
  return response.blob();
}
