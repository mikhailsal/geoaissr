import { playedCamera } from '../../shared/camera.ts';
import type { Camera, DejavuFilters, Opening, Previous } from '../../shared/dejavu.ts';
import { canonicalCountryName } from '../../shared/legacy-countries.ts';
import type { PrivateOpening } from '../../shared/opening-view.ts';
import type { RegionId } from '../../shared/region-ids.ts';
import type { LatLng } from '../../shared/score.ts';
import type { MatchRecord } from '../../shared/storage-schemas.ts';
import { isPlaceInRegion, isoCodesOfCountryIds } from '../maps/countries.ts';
import { uniquePinCountryId } from '../maps/country-boundaries.ts';
import type { HistoryRecord, HistoryRound } from '../storage/legacy-openings.ts';

import {
  matchesHistory,
  recordVisit,
  type HistoryAttempt,
  type PanoramaVisits,
} from './dejavu-filters.ts';

/** Never project this object; only the target and opening go to preparation. */
export interface Candidate extends LatLng {
  key: string;
  panoId: string;
  opening: Opening;
  countryId: string;
  countryName: string;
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
  seen: { profileId: string; attempt: HistoryAttempt }[];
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

function targetOf(round: HistoryRound, scene: Scene): Target | undefined {
  const { targetLat: lat, targetLng: lng, countryName } = round;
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
    // The opening or land pin may supply an ID that was absent when the match was imported.
    countryName: canonicalCountryName(countryId, countryName) ?? countryName,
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

/** A missing answer is not a missing render. Contradictory evidence is not a render either. */
function finalEvidence(
  record: HistoryRecord,
  round: HistoryRound,
  attempt: Attempt,
  requireAnswer: boolean,
) {
  const seats = record.participants.filter((p) => p.id === attempt.id);
  const [participant] = seats;
  if (
    seats.length !== 1 ||
    !participant ||
    participant.isAi ||
    participant.isGhost ||
    participant.profileId !== attempt.profileId ||
    round.privateUnexposed?.attempts.some((a) => a.id === attempt.id)
  )
    return;
  const answers = round.answers?.filter((a) => a.id === attempt.id) ?? [];
  const [answer] = answers;
  if (!answer) {
    // An answer for an unknown seat could be a mis-keyed row, not a partial archive.
    if (
      requireAnswer ||
      round.answers?.some((a) => !record.participants.some((p) => p.id === a.id))
    )
      return;
    return { pin: null, distanceKm: null, wrongCountry: false };
  }
  if (answers.length !== 1 || answer.bot || answer.ghost) return;
  const { lat, lng, distanceKm } = answer;
  if ((lat === null) !== (lng === null)) return;
  const pin = lat !== null && lng !== null ? { lat, lng } : null;
  if ((attempt.outcome === 'no_pin') !== (pin === null)) return;
  if (pin && !(Math.abs(pin.lat) <= 90 && Math.abs(pin.lng) <= 180)) return;
  return {
    pin,
    distanceKm: pin ? distanceKm : null,
    wrongCountry: answer.correctCountry === false,
  };
}

function priorAnswer(
  record: HistoryRecord,
  round: HistoryRound,
  attempt: Attempt,
  requireAnswer: boolean,
): HistoryAttempt | undefined {
  const evidence = finalEvidence(record, round, attempt, requireAnswer);
  if (!evidence) return;
  const { pin, distanceKm, wrongCountry } = evidence;
  const camera = priorCamera(record, round.roundNumber, round.privateOpening?.camera);
  const previous: Previous = {
    seenAtMs: attempt.exposedAtMs,
    pin,
    distanceKm,
    ...(camera && { camera }),
    ...(attempt.outcome === 'confirmed' && { outcome: 'confirmed', elapsedMs: attempt.elapsedMs }),
    ...(attempt.outcome === 'unconfirmed' && { outcome: 'automatic' }),
    ...(attempt.outcome === 'no_pin' && { outcome: 'none' }),
  };
  return {
    previous,
    map: record.ghostMode ? 'ghost' : record.map,
    wrongCountry,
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
  for (const { id, lat, lng, distanceKm, bot, ghost, correctCountry } of round.answers ?? []) {
    const person = record.participants.find((p) => p.id === id);
    if (!person?.profileId || person.isAi || person.isGhost || bot || ghost) continue;
    if (lat === null || lng === null) continue;
    if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) continue;
    seen.push({
      profileId: person.profileId,
      attempt: {
        previous: { seenAtMs: endedAtMs, pin: { lat, lng }, distanceKm, ...(camera && { camera }) },
        map: record.ghostMode ? 'ghost' : record.map,
        wrongCountry: correctCountry === false,
      },
    });
  }
  // NMPZ picked a random heading that nothing saved.
  const north = movement === 'moving' || movement === 'stationary';
  return { panoId, countryId, seen, ...(north && { opening: NORTH }) };
}

function sceneOf(
  record: HistoryRecord,
  round: HistoryRound,
  requireAnswer: boolean,
): Scene | undefined {
  const evidence = round.privateOpening;
  if (!evidence) return recoveredScene(record, round);
  const { panoId, heading, pitch, horizontalFov, attempts } = evidence;
  const seen = attempts.flatMap((attempt) => {
    const answer = priorAnswer(record, round, attempt, requireAnswer);
    return answer ? [{ profileId: attempt.profileId, attempt: answer }] : [];
  });
  return { panoId, opening: { heading, pitch, horizontalFov }, seen };
}

interface Group {
  target: Target;
  /** A recorded view beats a newer one that was lost. */
  known: boolean;
  latest: number;
  previous: Map<string, HistoryAttempt>;
}
type MatchBy = 'view' | 'panorama';

interface Query {
  by: MatchBy;
  roster: ReadonlySet<string>;
  region: RegionId;
  beforeMs: number;
  visits?: PanoramaVisits;
}

function collectRound(
  groups: Map<string, Group>,
  record: HistoryRecord,
  round: HistoryRound,
  scene: Scene,
  { by, roster, region, beforeMs, visits }: Query,
) {
  const known = scene.opening !== undefined;
  const eligible = scene.seen.filter(
    ({ profileId, attempt }) => roster.has(profileId) && attempt.previous.seenAtMs < beforeMs,
  );
  if (!eligible.length) return;
  const target = targetOf(round, scene);
  if (!target) return;
  const [iso] = isoCodesOfCountryIds([target.countryId]);
  if (!iso) return;
  if (visits) {
    const roundKey = JSON.stringify([record.matchId, record.startedAt, round.roundNumber]);
    for (const { profileId, attempt } of eligible)
      recordVisit(visits, target.panoId, profileId, roundKey, attempt.previous.seenAtMs);
  }
  if (by === 'view' && !known) return;
  if (!isPlaceInRegion(iso, target, region)) return;
  for (const { profileId, attempt } of eligible) {
    const { previous } = attempt;
    const key = by === 'view' ? target.key : target.panoId;
    const group = groups.get(key) ?? {
      target,
      known,
      latest: -1,
      previous: new Map<string, HistoryAttempt>(),
    };
    groups.set(key, group);
    if (known === group.known ? group.latest < previous.seenAtMs : known) {
      group.latest = previous.seenAtMs;
      group.target = target;
      group.known = known;
    }
    const last = group.previous.get(profileId);
    if (!last || last.previous.seenAtMs < previous.seenAtMs) group.previous.set(profileId, attempt);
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

type HistoryQuery = [
  records: readonly HistoryRecord[],
  profiles: readonly string[],
  region: RegionId,
  beforeMs: number,
  fakeMode?: boolean,
];

function intersect(
  by: MatchBy,
  [records, profiles, region, beforeMs, fakeMode]: HistoryQuery,
  filters: DejavuFilters = {},
  requireAnswer = false,
) {
  const roster = new Set(profiles);
  const views: Candidate[] = [];
  if (!roster.size || roster.size !== profiles.length || roster.has(''))
    return { views, unfilteredCount: 0 };
  const conflicts = fakeMode === false ? undefined : ambiguousScenes(records, beforeMs);
  const groups = new Map<string, Group>();
  const visits: PanoramaVisits | undefined =
    filters.encounters || filters.minDays ? new Map() : undefined;
  for (const record of records) {
    for (const round of record.rounds) {
      const scene = sceneOf(record, round, requireAnswer);
      if (!scene || (fakeMode !== undefined && synthetic(scene.panoId) !== fakeMode)) continue;
      collectRound(groups, record, round, scene, { by, roster, region, beforeMs, visits });
    }
  }
  const common = new Set<string>();
  for (const { target, previous } of groups.values()) {
    if (previous.size !== roster.size || conflicts?.has(target.panoId)) continue;
    common.add(target.panoId);
    if (!matchesHistory(previous, filters, beforeMs, visits?.get(target.panoId))) continue;
    const previousByProfile = Object.fromEntries(
      Array.from(previous, ([id, attempt]) => [id, attempt.previous] as const),
    );
    views.push({ ...target, previousByProfile });
  }
  return { views, unfilteredCount: common.size };
}

/** Intersect requested views, not source maps, camera modes, names or roster membership. */
export function commonViews(...query: HistoryQuery): Candidate[] {
  return intersect('view', query).views;
}

/** Ghost still requires an archived answer for both live eligibility and replay sources. */
export function ghostViews(...query: HistoryQuery): Candidate[] {
  return intersect('view', query, {}, true).views;
}

export function commonPanoramas(...query: HistoryQuery): Candidate[] {
  return selectPanoramas('panorama', {}, ...query).remaining;
}

/** Filter locked views before tie-breaking. Free look keeps the latest panorama comparison
 * even when a different, shared opening is preferred for presentation. */
export function selectPanoramas(by: MatchBy, filters: DejavuFilters = {}, ...query: HistoryQuery) {
  const { views, unfilteredCount } = intersect(by, query, filters);
  if (by === 'view') return { remaining: distinctPanoramas(views), unfilteredCount };
  const shared = new Map(distinctPanoramas(commonViews(...query)).map((v) => [v.panoId, v]));
  const remaining = views.map((panorama) => {
    const view = shared.get(panorama.panoId);
    return view ? { ...view, previousByProfile: panorama.previousByProfile } : panorama;
  });
  return { remaining, unfilteredCount };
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
