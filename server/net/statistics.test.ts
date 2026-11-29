import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MATCH_RECORD_VERSION, type MatchRecord } from '../../shared/storage-schemas.ts';
import { ProfileStore } from '../storage/profiles.ts';
import { getStatisticsOverview } from '../storage/statistics.ts';
import { createAuthRateLimiter } from './rate-limit.ts';
import { createStatisticsHandler } from './statistics.ts';

test('statistics endpoints use profile authorization for replay and participant selection', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geoaissr-statistics-api-'));
  try {
    const profiles = new ProfileStore(path.join(dir, 'profiles.json'));
    const [owner, stranger] = await Promise.all([
      profiles.create({ nick: 'Owner', color: 'p-1', role: 'host' }),
      profiles.create({ nick: 'Stranger', color: 'p-2', role: 'guest' }),
    ]);
    const record: MatchRecord = {
      version: MATCH_RECORD_VERSION,
      matchId: 'room',
      startedAt: '2026-11-29T00:00:00.000Z',
      endedAt: '2026-11-29T00:10:00.000Z',
      plannedRounds: 1,
      playedRounds: 1,
      map: 'standard',
      region: 'world',
      moveEnabled: true,
      humanVsAi: { visible: true, humansTotal: 1, aiTotal: 0 },
      participants: [
        {
          id: 'a',
          profileId: owner.profileId,
          name: 'Owner',
          color: 'p-1',
          isAi: false,
          rank: 1,
          totalScore: 1,
          totalDistanceKm: 1,
          answeredRounds: 1,
        },
        {
          id: 'b',
          name: 'Bot',
          color: 'p-2',
          isAi: true,
          rank: 2,
          totalScore: 0,
          totalDistanceKm: 0,
          answeredRounds: 0,
        },
      ],
      rounds: [],
    };
    const handler = createStatisticsHandler(
      { getMatchRecords: () => [record] },
      profiles,
      createAuthRateLimiter('local'),
      {},
    );
    function call(query: string, token?: string, method = 'GET') {
      const url = new URL(`http://localhost/api/statistics${query}`);
      const headers = token ? { authorization: `Bearer ${token}` } : undefined;
      return handler(new Request(url, { method, headers }), url, '127.0.0.1');
    }
    const own = getStatisticsOverview([record], owner, 'self', 0);
    const match = own?.matches[0];
    const bot = own?.players.find((player) => player.isAi);
    if (!match || !bot) throw new Error('Invalid authorization fixture');

    expect((await call(''))?.status).toBe(401);
    expect((await call('', '0'.repeat(32)))?.status).toBe(401);
    expect((await call('', owner.profileToken, 'POST'))?.status).toBe(405);
    expect((await call('?offset=-1', owner.profileToken))?.status).toBe(400);
    expect((await call('?player=invalid', owner.profileToken))?.status).toBe(400);
    expect((await call(`/matches/${match.id}`, stranger.profileToken))?.status).toBe(404);
    expect((await call(`?player=${bot.id}`, stranger.profileToken))?.status).toBe(404);
    expect((await call(`?player=${bot.id}`, owner.profileToken))?.status).toBe(200);
    const detail = await call(`/matches/${match.id}`, owner.profileToken);
    expect(detail?.status).toBe(200);
    expect(detail?.headers.get('cache-control')).toBe('no-store');
    expect(await detail?.json()).toMatchObject({ id: match.id, playedRounds: 1 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
