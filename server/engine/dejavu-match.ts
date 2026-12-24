import type { MatchRecord } from '../../shared/storage-schemas.ts';
import { commonViews, distinctPanoramas, type Candidate } from './dejavu-pool.ts';
import { occupiedSeats } from './seats.ts';
import type { PlayerState, RoomState } from './types.ts';

export type Revisit = Omit<Candidate, 'key' | 'previousByProfile'>;

export interface DejavuMatch {
  profiles: Record<string, string>;
  remaining: readonly Candidate[];
  pending?: Candidate;
}

function roster(state: RoomState): Record<string, string> {
  return Object.fromEntries(occupiedSeats(state).map((p) => [p.id, p.profileId ?? '']));
}

/** Missing or duplicate profiles yield an empty intersection, never a smaller roster. */
export function buildDejavu(
  state: RoomState,
  records: readonly MatchRecord[],
  now: number,
): DejavuMatch {
  const profiles = roster(state);
  const views = commonViews(records, Object.values(profiles), state.settings.region, now);
  return { profiles, remaining: distinctPanoramas(views) };
}

/** Cache only the public count in the lobby; launch always builds a new snapshot. */
export function refreshDejavuCount(
  state: RoomState,
  records: readonly MatchRecord[],
  now: number,
  previous?: RoomState,
): RoomState {
  if (state.phase !== 'LOBBY' || state.settings.map !== 'dejavu') {
    return state.dejavuCount === undefined ? state : { ...state, dejavuCount: undefined };
  }
  if (
    previous?.dejavuCount !== undefined &&
    previous.settings.region === state.settings.region &&
    (previous.players === state.players ||
      JSON.stringify(roster(previous)) === JSON.stringify(roster(state)))
  )
    return state;
  const count = buildDejavu(state, records, now).remaining.length;
  return state.dejavuCount === count ? state : { ...state, dejavuCount: count };
}

/** Late arrivals in ordinary games still take a seat next round. */
export function onStartingRoster(state: RoomState, player: PlayerState): boolean {
  return (
    !state.dejavu || (!!player.profileId && state.dejavu.profiles[player.id] === player.profileId)
  );
}

/** Reserve one panorama per round; a transient retry keeps the same reservation. */
export function drawRevisit(state: RoomState, manualRetry: boolean): RoomState {
  const pool = state.dejavu;
  if (!pool || manualRetry) return state;
  const remaining = [...pool.remaining];
  const [pending] = remaining.splice(Math.floor(Math.random() * remaining.length), 1);
  if (!pending) throw new Error('Cannot draw from an exhausted Déjà Vu pool');
  return { ...state, dejavu: { ...pool, remaining, pending } };
}

/** Preparation never gets a comparison, participant ID, or source record. */
export function revisitTarget(candidate: Candidate): Revisit {
  const { panoId, opening, lat, lng, countryId, countryNameRu, fakeSceneIndex } = candidate;
  return { panoId, opening: { ...opening }, lat, lng, countryId, countryNameRu, fakeSceneIndex };
}
