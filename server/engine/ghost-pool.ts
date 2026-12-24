import type { CameraMode, PlayedCamera } from '../../shared/camera.ts';
import type { PrivateOpening } from '../../shared/opening-view.ts';
import type { LatLng } from '../../shared/score.ts';
import type { MatchRecord } from '../../shared/storage-schemas.ts';
import { roundCamera } from './camera.ts';
import { commonViews, distinctPanoramas, type Candidate } from './dejavu-pool.ts';
import { ghostSlots, reserveGhostRounds, type GhostPlan } from './ghost-schedule.ts';
import { occupiedSeats } from './seats.ts';
import type { RoomState } from './types.ts';

export interface GhostAttempt {
  pin: LatLng;
  camera: PlayedCamera;
  outcome?: 'confirmed' | 'automatic';
  elapsedMs?: number;
}

export interface GhostDraw {
  candidate: Candidate;
  bySeat: ReadonlyMap<string, GhostAttempt>;
}

export interface GhostBinding {
  id: string;
  profileId: string;
}

/** Server only. The lobby issues per-viewer tokens instead of sending profile IDs. */
export interface GhostSource {
  profileId: string;
  name: string;
  self: boolean;
  count: number;
}

type Exposure = PrivateOpening['attempts'][number];
type Round = MatchRecord['rounds'][number];
interface Entry {
  attempt: GhostAttempt;
  seen: number;
  matchId: string;
  roundNumber: number;
}
interface Source {
  name: string;
  endedAt: string;
  entries: Map<CameraMode, Map<string, Entry>>;
}
interface Pool {
  profiles: Record<string, string>;
  views: Map<string, Candidate>;
  sources: Map<string, Source>;
  slots: readonly CameraMode[];
}

function matchesRules(state: RoomState, slots: readonly CameraMode[], camera?: PlayedCamera) {
  if (!camera) return false;
  const slot = slots.indexOf(camera.mode);
  if (slot < 0) return false;
  if (camera.mode !== 'blink') return true;
  const { blinkSeconds, moveEnabled, nmpz } = roundCamera(state, slot + 1);
  const movement = nmpz ? 'nmpz' : moveEnabled ? 'moving' : 'stationary';
  return camera.seconds === blinkSeconds && camera.movement === movement;
}

/** clockShortened is sampled before this confirmation's own push, or through timeout. */
function replay(
  opening: PrivateOpening,
  exposure: Exposure,
  pin: LatLng,
  push: boolean,
): GhostAttempt | undefined {
  if (exposure.clockShortened !== false || exposure.outcome === 'no_pin') return;
  if (!Number.isFinite(pin.lat) || !Number.isFinite(pin.lng)) return;
  if (Math.abs(pin.lat) > 90 || Math.abs(pin.lng) > 180) return;
  const base = { pin, camera: { ...opening.camera } };
  if (exposure.outcome === 'confirmed') {
    const { elapsedMs } = exposure;
    if (
      elapsedMs !== undefined &&
      Number.isSafeInteger(elapsedMs) &&
      elapsedMs >= 0 &&
      elapsedMs < opening.roundDurationSec * 1000
    )
      return { ...base, outcome: 'confirmed', elapsedMs };
    if (!push) return { ...base, outcome: 'confirmed' };
  }
  if (exposure.outcome === 'unconfirmed' && exposure.atTimeout === true) {
    return { ...base, outcome: 'automatic' };
  }
  return push ? undefined : base;
}

function newer(a: Entry, b: Entry): boolean {
  if (a.seen !== b.seen) return a.seen > b.seen;
  if (a.matchId !== b.matchId) return a.matchId < b.matchId;
  return a.roundNumber > b.roundNumber;
}

/** Require a single shared game, not one pairwise game per live player. */
function sharedHumans(record: MatchRecord, profiles: readonly string[]) {
  if (!record.playedRounds) return;
  const humans = new Map<string, MatchRecord['participants'][number]>();
  for (const person of record.participants) {
    if (person.isAi || person.isGhost || !person.profileId) continue;
    if (humans.has(person.profileId)) return;
    humans.set(person.profileId, person);
  }
  if (profiles.every((profile) => humans.has(profile))) return humans;
}

function collect(
  pool: Pool,
  state: RoomState,
  record: MatchRecord,
  round: Round,
  now: number,
  humans: ReadonlyMap<string, MatchRecord['participants'][number]>,
) {
  const opening = round.privateOpening;
  if (!opening || opening.roundDurationSec !== state.settings.roundDurationSec) return;
  if (!matchesRules(state, pool.slots, opening.camera)) return;
  const mode = opening.camera.mode;
  for (const exposure of opening.attempts) {
    const { profileId, id, exposedAtMs: seen } = exposure;
    if (seen >= now || humans.get(profileId)?.id !== id) continue;
    const source = pool.sources.get(profileId);
    if (!source || round.answers?.some((a) => a.id === id && a.ghost)) continue;
    // Use PR2's exact geometry, region and final-answer join on just this attempt.
    // Combining multiple rounds here could let a newer ineligible answer hide a valid one.
    const [view] = commonViews(
      [{ ...record, rounds: [round] }],
      [profileId],
      state.settings.region,
      now,
    );
    if (!view || !pool.views.has(view.key)) continue;
    const pin = view.previousByProfile[profileId]?.pin;
    if (!pin) continue;
    const attempt = replay(opening, exposure, pin, state.settings.pushEnabled);
    if (!attempt) continue;
    const entry = { attempt, seen, matchId: record.matchId, roundNumber: round.roundNumber };
    const entries = source.entries.get(mode) ?? new Map<string, Entry>();
    const last = entries.get(view.key);
    if (!last || newer(entry, last)) entries.set(view.key, entry);
    source.entries.set(mode, entries);
  }
}

function history(records: readonly MatchRecord[], state: RoomState, now: number): Pool | undefined {
  if (state.settings.map !== 'dejavu' || !state.ghostMode) return;
  const seats = occupiedSeats(state);
  const profiles: Record<string, string> = Object.fromEntries(
    seats.map((p) => [p.id, p.profileId ?? '']),
  );
  const live = Object.values(profiles);
  if (!live.length || live.includes('') || new Set(live).size !== seats.length) return;
  const views = commonViews(records, live, state.settings.region, now);
  const pool: Pool = {
    profiles,
    views: new Map(views.map((view) => [view.key, view])),
    sources: new Map(),
    slots: ghostSlots(state),
  };
  for (const record of records) {
    const humans = sharedHumans(record, live);
    if (!humans) continue;
    for (const [profile, person] of humans) {
      const source = pool.sources.get(profile);
      if (!source || source.endedAt < record.endedAt) {
        pool.sources.set(profile, {
          name: person.name,
          endedAt: record.endedAt,
          entries: source?.entries ?? new Map<CameraMode, Map<string, Entry>>(),
        });
      }
    }
    if (!views.length) continue;
    for (const round of record.rounds) collect(pool, state, record, round, now, humans);
  }
  return pool;
}

/** Intersect by view first: the newest view on a panorama may lack a compatible ghost. */
function compatible(pool: Pool, profiles: readonly string[], mode: CameraMode): Candidate[] {
  const sets = profiles.map((id) => pool.sources.get(id)?.entries.get(mode));
  const first = sets[0];
  if (!first) return [];
  const views: Candidate[] = [];
  for (const key of first.keys()) {
    const view = pool.views.get(key);
    if (view && sets.every((entries) => entries?.has(key))) views.push(view);
  }
  return distinctPanoramas(views);
}

function countFor(pool: Pool, profiles: readonly string[]): number {
  const ids = new Set<string>();
  for (const mode of new Set(pool.slots)) {
    for (const view of compatible(pool, profiles, mode)) ids.add(view.panoId);
  }
  return ids.size;
}

/** Cache once per lobby revision. A live profile can only offer itself, even to the host. */
export function allGhostOptions(
  records: readonly MatchRecord[],
  state: RoomState,
  now: number,
  bindings: readonly GhostBinding[] = [],
): Map<string, GhostSource[]> {
  const options = new Map<string, GhostSource[]>();
  if (state.phase !== 'LOBBY') return options;
  const pool = history(records, state, now);
  if (!pool) return options;
  const live = new Set(Object.values(pool.profiles));
  const selected = bindings.map((b) => b.profileId);
  for (const viewer of occupiedSeats(state)) {
    if (!viewer.connected || viewer.isSpectator || viewer.finalViewerId || !viewer.profileId)
      continue;
    const choices: GhostSource[] = [];
    const add = (profileId: string, name: string, self: boolean) => {
      if (selected.includes(profileId)) return;
      const count = countFor(pool, [profileId, ...selected]);
      choices.push({ profileId, name, count, self });
    };
    add(viewer.profileId, viewer.name, true);
    if (viewer.isHost) {
      for (const [id, source] of pool.sources) {
        if (!live.has(id)) add(id, source.name, false);
      }
    }
    options.set(viewer.id, choices);
  }
  return options;
}

export function ghostOptions(
  records: readonly MatchRecord[],
  state: RoomState,
  viewerId: string,
  now: number,
  bindings: readonly GhostBinding[] = [],
): GhostSource[] {
  return allGhostOptions(records, state, now, bindings).get(viewerId) ?? [];
}

function drawFor(
  pool: Pool,
  mode: CameraMode,
  view: Candidate,
  bindings: readonly GhostBinding[],
): GhostDraw {
  const bySeat = new Map<string, GhostAttempt>();
  for (const { id, profileId } of bindings) {
    const entry = pool.sources.get(profileId)?.entries.get(mode)?.get(view.key);
    if (!entry) throw new Error('Missing compatible ghost attempt');
    bySeat.set(id, entry.attempt);
  }
  return { candidate: { ...view, previousByProfile: {} }, bySeat };
}

/** Rebuild from durable records at start. Consent and opaque seat IDs are held by the room. */
export function planGhostRounds(
  records: readonly MatchRecord[],
  state: RoomState,
  now: number,
  bindings: readonly GhostBinding[],
): { count: number; seatNames: ReadonlyMap<string, string>; plan?: GhostPlan } {
  const seatNames = new Map<string, string>();
  const sources = bindings.map((b) => b.profileId);
  if (!sources.length || new Set(sources).size !== sources.length) return { count: 0, seatNames };
  if (new Set(bindings.map((b) => b.id)).size !== bindings.length) return { count: 0, seatNames };
  const pool = history(records, state, now);
  if (!pool) return { count: 0, seatNames };
  // A previous lobby's alias may come from a game not shared with a newcomer.
  const live = new Map(occupiedSeats(state).map((p) => [p.profileId, p.name]));
  for (const { id, profileId } of bindings) {
    const name = live.get(profileId) ?? pool.sources.get(profileId)?.name;
    if (name === undefined) return { count: 0, seatNames: new Map() };
    seatNames.set(id, name);
  }
  const edges = new Map<CameraMode, GhostDraw[]>();
  const ids = new Set<string>();
  for (const mode of new Set(pool.slots)) {
    const views = compatible(pool, sources, mode);
    for (const view of views) ids.add(view.panoId);
    edges.set(
      mode,
      views.map((view) => drawFor(pool, mode, view, bindings)),
    );
  }
  return { count: ids.size, seatNames, plan: reserveGhostRounds(pool.profiles, state, edges) };
}
