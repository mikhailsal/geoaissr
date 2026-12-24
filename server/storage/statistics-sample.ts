import { isCompletedMatch, isDynamicGoal } from '../../shared/match-goals.ts';
import { createHash } from 'node:crypto';
import type { MatchRecord, StoredProfile } from '../../shared/storage-schemas.ts';

type Participant = MatchRecord['participants'][number];
export type Viewer = Pick<
  StoredProfile,
  'profileId' | 'nick' | 'color' | 'statisticsFilter' | 'excludedMatchIds'
>;

function opaqueId(...parts: string[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('base64url').slice(0, 24);
}

export function matchKey(record: MatchRecord): string {
  return opaqueId(record.matchId, record.startedAt, record.endedAt);
}

export function subjectKey(participant: Participant): string {
  if (participant.isAi) return opaqueId('ai', participant.id);
  return participant.profileId
    ? opaqueId('profile', participant.profileId)
    : opaqueId('seat', participant.id);
}

export function sharedMatches(records: readonly MatchRecord[], profileId: string) {
  return records.flatMap((record) => {
    const self = record.participants.find(
      (p) => !p.isAi && !p.isGhost && p.profileId === profileId,
    );
    return self && record.playedRounds > 0 ? [{ record, self }] : [];
  });
}

export function sharesMatch(records: readonly MatchRecord[], profileId: string, matchId: string) {
  return sharedMatches(records, profileId).some(({ record }) => matchKey(record) === matchId);
}

export function personalSample(records: readonly MatchRecord[], profile: Viewer) {
  const shared = sharedMatches(records, profile.profileId).sort((a, b) =>
    b.record.endedAt.localeCompare(a.record.endedAt),
  );
  const filter = profile.statisticsFilter ?? 'completed';
  const ids = new Set(profile.excludedMatchIds);
  const excluded: typeof shared = [];
  const games = shared.filter((game) => {
    const { record } = game;
    if (ids.size && ids.has(matchKey(record))) {
      excluded.push(game);
      return false;
    }
    if (filter === 'all') return true;
    if (filter === 'completed') return isCompletedMatch(record);
    return isDynamicGoal(record)
      ? !isCompletedMatch(record)
      : record.playedRounds < record.plannedRounds;
  });
  return { shared, filter, games, excluded };
}
