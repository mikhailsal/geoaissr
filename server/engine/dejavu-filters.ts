import type { DejavuFilters, Previous } from '../../shared/dejavu.ts';
import type { MapId } from '../../shared/maps.ts';

/** Only `previous` survives selection. Source maps and verdicts are not comparison fields. */
export interface HistoryAttempt {
  previous: Previous;
  map: MapId | 'ghost';
  wrongCountry: boolean;
}

interface Visits {
  latest: number;
  rounds: Set<string>;
}
export type PanoramaVisits = Map<string, Map<string, Visits>>;

export function recordVisit(
  visits: PanoramaVisits,
  panoId: string,
  profile: string,
  roundKey: string,
  seenAtMs: number,
) {
  const people = visits.get(panoId) ?? new Map<string, Visits>();
  const person = people.get(profile) ?? { latest: seenAtMs, rounds: new Set<string>() };
  person.latest = Math.max(person.latest, seenAtMs);
  person.rounds.add(roundKey);
  people.set(profile, person);
  visits.set(panoId, people);
}

function matchesPerson(
  { previous, map, wrongCountry }: HistoryAttempt,
  filters: DejavuFilters,
  visits?: Visits,
): boolean {
  const { missOverKm, confirmAfterSec, modes, maps, encounters } = filters;
  const { pin, distanceKm, camera, outcome, elapsedMs } = previous;
  if (encounters !== undefined && visits?.rounds.size !== encounters) return false;
  if (missOverKm !== undefined && (!pin || distanceKm === null || !(distanceKm > missOverKm)))
    return false;
  if (filters.wrongCountry && (!pin || !wrongCountry)) return false;
  if (modes?.length && (!camera || !modes.includes(camera.mode))) return false;
  if (maps?.length && !maps.includes(map)) return false;
  if (
    confirmAfterSec !== undefined &&
    (outcome !== 'confirmed' || elapsedMs === undefined || !(elapsedMs / 1000 > confirmAfterSec))
  )
    return false;
  return true;
}

export function matchesHistory(
  attempts: ReadonlyMap<string, HistoryAttempt>,
  filters: DejavuFilters,
  now: number,
  visits?: ReadonlyMap<string, Visits>,
): boolean {
  let matches = 0;
  for (const [profile, attempt] of attempts) {
    const person = visits?.get(profile);
    if (
      filters.minDays !== undefined &&
      (!person || now - person.latest < filters.minDays * 86_400_000)
    )
      return false;
    if (matchesPerson(attempt, filters, person)) matches++;
  }
  switch (filters.people) {
    case 'all':
      return matches === attempts.size;
    case 'majority':
      return matches * 2 > attempts.size;
    default:
      return matches > 0;
  }
}
