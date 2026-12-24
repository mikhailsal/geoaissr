import {
  encodeStatisticsViewer,
  statisticsViewerHeader,
  type StatisticsOverview,
} from '../../shared/statistics.ts';
import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MATCH_RECORD_VERSION, type MatchRecord } from '../../shared/storage-schemas.ts';
import { createAuthRateLimiter } from '../net/rate-limit.ts';
import { ProfileStore } from '../storage/profiles.ts';
import { createQuotaManager } from '../storage/quota.ts';
import { createRoomTransport } from './transport.ts';
import { createProfileArchive } from './profile-archive.ts';
import { roomArchive } from './runtime-archive.ts';

function result(matchId: string, profileId: string): MatchRecord {
  return {
    version: MATCH_RECORD_VERSION,
    matchId,
    startedAt: '2026-12-01T10:00:00Z',
    endedAt: '2026-12-01T10:01:00Z',
    map: 'cities',
    region: 'world',
    plannedRounds: 1,
    playedRounds: 1,
    moveEnabled: false,
    participants: [
      {
        id: 'seat',
        profileId,
        name: 'Север',
        color: 'p-1',
        isAi: false,
        totalScore: 4100,
        rank: 1,
        answeredRounds: 1,
        totalDistanceKm: 10,
      },
    ],
    rounds: [
      {
        roundNumber: 1,
        targetLat: 48,
        targetLng: 2,
        countryNameRu: 'Франция',
        humanWaitMs: null,
        bots: [],
      },
    ],
    humanVsAi: { visible: false, humansTotal: 4100, aiTotal: 0 },
  };
}

async function directoryFixture(root: string) {
  const profiles = new ProfileStore(path.join(root, 'profiles.json'));
  const profile = await profiles.create({
    profileId: 'guest',
    diagnosticsAccepted: true,
    nick: 'Север',
    role: 'guest',
    color: 'p-1',
  });
  const file = path.join(root, 'matches.jsonl');
  const writer = roomArchive(file);
  await writer.append(result('historical', profile.profileId));
  await writer.append(result('unrelated', 'another-profile'));
  const rateLimiter = createAuthRateLimiter('local');
  const transport = createRoomTransport({
    quotaManager: createQuotaManager(path.join(root, 'quota.json')),
    profiles,
    rateLimiter,
    bootstrap: '',
    publicOrigin: null,
    archive: createProfileArchive(file, profiles, rateLimiter, {
      answers: {},
      journals: new Map(),
    }),
    factory: () => {
      throw new Error('Archive must not open a room');
    },
  });
  const origin = 'http://localhost';
  const enroll = new URL('/api/account/enroll', origin);
  const session = await transport.handle(
    new Request(enroll, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body: JSON.stringify({
        login: 'archive-guest',
        password: 'synthetic-only-password',
        code: profile.profileToken,
        diagnosticsAccepted: true,
      }),
    }),
    enroll,
  );
  const cookie = session?.headers.get('set-cookie')?.split(';')[0];
  if (!cookie) throw new Error('Enrollment did not establish a session');
  const viewer = encodeStatisticsViewer(profile.profileId);
  async function get(route: string) {
    const url = new URL(route, origin);
    const response = await transport.handle(
      new Request(url, { headers: { cookie: cookie ?? '', [statisticsViewerHeader]: viewer } }),
      url,
    );
    expect(response?.status).toBe(200);
    return (await response?.json()) as unknown;
  }
  async function save(update: unknown, from = origin, sessionCookie = cookie) {
    const url = new URL('/api/statistics/preferences', origin);
    const response = await transport.handle(
      new Request(url, {
        method: 'POST',
        headers: {
          origin: from,
          cookie: sessionCookie ?? '',
          'content-type': 'application/json',
          [statisticsViewerHeader]: viewer,
        },
        body: JSON.stringify(update),
      }),
      url,
    );
    return response?.status;
  }
  return { get, save, writer, profile, origin };
}

// /ship: Value: protects=claimed profiles see their historical and newly completed games without a seat;
// fails_when=history needs a room, leaks another profile's games or freezes at startup;
// why_new=room replay tests use a seated identity; seam=synthetic durable records; no_claim=paid frames.
test('cookie-authenticated directory archive follows durable results without opening a room', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'profile-archive-'));
  try {
    const { get, writer, profile } = await directoryFixture(root);
    expect(await get('/api/statistics')).toMatchObject({
      selectedPlayer: { games: 1 },
      metrics: { averageScore: 4100 },
    });
    await writer.append(result('new-game', profile.profileId));
    expect(await get('/api/statistics')).toMatchObject({ selectedPlayer: { games: 2 } });
    expect(await get('/api/rooms')).toEqual({ rooms: [], activeRoomId: null });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// protects=directory writes require a live same-origin session and persist in the claimed registry;
// fails_when=foreign requests write or restoring an unfinished game bypasses the filter; no_claim=browser rendering.
test('directory remembers private exclusions independently of completion, including solo games', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'profile-filter-'));
  try {
    const { get, save, writer, profile, origin } = await directoryFixture(root);
    await writer.append({ ...result('stopped', profile.profileId), plannedRounds: 10 });
    const read = async () => (await get('/api/statistics')) as StatisticsOverview;
    const initial = await read();
    expect(initial.matches).toHaveLength(1);
    expect(initial.filter).toBe('completed');
    expect(await save({ filter: 'unfinished' }, origin, '')).toBe(401);
    expect(await save({ filter: 'unfinished' }, 'https://other.example')).toBe(403);
    expect(await read()).toEqual(initial);
    expect(await save({ filter: 'unfinished' })).toBe(204);
    const stopped = (await read()).matches[0];
    if (!stopped) throw new Error('No unfinished game');
    const matchId = stopped.id;
    expect(await save({ matchId, excluded: true })).toBe(204);
    const stored = new ProfileStore(path.join(root, 'profiles.json')).getById(profile.profileId);
    expect(stored).toMatchObject({ statisticsFilter: 'unfinished', excludedMatchIds: [matchId] });
    expect(await get('/api/account/me')).not.toHaveProperty('account.excludedMatchIds');
    expect(await save({ filter: 'completed' })).toBe(204);
    expect((await read()).excludedMatches).toMatchObject([{ id: matchId, plannedRounds: 10 }]);
    expect(await save({ matchId, excluded: false })).toBe(204);
    expect(await read()).toEqual(initial);
    expect(await save({ filter: 'all' })).toBe(204);
    expect((await read()).matches).toHaveLength(2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
