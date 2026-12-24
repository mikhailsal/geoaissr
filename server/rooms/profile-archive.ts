import type { RoomShell } from '../engine/shell.ts';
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
  getState?: RoomShell['getState'],
) {
  const history = {
    getState,
    flushMatchWrites: () => flushRoomArchives(file),
    getMatchRecords: () => readMatchRecords(file).records,
  };
  return (
    profile: StoredProfile,
    req: Request,
    url: URL,
    ip?: string,
    sessionValid?: () => boolean,
  ) => {
    // Without a room reservation, only local synthetic frames are available.
    return createStatisticsHandler(
      history,
      profiles,
      limiter,
      replay.answers,
      'fake-only',
      replay.journals,
      () => profile,
    )(req, url, ip, sessionValid);
  };
}
