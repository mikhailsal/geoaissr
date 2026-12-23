import { lobbyAppearance } from '../../shared/avatar.ts';
import type { RoomShell } from '../engine/shell.ts';
import type { ReplayFrame } from '../../shared/replay-frame.ts';
import type { StatisticsMatchDetail } from '../../shared/statistics.ts';
import { createFakeRawFrame, formatReplayImage } from '../images/bot-image-service.ts';
import { GeoError } from '../errors.ts';
import type { LegacyAnswers } from '../storage/legacy-answers.ts';
import type { LegacyJournals } from '../storage/legacy-journals.ts';
import type { ProfileStore } from '../storage/profiles.ts';
import type { MatchRecord, StoredProfile } from '../../shared/storage-schemas.ts';
import { getStatisticsMatch, getStatisticsOverview } from '../storage/statistics.ts';
import type { RateLimiter } from './rate-limit.ts';

const statisticsPath = '/api/statistics';
const opaqueIdPattern = /^[A-Za-z0-9_-]{24}$/;
const headers = { 'cache-control': 'no-store' };
const error = (status: number) => new Response(null, { status, headers });

type RenderFrame = (frame: ReplayFrame) => Promise<Buffer> | 'lobby-only';

async function renderFakeFrame(frame: ReplayFrame): Promise<Buffer> {
  if (frame.fakeSceneIndex === undefined) throw new Error('Expected a synthetic frame');
  const raw = await createFakeRawFrame(
    frame.fakeSceneIndex,
    frame.heading,
    Math.round(frame.pitch),
    Math.round(frame.fov),
    frame.dimensions,
  );
  return formatReplayImage(raw, frame);
}

// The UI uses replay metadata to enable previews. Apply the same restriction to
// direct frame requests without modifying stored or recovered journals.
function fakeOnlyDetail(detail: StatisticsMatchDetail): StatisticsMatchDetail {
  const copy = structuredClone(detail);
  for (const round of copy.rounds) {
    for (const answer of round.answers) {
      for (const step of answer.bot?.journal?.steps ?? []) {
        for (const frame of step.frames) {
          if (frame.replay?.fakeSceneIndex === undefined) delete frame.replay;
        }
      }
    }
  }
  return copy;
}

async function serveReplayFrame(renderFrame: RenderFrame, frame: ReplayFrame): Promise<Response> {
  try {
    const image = await renderFrame(frame);
    if (image === 'lobby-only') return error(409);
    return new Response(new Uint8Array(image), {
      headers: { ...headers, 'content-type': 'image/jpeg' },
    });
  } catch (err) {
    return error(err instanceof GeoError && err.code === 'GEO_QUOTA_CEILING' ? 429 : 502);
  }
}

function replayFrame(
  detail: StatisticsMatchDetail,
  round: string,
  id: string,
): ReplayFrame | undefined {
  const archivedRound = detail.rounds.find((entry) => String(entry.roundNumber) === round);
  const frames = archivedRound?.answers.flatMap(
    (entry) => entry.bot?.journal?.steps.flatMap((step) => step.frames) ?? [],
  );
  return frames?.find((frame) => frame.thumbUrl === `/thumb/${id}`)?.replay;
}

function overviewQuery(url: URL) {
  const player = url.searchParams.get('player') ?? 'self';
  const offset = Number(url.searchParams.get('offset') ?? 0);
  const limit = url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : undefined;
  if (
    (player !== 'self' && !opaqueIdPattern.test(player)) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))
  )
    return;
  return { player, offset, limit };
}

export function createStatisticsHandler(
  shell: Pick<RoomShell, 'getMatchRecords' | 'flushMatchWrites'> &
    Partial<Pick<RoomShell, 'getState'>>,
  profiles: ProfileStore,
  rateLimiter: RateLimiter,
  recoveredAnswers: LegacyAnswers,
  renderer?: RenderFrame | 'fake-only',
  recoveredJournals?: LegacyJournals,
  resolveProfile?: (req: Request) => StoredProfile | undefined,
) {
  const renderFrame = renderer === 'fake-only' ? renderFakeFrame : renderer;
  const detailPrefix = `${statisticsPath}/matches/`;
  function avatarFor({ isAi, id, profileId }: MatchRecord['participants'][number]) {
    if (isAi) {
      const bot = shell.getState?.().settings.bots.find((slot) => slot.id === id);
      return bot && lobbyAppearance(bot, true);
    }
    return profileId ? profiles.getById(profileId)?.avatar : undefined;
  }
  async function queryStatistics(url: URL, profile: StoredProfile): Promise<Response> {
    await shell.flushMatchWrites();
    if (url.pathname.startsWith(detailPrefix)) {
      const parts = url.pathname.slice(detailPrefix.length).split('/');
      const [matchId, subresource, round, id] = parts;
      if (!matchId || !opaqueIdPattern.test(matchId)) return error(404);
      const match = getStatisticsMatch(
        shell.getMatchRecords(),
        profile.profileId,
        matchId,
        recoveredAnswers,
        recoveredJournals,
        avatarFor,
      );
      if (!match) return error(404);
      const detail = renderer === 'fake-only' ? fakeOnlyDetail(match) : match;
      if (parts.length === 1) return Response.json(detail, { headers });
      if (
        parts.length !== 4 ||
        subresource !== 'frames' ||
        !round ||
        !id ||
        !/^[a-f0-9]{32}$/.test(id) ||
        !renderFrame
      )
        return error(404);
      const frame = replayFrame(detail, round, id);
      return frame ? serveReplayFrame(renderFrame, frame) : error(404);
    }
    const query = overviewQuery(url);
    if (!query) return error(400);
    const { player, offset, limit } = query;
    const overview = getStatisticsOverview(shell.getMatchRecords(), profile, player, offset, {
      includeMatchMetrics: true,
      includeWinTable: true,
      limit,
      avatarFor,
    });
    return overview ? Response.json(overview, { headers }) : error(404);
  }
  return (req: Request, url: URL, socketIp?: string): Response | Promise<Response> | undefined => {
    if (url.pathname !== statisticsPath && !url.pathname.startsWith(detailPrefix)) return;
    if (req.method !== 'GET') return error(405);
    const token = req.headers.get('authorization')?.match(/^Bearer ([0-9a-f]{32})$/i)?.[1];
    if (!resolveProfile && !token) return error(401);
    const ip = rateLimiter.extractClientIp(req, socketIp);
    if (rateLimiter.isBlocked(ip)) return error(429);
    const profile = resolveProfile ? resolveProfile(req) : token && profiles.getByToken(token);
    if (!profile) {
      rateLimiter.recordAuthFailure(ip);
      return error(401);
    }
    return queryStatistics(url, profile);
  };
}
