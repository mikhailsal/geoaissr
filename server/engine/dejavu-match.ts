import { selectedCameraModes } from '../../shared/camera.ts';
import type { Opening } from '../../shared/dejavu.ts';
import { NMPZ_FOV, NMPZ_PITCH } from '../../shared/nmpz.ts';
import type { MatchRecord } from '../../shared/storage-schemas.ts';
import { selectPanoramas, type Candidate } from './dejavu-pool.ts';
import { refreshGhostLobby, snapshotGhosts } from './ghost-lobby.ts';
import { drawGhost, type GhostPlan } from './ghost-schedule.ts';
import { occupiedSeats } from './seats.ts';
import type { PlayerState, RoomState } from './types.ts';

export type Revisit = Omit<Candidate, 'key' | 'previousByProfile'>;

export interface DejavuMatch {
  profiles: Record<string, string>;
  remaining: readonly Candidate[];
  pending?: Candidate;
  unfilteredCount?: number;
}

function roster(state: RoomState): Record<string, string> {
  return Object.fromEntries(
    occupiedSeats(state)
      .filter((p) => !p.isSpectator)
      .map((p) => [p.id, p.profileId ?? '']),
  );
}

/**
 * Turning around finds a familiar place from any start. A locked or brief view has to open the
 * way everyone saw it, and one such mode among the selected ones can come up in any round.
 */
function canLookAround({ settings }: RoomState): boolean {
  return selectedCameraModes(settings).every((mode) => mode === 'moving' || mode === 'stationary');
}

/** Missing or duplicate profiles yield an empty intersection, never a smaller roster. */
export function buildDejavu(
  state: RoomState,
  records: readonly MatchRecord[],
  now: number,
): DejavuMatch {
  const profiles = roster(state);
  const query = [
    records,
    Object.values(profiles),
    state.settings.region,
    now,
    state.fakeMode,
  ] as const;
  const by = canLookAround(state) ? 'panorama' : 'view';
  return { profiles, ...selectPanoramas(by, state.dejavuFilters, ...query) };
}

export function requiresLockedViewer(opening: Opening): boolean {
  return opening.horizontalFov !== NMPZ_FOV || opening.pitch !== NMPZ_PITCH;
}

/** A mixed pool must still allow for drawing a JPEG-backed view in any fixed round. */
export function skipsStaticFrames(state: RoomState): boolean {
  return (
    state.settings.map === 'dejavu' &&
    !!state.dejavuLockedOnly &&
    !state.settings.bots.some((bot) => bot.enabled)
  );
}

export function withDejavuEstimate(state: RoomState, pool: DejavuMatch): RoomState {
  const count = pool.remaining.length;
  const locked = count > 0 && pool.remaining.every(({ opening }) => requiresLockedViewer(opening));
  const dejavuUnfilteredCount = pool.unfilteredCount ?? count;
  if (
    state.dejavuCount === count &&
    state.dejavuLockedOnly === locked &&
    state.dejavuUnfilteredCount === dejavuUnfilteredCount
  )
    return state;
  return { ...state, dejavuCount: count, dejavuUnfilteredCount, dejavuLockedOnly: locked };
}

/** Check all compatible draws, including possible replacements for unavailable scenes. */
export function withGhostEstimate(state: RoomState, plan?: GhostPlan): RoomState {
  const locked =
    !!plan &&
    [...plan.edges.values()].every((draws) =>
      draws.every(({ candidate }) => requiresLockedViewer(candidate.opening)),
    );
  return state.dejavuLockedOnly === locked ? state : { ...state, dejavuLockedOnly: locked };
}

// Even a same-pool camera edit must re-evaluate age filters against the current clock.
function sameCamera(a: RoomState['settings'], b: RoomState['settings']): boolean {
  return (
    a.cameraModes === b.cameraModes &&
    a.cameraShuffle === b.cameraShuffle &&
    a.blinkMoveEnabled === b.blinkMoveEnabled &&
    a.blinkNmpz === b.blinkNmpz &&
    a.blinkSeconds === b.blinkSeconds &&
    a.roundDurationSec === b.roundDurationSec &&
    a.moveEnabled === b.moveEnabled &&
    a.nmpz === b.nmpz &&
    a.blink === b.blink
  );
}

/** Cache the public count and private cost hint, never the candidate list. */
export function refreshDejavuCount(
  state: RoomState,
  records: readonly MatchRecord[],
  now: number,
  previous?: RoomState,
): RoomState {
  if (state.phase !== 'LOBBY' || state.settings.map !== 'dejavu') {
    if (
      state.dejavu ||
      (state.dejavuCount === undefined &&
        state.dejavuUnfilteredCount === undefined &&
        state.dejavuLockedOnly === undefined)
    )
      return state;
    return {
      ...state,
      dejavuCount: undefined,
      dejavuUnfilteredCount: undefined,
      dejavuLockedOnly: undefined,
    };
  }
  if (state.ghostMode) {
    const next = refreshGhostLobby(
      state,
      records,
      now,
      !previous || previous.fakeMode !== state.fakeMode,
    );
    if (previous && previous.ghostLobby === next.ghostLobby) return next;
    return withGhostEstimate(next, snapshotGhosts(next, records, now));
  }
  if (
    !previous?.ghostMode &&
    previous?.dejavuCount !== undefined &&
    previous.fakeMode === state.fakeMode &&
    previous.settings.region === state.settings.region &&
    previous.dejavuFilters === state.dejavuFilters &&
    sameCamera(previous.settings, state.settings) &&
    (previous.players === state.players ||
      JSON.stringify(roster(previous)) === JSON.stringify(roster(state)))
  )
    return state;
  return withDejavuEstimate(state, buildDejavu(state, records, now));
}

/** Late arrivals in ordinary games still take a seat next round. */
export function onStartingRoster(state: RoomState, player: PlayerState): boolean {
  return (
    !state.dejavu || (!!player.profileId && state.dejavu.profiles[player.id] === player.profileId)
  );
}

export function exhausted(state: RoomState, roundNumber: number) {
  return state.ghostPlan
    ? !drawGhost(state.ghostPlan, state, roundNumber)
    : state.dejavu?.remaining.length === 0;
}

/** Reserve one panorama per round; a transient retry keeps the same reservation. */
export function drawRevisit(
  state: RoomState,
  manualRetry: boolean,
  roundNumber = state.roundNumber,
): RoomState {
  const pool = state.dejavu;
  if (!pool || manualRetry) return state;
  if (state.ghostPlan) {
    const reservation = drawGhost(state.ghostPlan, state, roundNumber);
    if (!reservation) throw new Error('Cannot draw from an exhausted ghost schedule');
    return {
      ...state,
      ghostPlan: reservation.plan,
      ghostDraw: reservation.draw,
      dejavu: { ...pool, pending: reservation.draw.candidate },
    };
  }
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
