import { playedCamera } from '../../shared/camera.ts';
import type { Camera, Opening, Previous } from '../../shared/dejavu.ts';
import type { PrivateOpening } from '../../shared/opening-view.ts';
import type { RegionId } from '../../shared/region-ids.ts';
import type { LatLng } from '../../shared/score.ts';
import type { MatchRecord } from '../../shared/storage-schemas.ts';
import { isPlaceInRegion, isoCodesOfCountryIds } from '../maps/countries.ts';
import { uniquePinCountryId } from '../maps/country-boundaries.ts';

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

type Round = MatchRecord['rounds'][number];
type Attempt = PrivateOpening['attempts'][number];
type Target = Omit<Candidate, 'previousByProfile'>;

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

function targetOf(round: Round, evidence: PrivateOpening, region: RegionId): Target | undefined {
  const { targetLat: lat, targetLng: lng, countryNameRu } = round;
  const { panoId, pitch, horizontalFov } = evidence;
  const { fakeSceneIndex } = round;
  if (![evidence.heading, pitch, horizontalFov].every(Number.isFinite)) return;
  if (Math.abs(pitch) > 90 || horizontalFov <= 0 || horizontalFov > 180) return;
  if (!panoId.trim() || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return;
  if (synthetic(panoId) && fakeSceneIndex === undefined) return;
  const countryId = round.countryId ?? uniquePinCountryId({ lat, lng });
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
  record: MatchRecord,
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

function priorAnswer(record: MatchRecord, round: Round, attempt: Attempt): Previous | undefined {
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

interface Group {
  target: Target;
  latest: number;
  previous: Map<string, Previous>;
}

function collectRound(
  groups: Map<string, Group>,
  record: MatchRecord,
  round: Round,
  roster: Set<string>,
  region: RegionId,
  beforeMs: number,
) {
  const evidence = round.privateOpening;
  if (!evidence) return;
  let target: Target | undefined;
  for (const attempt of evidence.attempts) {
    if (!roster.has(attempt.profileId) || attempt.exposedAtMs >= beforeMs) continue;
    const previous = priorAnswer(record, round, attempt);
    if (!previous) continue;
    target ??= targetOf(round, evidence, region);
    if (!target) return;
    const group = groups.get(target.key) ?? {
      target,
      latest: -1,
      previous: new Map<string, Previous>(),
    };
    const last = group.previous.get(attempt.profileId);
    if (last && last.seenAtMs >= previous.seenAtMs) continue;
    group.previous.set(attempt.profileId, previous);
    if (group.latest < previous.seenAtMs) {
      group.latest = previous.seenAtMs;
      group.target = target;
    }
    groups.set(target.key, group);
  }
}

/** Synthetic IDs can be reused by point maps at different places. Never merge such scenes. */
function ambiguousScenes(records: readonly MatchRecord[], beforeMs: number): Set<string> {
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

/** Intersect requested views, not source maps, camera modes, names or roster membership. */
export function commonViews(
  records: readonly MatchRecord[],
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
      const opening = round.privateOpening;
      if (!opening || (fakeMode !== undefined && synthetic(opening.panoId) !== fakeMode)) continue;
      collectRound(groups, record, round, roster, region, beforeMs);
    }
  }
  const views: Candidate[] = [];
  for (const { target, previous } of groups.values()) {
    if (previous.size !== roster.size || conflicts?.has(target.panoId)) continue;
    views.push({ ...target, previousByProfile: Object.fromEntries(previous) });
  }
  return views;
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
