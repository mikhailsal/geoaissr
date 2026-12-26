import { playedCamera } from '../../shared/camera.ts';
import type { Camera, Opening, Previous } from '../../shared/dejavu.ts';
import type { PrivateOpening } from '../../shared/opening-view.ts';
import type { RegionId } from '../../shared/region-ids.ts';
import type { LatLng } from '../../shared/score.ts';
import type { MatchRecord } from '../../shared/storage-schemas.ts';
import { isPlaceInRegion, isoCodesOfCountryIds } from '../maps/countries.ts';
import { uniquePinCountryId } from '../maps/country-boundaries.ts';
import type { HistoryRecord, HistoryRound } from '../storage/legacy-openings.ts';

/** Never project this object; only the target and opening go to preparation. */
export interface Candidate extends LatLng {
  key: string;
  panoId: string;
  opening: Opening;
  countryId: string;
  countryNameRu: string;
  fakeSceneIndex: number;
  previousByProfile: Record<string, Previous>;
}

type Attempt = PrivateOpening['attempts'][number];
type Target = Omit<Candidate, 'previousByProfile'>;

/** What a round proves: its panorama, who was there and, unless lost, the view they started from. */
interface Scene {
  panoId: string;
  opening?: Opening;
  countryId?: string;
  seen: { profileId: string; previous: Previous }[];
}

// Every interactive round before views were recorded opened facing north at zoom zero.
const NORTH: Opening = { heading: 0, pitch: 0, horizontalFov: 180 };

// Exact real lookups reject the fake service's reserved ID prefix.
function synthetic(panoId: string): boolean {
  return panoId.startsWith('fake-');
}

function viewKey(id: string, opening: Opening): string {
  return JSON.stringify([
    id,
    Math.round(opening.heading * 10) % 3600,
    Math.round(opening.pitch * 10),
    Math.round(opening.horizontalFov * 10),
  ]);
}

function targetOf(round: HistoryRound, scene: Scene, region: RegionId): Target | undefined {
  const { targetLat: lat, targetLng: lng, countryNameRu } = round;
  const { panoId, opening: evidence = NORTH } = scene;
  const { pitch, horizontalFov } = evidence;
  const { fakeSceneIndex } = round;
  if (![evidence.heading, pitch, horizontalFov].every(Number.isFinite)) return;
  if (Math.abs(pitch) > 90 || horizontalFov <= 0 || horizontalFov > 180) return;
  if (!panoId.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return;
  if (synthetic(panoId) && fakeSceneIndex === undefined) return;
  const countryId = round.countryId ?? scene.countryId ?? uniquePinCountryId({ lat, lng });
  if (!countryId) return;
  const [iso] = isoCodesOfCountryIds([countryId]);
  if (!iso || !isPlaceInRegion(iso, { lat, lng }, region)) return;

  // Round for identity only. Restore the actual requested scale and direction.
  const heading = evidence.heading % 360;
  const opening = { heading: heading < 0 ? heading + 360 : heading, pitch, horizontalFov };
  return {
    key: viewKey(panoId, opening),
    panoId,
    opening,
    lat,
    lng,
    countryId,
    countryNameRu,
    fakeSceneIndex: fakeSceneIndex ?? 0,
  };
}

/** A mixed game's aggregate flags never identify its draw. */
export function priorCamera(
  record: Omit<MatchRecord, 'rounds'>,
  roundNumber: number,
  actual?: Camera,
): Camera | undefined {
  if (actual) return { ...actual };
  const draw = playedCamera(record, roundNumber);
  if (draw) return draw;
  // A partial schedule can outlive the mode list. Never use pool flags for a missing draw.
  if (record.cameraModes?.length !== 1 && (record.cameraModes || record.cameraSchedule)) return;
  const single = record.cameraModes?.[0];
  if (single && single !== 'blink') return { mode: single };
  const movement = record.nmpz ? 'nmpz' : record.moveEnabled ? 'moving' : 'stationary';
  if (single !== 'blink' && record.blinkSeconds === undefined) return { mode: movement };
  return {
    mode: 'blink',
    seconds: record.blinkSeconds,
    movement: record.blinkNmpz
      ? 'nmpz'
      : record.blinkMoveEnabled === undefined
        ? movement
        : record.blinkMoveEnabled
          ? 'moving'
          : 'stationary',
  };
}

function priorAnswer(
  record: HistoryRecord,
  round: HistoryRound,
  attempt: Attempt,
): Previous | undefined {
  const participant = record.participants.find((p) => p.id === attempt.id);
  if (!participant || participant.isAi || participant.profileId !== attempt.profileId) return;
  const answer = round.answers?.find((a) => a.id === attempt.id);
  if (!answer || answer.bot) return;
  const { lat, lng, distanceKm } = answer;
  if ((lat === null) !== (lng === null)) return;
  const pin = lat !== null && lng !== null ? { lat, lng } : null;
  if ((attempt.outcome === 'no_pin') !== (pin === null)) return;
  const camera = priorCamera(record, round.roundNumber, round.privateOpening?.camera);
  return {
    seenAtMs: attempt.exposedAtMs,
    pin,
    distanceKm: pin ? distanceKm : null,
    ...(camera && { camera }),
    ...(attempt.outcome === 'confirmed' && { outcome: 'confirmed', elapsedMs: attempt.elapsedMs }),
    ...(attempt.outcome === 'unconfirmed' && { outcome: 'automatic' }),
    ...(attempt.outcome === 'no_pin' && { outcome: 'none' }),
  };
}

/** A saved pin stands in for the display report that older clients never sent. */
function recoveredScene(record: HistoryRecord, round: HistoryRound): Scene | undefined {
  const { recovered, roundNumber } = round;
  if (!recovered) return;
  const { panoId, countryId, endedAtMs } = recovered;
  const camera = priorCamera(record, roundNumber);
  const movement = camera?.mode === 'blink' ? camera.movement : camera?.mode;
  const seen: Scene['seen'] = [];
  for (const { id, lat, lng, distanceKm, bot, ghost } of round.answers ?? []) {
    const person = record.participants.find((p) => p.id === id);
    if (!person?.profileId || person.isAi || person.isGhost || bot || ghost) continue;
    if (lat === null || lng === null) continue;
    seen.push({
      profileId: person.profileId,
      previous: { seenAtMs: endedAtMs, pin: { lat, lng }, distanceKm, ...(camera && { camera }) },
    });
  }
  // NMPZ picked a random heading that nothing saved.
  const north = movement === 'moving' || movement === 'stationary';
  return { panoId, countryId, seen, ...(north && { opening: NORTH }) };
}

function sceneOf(record: HistoryRecord, round: HistoryRound): Scene | undefined {
  const evidence = round.privateOpening;
  if (!evidence) return recoveredScene(record, round);
  const { panoId, heading, pitch, horizontalFov, attempts } = evidence;
  const seen = attempts.flatMap((attempt) => {
    const previous = priorAnswer(record, round, attempt);
    return previous ? [{ profileId: attempt.profileId, previous }] : [];
  });
  return { panoId, opening: { heading, pitch, horizontalFov }, seen };
}

interface Group {
  target: Target;
  /** A recorded view beats a newer one that was lost. */
  known: boolean;
  latest: number;
  previous: Map<string, Previous>;
}
type MatchBy = 'view' | 'panorama';

interface Query {
  by: MatchBy;
  roster: ReadonlySet<string>;
  region: RegionId;
  beforeMs: number;
}

function collectRound(
  groups: Map<string, Group>,
  round: HistoryRound,
  scene: Scene,
  { by, roster, region, beforeMs }: Query,
) {
  const known = scene.opening !== undefined;
  if (by === 'view' && !known) return;
  let target: Target | undefined;
  for (const { profileId, previous } of scene.seen) {
    if (!roster.has(profileId) || previous.seenAtMs >= beforeMs) continue;
    target ??= targetOf(round, scene, region);
    if (!target) return;
    const key = by === 'view' ? target.key : target.panoId;
    const group = groups.get(key) ?? {
      target,
      known,
      latest: -1,
      previous: new Map<string, Previous>(),
    };
    groups.set(key, group);
    if (known === group.known ? group.latest < previous.seenAtMs : known) {
      group.latest = previous.seenAtMs;
      group.target = target;
      group.known = known;
    }
    const last = group.previous.get(profileId);
    if (!last || last.seenAtMs < previous.seenAtMs) group.previous.set(profileId, previous);
  }
}

/** Synthetic IDs can be reused by point maps at different places. Never merge such scenes. */
function ambiguousScenes(records: readonly HistoryRecord[], beforeMs: number): Set<string> {
  const seen = new Map<string, string>();
  const conflicts = new Set<string>();
  for (const record of records) {
    for (const round of record.rounds) {
      const evidence = round.privateOpening;
      if (!evidence || !synthetic(evidence.panoId)) continue;
      if (!evidence.attempts.some((a) => a.exposedAtMs < beforeMs)) continue;
      const place = JSON.stringify([round.targetLat, round.targetLng, round.fakeSceneIndex]);
      const last = seen.get(evidence.panoId);
      if (last && last !== place) conflicts.add(evidence.panoId);
      seen.set(evidence.panoId, place);
    }
  }
  return conflicts;
}

function intersect(
  by: MatchBy,
  records: readonly HistoryRecord[],
  profiles: readonly string[],
  region: RegionId,
  beforeMs: number,
  fakeMode?: boolean,
): Candidate[] {
  const roster = new Set(profiles);
  if (!roster.size || roster.size !== profiles.length || roster.has('')) return [];
  const conflicts = fakeMode === false ? undefined : ambiguousScenes(records, beforeMs);
  const groups = new Map<string, Group>();
  for (const record of records) {
    for (const round of record.rounds) {
      const scene = sceneOf(record, round);
      if (!scene || (fakeMode !== undefined && synthetic(scene.panoId) !== fakeMode)) continue;
      collectRound(groups, round, scene, { by, roster, region, beforeMs });
    }
  }
  const views: Candidate[] = [];
  for (const { target, previous } of groups.values()) {
    if (previous.size !== roster.size || conflicts?.has(target.panoId)) continue;
    views.push({ ...target, previousByProfile: Object.fromEntries(previous) });
  }
  return views;
}

/** Intersect requested views, not source maps, camera modes, names or roster membership. */
export function commonViews(
  records: readonly HistoryRecord[],
  profiles: readonly string[],
  region: RegionId,
  beforeMs: number,
  fakeMode?: boolean,
): Candidate[] {
  return intersect('view', records, profiles, region, beforeMs, fakeMode);
}

/**
 * Panoramas everyone has been in, whichever way each of them faced. Start from a view they all
 * saw if there is one, then from the latest recorded view, then facing north.
 */
export function commonPanoramas(...query: Parameters<typeof commonViews>): Candidate[] {
  const shared = new Map(distinctPanoramas(commonViews(...query)).map((v) => [v.panoId, v]));
  return intersect('panorama', ...query).map((panorama) => {
    const view = shared.get(panorama.panoId);
    return view ? { ...view, previousByProfile: panorama.previousByProfile } : panorama;
  });
}

/** Keep the view whose least recent participant saw it most recently. */
export function distinctPanoramas(views: readonly Candidate[]): Candidate[] {
  const best = new Map<string, { view: Candidate; time: number }>();
  for (const view of views) {
    const time = Math.min(...Object.values(view.previousByProfile).map((p) => p.seenAtMs));
    const last = best.get(view.panoId);
    if (!last || time > last.time || (time === last.time && view.key < last.view.key)) {
      best.set(view.panoId, { view, time });
    }
  }
  return [...best.values()].map(({ view }) => view);
}
