import type { RoomShell } from '../engine/shell.ts';
import type { LegacyAnswers } from '../storage/legacy-answers.ts';
import type { ProfileStore } from '../storage/profiles.ts';
import { getStatisticsMatch, getStatisticsOverview } from '../storage/statistics.ts';
import type { RateLimiter } from './rate-limit.ts';

const statisticsPath = '/api/statistics';
const opaqueIdPattern = /^[A-Za-z0-9_-]{24}$/;
const headers = { 'cache-control': 'no-store' };
const error = (status: number) => new Response(null, { status, headers });

export function createStatisticsHandler(
  shell: Pick<RoomShell, 'getMatchRecords'>,
  profiles: ProfileStore,
  rateLimiter: RateLimiter,
  recoveredAnswers: LegacyAnswers,
) {
  return (req: Request, url: URL, socketIp?: string): Response | undefined => {
    const detailPrefix = `${statisticsPath}/matches/`;
    if (url.pathname !== statisticsPath && !url.pathname.startsWith(detailPrefix)) return;
    if (req.method !== 'GET') return error(405);
    const token = req.headers.get('authorization')?.match(/^Bearer ([0-9a-f]{32})$/i)?.[1];
    if (!token) return error(401);
    const ip = rateLimiter.extractClientIp(req, socketIp);
    if (rateLimiter.isBlocked(ip)) return error(429);
    const profile = profiles.getByToken(token);
    if (!profile) {
      rateLimiter.recordAuthFailure(ip);
      return error(401);
    }
    if (url.pathname.startsWith(detailPrefix)) {
      const matchId = url.pathname.slice(detailPrefix.length);
      if (!opaqueIdPattern.test(matchId)) return error(404);
      const detail = getStatisticsMatch(
        shell.getMatchRecords(),
        profile.profileId,
        matchId,
        recoveredAnswers,
      );
      return detail ? Response.json(detail, { headers }) : error(404);
    }
    const player = url.searchParams.get('player') ?? 'self';
    const offset = Number(url.searchParams.get('offset') ?? 0);
    if (
      (player !== 'self' && !opaqueIdPattern.test(player)) ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    )
      return error(400);
    const overview = getStatisticsOverview(shell.getMatchRecords(), profile, player, offset);
    return overview ? Response.json(overview, { headers }) : error(404);
  };
}
