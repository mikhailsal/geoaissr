import type { StatisticsMatchDetail, StatisticsOverview } from '$shared/statistics';
import { MAP_LABELS_RU, type MapId } from '$shared/maps';

const matchDate = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });

export function formatMatchDate(iso: string): string {
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? matchDate.format(date) : 'Дата неизвестна';
}

export function formatStatsMode(map: MapId, moveEnabled: boolean): string {
  return `${MAP_LABELS_RU[map]} · ${moveEnabled ? 'с перемещением' : 'без перемещения'}`;
}

async function getStatistics<T>(url: string, token: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
    signal,
  });
  if (!response.ok) throw new Error(`Statistics request returned ${response.status}`);
  return (await response.json()) as T;
}

export function fetchStatisticsOverview(
  player: string,
  offset: number,
  token: string,
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ player, offset: String(offset) });
  return getStatistics<StatisticsOverview>(`/api/statistics?${query}`, token, signal);
}

export function fetchStatisticsMatch(id: string, token: string, signal: AbortSignal) {
  return getStatistics<StatisticsMatchDetail>(
    `/api/statistics/matches/${encodeURIComponent(id)}`,
    token,
    signal,
  );
}

export type LoadArchivedFrame = (url: string, signal: AbortSignal) => Promise<Blob>;

export async function fetchArchivedFrame(
  matchId: string,
  round: number,
  thumbUrl: string,
  token: string,
  signal: AbortSignal,
): Promise<Blob> {
  const id = thumbUrl.slice('/thumb/'.length);
  const response = await fetch(
    `/api/statistics/matches/${encodeURIComponent(matchId)}/frames/${round}/${encodeURIComponent(id)}`,
    { headers: { authorization: `Bearer ${token}` }, signal },
  );
  if (response.status === 429) throw new Error('Архивные кадры сейчас недоступны по квоте');
  if (!response.ok) throw new Error('Кадр недоступен');
  return response.blob();
}
