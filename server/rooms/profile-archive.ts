import type { StoredProfile } from '../../shared/storage-schemas.ts';
import type { recoverMatchReplay } from '../cli/wins-history.ts';
import type { RateLimiter } from '../net/rate-limit.ts';
import { createStatisticsHandler } from '../net/statistics.ts';
import { readMatchRecords } from '../storage/matches.ts';
import type { ProfileStore } from '../storage/profiles.ts';
import { flushRoomArchives } from './runtime-archive.ts';

export function createProfileArchive(
  file: string,
  profiles: ProfileStore,
  limiter: RateLimiter,
  replay: ReturnType<typeof recoverMatchReplay>,
) {
  const history = {
    flushMatchWrites: () => flushRoomArchives(file),
    getMatchRecords: () => readMatchRecords(file).records,
  };
  return (profile: StoredProfile, req: Request, url: URL, ip?: string) => {
    // No renderer: directory requests cannot spend another room's reserved quota.
    return createStatisticsHandler(
      history,
      profiles,
      limiter,
      replay.answers,
      undefined,
      replay.journals,
      () => profile,
    )(req, url, ip);
  };
}
