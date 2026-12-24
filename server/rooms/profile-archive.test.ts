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

// /ship: Value: protects=claimed profiles see their historical and newly completed games without a seat;
// fails_when=history needs a room, leaks another profile's games or freezes at startup;
// why_new=room replay tests use a seated identity; seam=synthetic durable records; no_claim=paid frames.
test('cookie-authenticated directory archive follows durable results without opening a room', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'profile-archive-'));
  try {
    const profiles = new ProfileStore(path.join(root, 'profiles.json'));
    const profile = await profiles.create({
      profileId: 'guest',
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
    async function get(route: string) {
      const url = new URL(route, origin);
      const response = await transport.handle(
        new Request(url, { headers: { cookie: cookie ?? '' } }),
        url,
      );
      expect(response?.status).toBe(200);
      return (await response?.json()) as unknown;
    }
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
