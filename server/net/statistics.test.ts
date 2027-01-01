import { defaultAvatar } from '../../shared/avatar.ts';
import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { MATCH_RECORD_VERSION, type MatchRecord } from '../../shared/storage-schemas.ts';
import { encodeStatisticsViewer, statisticsViewerHeader } from '../../shared/statistics.ts';
import type { StatisticsMatchDetail, StatisticsOverview } from '../../shared/statistics.ts';
import { makeThumb } from '../bots/thumbs.ts';
import { addThumbToJournal } from '../engine/journal.ts';
import { GeoError } from '../errors.ts';
import { createThumbStore } from '../http/thumbs.ts';
import { createBotImageService } from '../images/bot-image-service.ts';
import { createFakeLocationService } from '../location.ts';
import { createProfileArchive } from '../rooms/profile-archive.ts';
import { appendMatchRecord } from '../storage/matches.ts';
import { ProfileStore } from '../storage/profiles.ts';
import { createQuotaManager } from '../storage/quota.ts';
import { getStatisticsOverview } from '../storage/statistics.ts';
import { createAuthRateLimiter } from './rate-limit.ts';
import { createStatisticsHandler } from './statistics.ts';

function acceptedProfile(profiles: ProfileStore, input: Parameters<ProfileStore['create']>[0]) {
  return profiles.create({ ...input, diagnosticsAccepted: true });
}

const archivedCamera = {
  panoId: 'saved',
  heading: 0,
  pitch: 0,
  fov: 90,
  size: 256,
  action: 'observe',
} as const;

function matchRecord(profileId: string, frameId: string): MatchRecord {
  return {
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
        profileId,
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
    rounds: [
      {
        roundNumber: 1,
        targetLat: 0,
        targetLng: 0,
        countryName: 'France',
        humanWaitMs: null,
        bots: [],
        answers: [
          {
            id: 'b',
            lat: null,
            lng: null,
            distanceKm: null,
            roundScore: 0,
            bot: {
              journal: {
                steps: [
                  {
                    index: 0,
                    kind: 'observe',
                    atMs: 0,
                    findingState: 'missing',
                    frames: [
                      {
                        label: 'North',
                        thumbUrl: `/thumb/${frameId}`,
                        fullUrl: `/thumb/${'b'.repeat(32)}`,
                        replay: archivedCamera,
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    ],
  };
}

function checkMatchSummary(payload: unknown, id: string, record: MatchRecord) {
  expect(payload).toMatchObject({
    id,
    playedRounds: 1,
    humanVsAi: record.humanVsAi,
    participants: [
      { rank: 1, totalScore: 1, totalDistanceKm: 1, answeredRounds: 1 },
      { rank: 2, totalScore: 0 },
    ],
  });
}

// Value: protects=the archived frame route checks membership and binds frames to their saved round and returns no-store errors; fails_when=a foreign profile or wrong round reaches the renderer or provider errors hide quota exhaustion; why_new=the existing profile checks did not call the image route; seam=none.
test('statistics endpoints use profile authorization for replay and participant selection', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geoaissr-statistics-api-'));
  try {
    const profiles = new ProfileStore(path.join(dir, 'profiles.json'));
    const [owner, stranger] = await Promise.all([
      acceptedProfile(profiles, { nick: 'Owner', color: 'p-1', role: 'host' }),
      acceptedProfile(profiles, { nick: 'Stranger', color: 'p-2', role: 'guest' }),
    ]);
    const frameId = 'a'.repeat(32);
    const record = matchRecord(owner.profileId, frameId);
    let rendered = 0;
    let failure: Error | 'lobby-only' | undefined;
    const handler = createStatisticsHandler(
      { getMatchRecords: () => [record], flushMatchWrites: () => Promise.resolve() },
      profiles,
      createAuthRateLimiter('local'),
      {},
      (frame) => {
        if (failure === 'lobby-only') return failure;
        rendered++;
        expect(frame.panoId).toBe('saved');
        return failure ? Promise.reject(failure) : Promise.resolve(Buffer.from('synthetic-jpeg'));
      },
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
    const payload: unknown = await detail?.json();
    checkMatchSummary(payload, match.id, record);
    expect(JSON.stringify(payload)).not.toContain(owner.profileId);
    const frames = `/matches/${match.id}/frames`;
    const frame = `${frames}/1/${frameId}`;
    expect((await call(frame, stranger.profileToken))?.status).toBe(404);
    expect((await call(`${frames}/2/${frameId}`, owner.profileToken))?.status).toBe(404);
    expect((await call(`${frames}/1/${'c'.repeat(32)}`, owner.profileToken))?.status).toBe(404);
    expect(rendered).toBe(0);
    failure = 'lobby-only';
    expect((await call(frame, owner.profileToken))?.status).toBe(409);
    failure = undefined;
    const image = await call(frame, owner.profileToken);
    expect(image?.status).toBe(200);
    expect(image?.headers.get('content-type')).toBe('image/jpeg');
    expect(await image?.text()).toBe('synthetic-jpeg');
    failure = new GeoError({ code: 'GEO_QUOTA_CEILING', causeDetail: 'test exhausted budget' });
    const quotaError = await call(frame, owner.profileToken);
    expect(quotaError?.status).toBe(429);
    expect(quotaError?.headers.get('cache-control')).toBe('no-store');
    failure = new Error('test provider unavailable');
    const upstreamError = await call(frame, owner.profileToken);
    expect(upstreamError?.status).toBe(502);
    expect(upstreamError?.headers.get('cache-control')).toBe('no-store');
    expect(rendered).toBe(3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('statistics opened immediately after a match include it once the write settles', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geoaissr-statistics-write-'));
  try {
    const profiles = new ProfileStore(path.join(dir, 'profiles.json'));
    const owner = await acceptedProfile(profiles, { nick: 'Owner', color: 'p-1', role: 'host' });
    const records: MatchRecord[] = [];
    const pending = Promise.withResolvers<undefined>();
    const handler = createStatisticsHandler(
      { getMatchRecords: () => records, flushMatchWrites: () => pending.promise },
      profiles,
      createAuthRateLimiter('local'),
      {},
    );
    const url = new URL('http://localhost/api/statistics');
    const request = new Request(url, {
      headers: { authorization: `Bearer ${owner.profileToken}` },
    });
    const response = handler(request, url);
    records.push(matchRecord(owner.profileId, 'a'.repeat(32)));
    pending.resolve(undefined);
    expect(await (await response)?.json()).toMatchObject({ matches: [{ playedRounds: 1 }] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The same match is visible to both members, but their intermediate pins are not shared.
test('the replay API only returns the signed-in player’s human trail', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geoaissr-statistics-trail-'));
  try {
    const profiles = new ProfileStore(path.join(dir, 'profiles.json'));
    const [owner, guest] = await Promise.all([
      acceptedProfile(profiles, { nick: 'Owner', color: 'p-1', role: 'host' }),
      acceptedProfile(profiles, { nick: 'Guest', color: 'p-3', role: 'guest' }),
    ]);
    const record = matchRecord(owner.profileId, 'a'.repeat(32));
    const round = record.rounds[0];
    const participant = record.participants[0];
    if (!round?.answers || !participant) throw new Error('Invalid replay fixture');
    record.participants.push({ ...participant, id: 'g', profileId: guest.profileId });
    const ownerTrail = [
      { lat: 21, lng: 19 },
      { lat: 1, lng: 1 },
    ];
    const guestTrail = [
      { lat: 36, lng: 77 },
      { lat: 1, lng: 1 },
    ];
    const score = { lat: 1, lng: 1, distanceKm: 1, roundScore: 1 };
    round.answers.push(
      { ...score, id: 'a', privateGuessTrail: ownerTrail },
      { ...score, id: 'g', privateGuessTrail: guestTrail },
    );
    const botAnswer = round.answers[0];
    const step = botAnswer?.bot?.journal?.steps[0];
    if (!botAnswer || !step) throw new Error('Missing bot fixture');
    Object.assign(botAnswer, score);
    step.currentGuess = { lat: 44, lng: 11 };
    const matchId = getStatisticsOverview([record], owner, 'self', 0)?.matches[0]?.id;
    const handler = createStatisticsHandler(
      { getMatchRecords: () => [record], flushMatchWrites: () => Promise.resolve() },
      profiles,
      createAuthRateLimiter('local'),
      {},
    );
    const url = new URL(`http://localhost/api/statistics/matches/${matchId ?? ''}`);
    for (const [profile, ownId, ownTrail, otherId] of [
      [owner, 'a', ownerTrail, 'g'],
      [guest, 'g', guestTrail, 'a'],
    ] as const) {
      const headers = { authorization: `Bearer ${profile.profileToken}` };
      const response = await handler(new Request(url, { headers }), url);
      expect(response?.status).toBe(200);
      const body = await response?.text();
      expect(body).not.toContain('privateGuessTrail');
      const replay = JSON.parse(body ?? '{}') as StatisticsMatchDetail;
      const peer = replay.rounds[0]?.answers.find((answer) => answer.id === otherId);
      expect(peer).toBeDefined();
      expect(peer).not.toHaveProperty('guessTrail');
      expect(replay).toMatchObject({
        rounds: [
          {
            answers: [
              { id: 'b', guessTrail: [step.currentGuess, { lat: 1, lng: 1 }] },
              { id: 'a', ...(ownId === 'a' ? { guessTrail: ownTrail } : {}) },
              { id: 'g', ...(ownId === 'g' ? { guessTrail: ownTrail } : {}) },
            ],
          },
        ],
      });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=directory previews work without a seat or paid requests; fails_when=real
// controls stay enabled or a different viewer can load a frame; why_new=room tests inject
// a renderer; seam=synthetic durable match; no_claim=provider availability.
test('directory replay offers only local frames from a shared match and round', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'directory-frames-'));
  try {
    const profiles = new ProfileStore(path.join(dir, 'profiles.json'));
    const owner = await acceptedProfile(profiles, { nick: 'Owner', color: 'p-1', role: 'host' });
    const stranger = await acceptedProfile(profiles, {
      nick: 'Guest',
      color: 'p-2',
      role: 'guest',
    });
    const realId = 'a'.repeat(32);
    const fakeId = 'c'.repeat(32);
    const record = matchRecord(owner.profileId, realId);
    const step = record.rounds[0]?.answers?.[0]?.bot?.journal?.steps[0];
    if (!step) throw new Error('Missing journal');
    step.frames.push({
      label: 'South',
      thumbUrl: `/thumb/${fakeId}`,
      replay: { ...archivedCamera, heading: 180, fakeSceneIndex: 0 },
    });
    const file = path.join(dir, 'matches.jsonl');
    await appendMatchRecord(file, record);
    const archive = createProfileArchive(file, profiles, createAuthRateLimiter('local'), {
      answers: {},
      journals: new Map(),
    });
    const match = getStatisticsOverview([record], owner, 'self', 0)?.matches[0];
    if (!match) throw new Error('Missing match');
    const prefix = `http://localhost/api/statistics/matches/${match.id}`;
    function get(suffix: string, viewer = owner) {
      const url = new URL(`${prefix}${suffix}`);
      const headers = { [statisticsViewerHeader]: encodeStatisticsViewer(viewer.profileId) };
      return archive(viewer, new Request(url, { headers }), url, '127.0.0.1');
    }
    const response = await get('');
    if (!response) throw new Error('Missing match response');
    const detail = (await response.json()) as StatisticsMatchDetail;
    const frames = detail.rounds[0]?.answers[0]?.bot?.journal?.steps[0]?.frames;
    expect(frames?.[0]?.thumbUrl).toBe(`/thumb/${realId}`);
    expect(frames?.[0]).not.toHaveProperty('replay');
    expect(frames?.[1]?.replay?.fakeSceneIndex).toBe(0);
    expect((await get(`/frames/1/${realId}`))?.status).toBe(404);
    expect((await get(`/frames/1/${fakeId}`, stranger))?.status).toBe(404);
    expect((await get(`/frames/2/${fakeId}`))?.status).toBe(404);
    const image = await get(`/frames/1/${fakeId}`);
    if (!image) throw new Error('Missing frame response');
    expect(image.status).toBe(200);
    expect(image.headers.get('cache-control')).toBe('no-store');
    expect(image.headers.get('content-type')).toBe('image/jpeg');
    expect((await image.blob()).size).toBeGreaterThan(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=the owner can reopen the original synthetic NMPZ view after the live cache is cleared;
// fails_when=the journal drops camera metadata or archive rendering changes the frame; seam=on-disk statistics archive.
test('an NMPZ observation survives the live cache in match history', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'directory-nmpz-'));
  try {
    const profiles = new ProfileStore(path.join(dir, 'profiles.json'));
    const owner = await acceptedProfile(profiles, { nick: 'Owner', color: 'p-1', role: 'host' });
    const thumbs = createThumbStore();
    const quota = createQuotaManager(path.join(dir, 'quota.json'));
    const images = createBotImageService({
      serverKey: null,
      fakeMode: true,
      quotaManager: quota,
      thumbStore: thumbs,
    });
    const target = await createFakeLocationService().prepareRoundLocation({
      map: 'standard',
      region: 'country:FRA',
      excludeCountryIds: [],
    });
    const dimensions = { width: 448, height: 252 };
    const nmpzFrame = await images.prepareNmpzFrame(target, dimensions, () => true);
    if (!nmpzFrame) throw new Error('No prepared frame');
    const [view] = await images.getObserveViews({ target: { ...target, nmpzFrame }, size: 256 });
    if (!view) throw new Error('No observation');
    const record = matchRecord(owner.profileId, view.thumbId);
    record.nmpz = true;
    record.moveEnabled = false;
    record.region = target.region;
    const round = record.rounds[0];
    const step = round?.answers?.[0]?.bot?.journal?.steps[0];
    const [observation] = addThumbToJournal([], makeThumb(0, 'observe', view), 0);
    if (!round || !step || !observation) throw new Error('Missing journal');
    round.targetLat = target.lat;
    round.targetLng = target.lng;
    round.countryId = target.countryId;
    round.fakeSceneIndex = target.fakeSceneIndex;
    step.frames = observation.frames;
    const file = path.join(dir, 'matches.jsonl');
    await appendMatchRecord(file, record);
    thumbs.clear();
    expect(thumbs.get(view.thumbId)).toBeNull();
    const archive = createProfileArchive(file, profiles, createAuthRateLimiter('local'), {
      answers: {},
      journals: new Map(),
    });
    const match = getStatisticsOverview([record], owner, 'self', 0)?.matches[0];
    if (!match) throw new Error('Missing match');
    const prefix = `http://localhost/api/statistics/matches/${match.id}`;
    function get(suffix: string) {
      const url = new URL(`${prefix}${suffix}`);
      const headers = { [statisticsViewerHeader]: encodeStatisticsViewer(owner.profileId) };
      return archive(owner, new Request(url, { headers }), url, '127.0.0.1');
    }
    const detail = (await (await get(''))?.json()) as StatisticsMatchDetail;
    expect(detail.nmpz).toBe(true);
    expect(detail.rounds[0]?.answers[0]?.bot?.journal?.steps[0]?.frames[0]?.replay).toMatchObject({
      dimensions,
      heading: nmpzFrame.heading,
      pitch: 0,
      fov: 90,
      fakeSceneIndex: 1,
    });
    const replay = await get(`/frames/1/${view.thumbId}`);
    expect(replay?.status).toBe(200);
    if (!replay) throw new Error('Missing replay response');
    const jpeg = Buffer.from(await replay.arrayBuffer());
    expect(await sharp(jpeg).metadata()).toMatchObject({ ...dimensions, format: 'jpeg' });
    expect(jpeg.equals(nmpzFrame.jpeg)).toBe(true);
    expect(quota.getState().staticRequests).toBe(0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: a current portrait follows a profile across renames. A seat, a bot or a namesake
// must never inherit another user's wardrobe from the same match.
test('statistics resolve only the selected profile and reflect wardrobe changes', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'statistics-portrait-'));
  try {
    const profiles = new ProfileStore(path.join(dir, 'profiles.json'));
    const owner = await acceptedProfile(profiles, { nick: 'Owner', role: 'host', color: 'p-1' });
    const peer = await acceptedProfile(profiles, {
      nick: 'Twin',
      role: 'guest',
      color: 'p-2',
      avatar: { ...defaultAvatar(false), outfit: 'poncho' },
    });
    const record = matchRecord(owner.profileId, 'a'.repeat(32));
    const seat = record.participants[0];
    if (!seat) throw new Error('Fixture needs a human seat');
    record.participants.push(
      { ...seat, id: 'c', name: 'Owner', profileId: peer.profileId, color: 'p-3' },
      { ...seat, id: 'd', name: 'Owner', profileId: undefined, color: 'p-4' },
    );
    const handler = createStatisticsHandler(
      { getMatchRecords: () => [record], flushMatchWrites: () => Promise.resolve() },
      profiles,
      createAuthRateLimiter('local'),
      {},
    );
    async function overview(id = 'self') {
      const url = new URL(`http://localhost/api/statistics?player=${id}`);
      const req = new Request(url, { headers: { authorization: `Bearer ${owner.profileToken}` } });
      const response = await handler(req, url, '127.0.0.1');
      if (!response?.ok) throw new Error('Missing statistics response');
      const data = (await response.json()) as StatisticsOverview;
      expect(JSON.stringify(data)).not.toContain(peer.profileId);
      expect(JSON.stringify(data)).not.toContain(peer.profileToken);
      return data;
    }
    const own = await overview();
    expect(own.selectedAvatar).toEqual(owner.avatar);
    const id = own.players.find((p) => p.color === 'p-3')?.id;
    const legacy = own.players.find((p) => p.color === 'p-4')?.id;
    if (!id || !legacy) throw new Error('Missing namesakes');
    expect((await overview(id)).selectedAvatar).toEqual(peer.avatar);
    const edited = await profiles.edit(peer.profileId, 'New name', 'p-5', {
      ...defaultAvatar(true),
      outfit: 'moto',
    });
    expect((await overview(id)).selectedAvatar).toEqual(edited.avatar);
    expect((await overview(legacy)).selectedAvatar).toBeUndefined();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('win tables are scoped to participation even for hosts, never to the whole archive', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geoaissr-statistics-wins-'));
  try {
    const profiles = new ProfileStore(path.join(dir, 'profiles.json'));
    const host = await acceptedProfile(profiles, { nick: 'Host', color: 'p-1', role: 'host' });
    const guest = await acceptedProfile(profiles, { nick: 'Guest', color: 'p-2', role: 'guest' });
    const record = matchRecord(guest.profileId, 'a'.repeat(32));
    const handler = createStatisticsHandler(
      { getMatchRecords: () => [record], flushMatchWrites: () => Promise.resolve() },
      profiles,
      createAuthRateLimiter('local'),
      {},
    );
    async function overview(token: string) {
      const url = new URL('http://localhost/api/statistics?offset=1');
      const request = new Request(url, { headers: { authorization: `Bearer ${token}` } });
      const response = await handler(request, url);
      if (!response?.ok) throw new Error('Missing overview');
      return (await response.json()) as StatisticsOverview;
    }
    const outside = await overview(host.profileToken);
    expect(outside.winTable).toEqual([]);
    expect(outside.winBreakdown).toEqual({
      characters: [],
      charactersWithOthers: [],
      modelsWithOthers: [],
    });
    const own = await overview(guest.profileToken);
    expect(own.matches).toEqual([]);
    expect(own.winTable).toEqual([
      { name: 'Guest', isAi: false, isSelf: true, wins: 1, games: 1 },
      { name: 'Неизвестная модель', isAi: true, wins: 0, games: 1 },
    ]);
    expect(own.winBreakdown).toEqual({
      characters: [
        { name: 'Guest', isAi: false, isSelf: true, wins: 1, games: 1 },
        { name: 'Bot', isAi: true, wins: 0, games: 1 },
      ],
      charactersWithOthers: [],
      modelsWithOthers: [],
    });
    expect(JSON.stringify(own)).not.toContain(guest.profileId);
    expect(JSON.stringify(own)).not.toContain(guest.profileToken);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function apiMatch(guestId: string, hostId: string, day: string, name: string, model: string) {
  const record = matchRecord(guestId, 'a'.repeat(32));
  record.endedAt = `2026-11-${day}T00:10:00.000Z`;
  const [guest, bot] = record.participants;
  const round = record.rounds[0];
  if (!guest || !bot || !round) throw new Error('Missing API fixture');
  record.participants.push({ ...guest, id: 'host', name: 'Host', profileId: hostId, rank: 3 });
  bot.name = name;
  round.bots.push({
    botId: bot.id,
    name,
    harness: 'api',
    model,
    hadGuessBeforeStop: false,
    timeToFirstGuessMs: null,
    timeToLastGuessMs: null,
    turnsUsed: 0,
    score: 0,
    distanceKm: null,
    terminationReason: 'done',
  });
  return record;
}

test('win tables count private routes exactly but only show public aliases to guests and hosts', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geoaissr-statistics-routes-'));
  try {
    const profiles = new ProfileStore(path.join(dir, 'profiles.json'));
    const guest = await acceptedProfile(profiles, { nick: 'Guest', color: 'p-1', role: 'guest' });
    const host = await acceptedProfile(profiles, { nick: 'Host', color: 'p-3', role: 'host' });
    const route = 'private/primary:free';
    const old = apiMatch(guest.profileId, host.profileId, '21', 'Old', route);
    const other = apiMatch(guest.profileId, host.profileId, '22', 'Atlas', 'private/other');
    const recent = apiMatch(guest.profileId, host.profileId, '23', 'Atlas', route);
    const [human, bot] = recent.participants;
    const round = recent.rounds[0];
    const telemetry = round?.bots[0];
    if (!human || !bot || !round || !telemetry) throw new Error('Missing API seats');
    human.rank = 2;
    recent.participants.push({ ...bot, id: 'copy', name: 'Copy', rank: 1, totalScore: 2 });
    round.bots.push({ ...telemetry, botId: 'copy', name: 'Copy', score: 2 });

    const legacy = apiMatch(guest.profileId, host.profileId, '24', 'Scout', '');
    const saved = legacy.rounds[0];
    const answer = saved?.answers?.[0];
    if (!saved || !answer) throw new Error('Missing legacy answer');
    saved.bots = [];
    answer.bot = { roleModels: { brain: 'private/brain', eyes: 'private/eyes' } };
    const handler = createStatisticsHandler(
      {
        getMatchRecords: () => [old, other, recent, legacy],
        flushMatchWrites: () => Promise.resolve(),
      },
      profiles,
      createAuthRateLimiter('local'),
      {},
    );
    const url = new URL('http://localhost/api/statistics');
    for (const viewer of [guest, host]) {
      const headers = { authorization: `Bearer ${viewer.profileToken}` };
      const response = await handler(new Request(url, { headers }), url);
      if (!response?.ok) throw new Error('Missing statistics');
      const data = (await response.json()) as StatisticsOverview;
      expect(JSON.stringify(data)).not.toContain('private/');
      expect(data.winBreakdown?.characters.filter((row) => row.isAi)).toEqual([
        { name: 'Copy', isAi: true, wins: 1, games: 1 },
        { name: 'Scout', isAi: true, wins: 0, games: 4 },
      ]);
      expect(data.winBreakdown?.charactersWithOthers).toEqual(data.winBreakdown?.characters);
      expect(data.winBreakdown?.modelsWithOthers).toEqual(data.winTable);
      expect(data.winTable?.filter((row) => row.isAi)).toEqual([
        { name: 'Atlas', isAi: true, wins: 1, games: 2 },
        { name: 'Atlas №2', isAi: true, wins: 0, games: 1 },
        { name: 'Scout', isAi: true, wins: 0, games: 1 },
      ]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function botStandings(records: MatchRecord[]) {
  const viewer = { profileId: 'guest', nick: 'Guest', color: 'p-1' } as const;
  const overview = getStatisticsOverview(records, viewer, 'self', 0, { includeWinTable: true });
  return overview?.winTable?.filter((row) => row.isAi);
}

test('Detective eyes stay private on CLI reuse with a CLI brain or missing harness evidence', () => {
  for (const withTelemetry of [true, false]) {
    const eyes = 'private/vision';
    const detective = apiMatch('guest', 'host', '21', 'Scout', 'primary');
    const cli = apiMatch('guest', 'host', '22', 'Atlas', eyes);
    const round = detective.rounds[0];
    const answer = round?.answers?.[0];
    const brain = round?.bots[0];
    const reused = cli.rounds[0]?.bots[0];
    if (!round || !answer || !brain || !reused) throw new Error('Missing Detective fixture');
    brain.harness = 'codex';
    if (!withTelemetry) round.bots = [];
    answer.bot = { roleModels: { brain: 'primary', eyes } };
    reused.harness = 'claude';
    expect(botStandings([detective, cli])).toEqual([
      { name: 'Atlas', isAi: true, wins: 0, games: 1 },
      { name: withTelemetry ? 'primary' : 'Scout', isAi: true, wins: 0, games: 1 },
    ]);
  }
});

test('a private route as the newest bot name falls back to the latest safe alias', () => {
  const route = 'private/primary';
  expect(
    botStandings([
      apiMatch('guest', 'host', '21', 'Old', route),
      apiMatch('guest', 'host', '22', 'Scout', route),
      apiMatch('guest', 'host', '23', route, route),
    ]),
  ).toEqual([{ name: 'Scout', isAi: true, wins: 0, games: 3 }]);
});

function standings(records: MatchRecord[], player = 'self', offset = 0) {
  const viewer = { profileId: 'guest', nick: 'Guest', color: 'p-1' } as const;
  const overview = getStatisticsOverview(records, viewer, player, offset, {
    includeWinTable: true,
    limit: 1,
  });
  if (!overview?.winBreakdown) throw new Error('Missing standings');
  return { ...overview, winBreakdown: overview.winBreakdown };
}

function copiedBots(day: string, tied: boolean) {
  const record = apiMatch('guest', 'host', day, 'Old', 'alpha');
  const [viewer, bot, peer] = record.participants;
  const round = record.rounds[0];
  const telemetry = round?.bots[0];
  if (!viewer || !peer || !bot || !round || !telemetry) throw new Error('Missing seats');
  for (const human of [viewer, peer]) {
    human.rank = 3;
    human.totalScore = 0;
    human.answeredRounds = 0;
    human.totalDistanceKm = 0;
  }
  bot.rank = tied ? 1 : 2;
  record.participants.push({ ...bot, id: 'private-copy-id', name: 'Atlas', rank: 1 });
  telemetry.harness = 'codex';
  round.bots.push({ ...telemetry, botId: 'private-copy-id', name: 'Atlas' });
  delete round.answers;
  return record;
}

test('a bot rename and model change preserve character totals across legacy games and filters', () => {
  const recent = apiMatch('guest', 'host', '24', 'Atlas', 'beta');
  recent.participants.pop();
  const telemetry = recent.rounds[0]?.bots[0];
  if (!telemetry) throw new Error('Missing telemetry');
  telemetry.harness = 'codex';
  const stopped = copiedBots('20', false);
  stopped.plannedRounds = 2;
  const records = [copiedBots('21', false), recent, copiedBots('22', true), stopped];
  const own = standings(records);
  const peer = own.players.find((p) => p.name === 'Host');
  if (!peer) throw new Error('Missing peer');
  const page = standings(records, peer.id, 9);
  expect(page.matches).toEqual([]);
  expect(page.winBreakdown).toEqual(own.winBreakdown);
  expect(JSON.stringify(page.winBreakdown)).not.toContain('private-copy-id');
  const guest = { name: 'Guest', isAi: false, isSelf: true, wins: 0, games: 2 };
  const host = { name: 'Host', isAi: false, wins: 0, games: 2 };
  const first = { name: 'Atlas', isAi: true, wins: 0, games: 2 };
  const copy = { name: 'Atlas №2', isAi: true, wins: 1, games: 2 };
  expect(own.winBreakdown).toEqual({
    characters: [copy, { ...guest, wins: 1, games: 3 }, { ...first, games: 3 }, host],
    charactersWithOthers: [copy, first, guest, host],
    modelsWithOthers: [{ name: 'alpha', isAi: true, wins: 1, games: 2 }, guest, host],
  });
  expect(own.winTable?.filter((row) => row.isAi)).toEqual([
    { name: 'alpha', isAi: true, wins: 1, games: 2 },
    { name: 'beta', isAi: true, wins: 0, games: 1 },
  ]);
});

test('namesake character labels survive reversed finishes in later games without other humans', () => {
  function finish(day: string, copyWins: boolean) {
    const record = copiedBots(day, false);
    const [viewer, original, peer, copy] = record.participants;
    if (!viewer || !original || !peer || !copy) throw new Error('Missing namesakes');
    original.name = 'Atlas';
    const [winner, runnerUp] = copyWins ? ([copy, original] as const) : ([original, copy] as const);
    winner.rank = 1;
    runnerUp.rank = 2;
    record.participants = [winner, runnerUp, viewer];
    if (!copyWins) record.participants.push(peer);
    return record;
  }
  const first = finish('21', false);
  const original = { name: 'Atlas', isAi: true, wins: 1, games: 1 };
  const copy = { name: 'Atlas №2', isAi: true, wins: 0, games: 1 };
  const before = standings([first]).winBreakdown;
  expect(before.characters.filter((row) => row.isAi)).toEqual([original, copy]);
  const stopped = apiMatch('guest', 'host', '24', 'Atlas', 'alpha');
  stopped.plannedRounds = 2;
  const extra = stopped.participants[1];
  if (!extra) throw new Error('Missing stopped bot');
  extra.id = 'another-private-id';
  const after = standings([first, finish('22', true), finish('23', true), stopped]).winBreakdown;
  expect(after.characters.filter((row) => row.isAi)).toEqual([
    { ...copy, wins: 2, games: 3 },
    { ...original, games: 3 },
  ]);
  expect(after.charactersWithOthers.filter((row) => row.isAi)).toEqual([original, copy]);
});

test('excluded matches still protect API and vision aliases in both filtered standings', () => {
  const route = 'private/api';
  const eyes = 'private/vision';
  const old = apiMatch('guest', 'host', '20', 'Scout', route);
  old.participants.pop();
  const answer = old.rounds[0]?.answers?.[0];
  if (!answer) throw new Error('Missing Detective answer');
  answer.bot = { roleModels: { brain: route, eyes } };
  const newer = apiMatch('guest', 'host', '21', route, route);
  const newest = apiMatch('guest', 'host', '22', eyes, route);
  for (const game of [newer, newest]) {
    const telemetry = game.rounds[0]?.bots[0];
    if (!telemetry) throw new Error('Missing CLI telemetry');
    telemetry.harness = 'codex';
  }
  const { winBreakdown, winTable } = standings([newer, newest, old]);
  expect(JSON.stringify({ winBreakdown, winTable })).not.toContain('private/');
  for (const table of [winBreakdown.charactersWithOthers, winBreakdown.modelsWithOthers]) {
    expect(table.filter((row) => row.isAi)).toEqual([
      { name: 'Scout', isAi: true, wins: 0, games: 2 },
    ]);
  }
});

test('all four standings reject sensitive aliases, internal IDs and numbered private copies', () => {
  const route = 'private/primary';
  const token = 'a'.repeat(32);
  for (const alias of [
    route,
    `${route} 2`,
    `${route} 2 2`,
    'sk-secret',
    token,
    `${token} 2`,
    'b',
    'b 10 2',
  ]) {
    const latest = apiMatch('guest', 'host', '23', alias, route);
    const safe = apiMatch('guest', 'host', '22', 'Scout 2', route);
    const old = apiMatch('guest', 'host', '21', 'Old', route);
    for (const records of [[latest], [old, safe, latest]]) {
      const { winTable, winBreakdown } = standings(records);
      const name = records.length === 1 ? 'Бот' : 'Scout 2';
      for (const table of [
        winTable,
        winBreakdown.modelsWithOthers,
        winBreakdown.characters,
        winBreakdown.charactersWithOthers,
      ]) {
        expect(table?.filter((row) => row.isAi)).toEqual([
          { name, isAi: true, wins: 0, games: records.length },
        ]);
      }
    }
  }
});

test('a copied bot cannot publish the source seat ID, but a distinct public label survives', () => {
  const source = apiMatch('guest', 'host', '21', 'Scout', 'private/source');
  const copy = apiMatch('guest', 'host', '22', 'b 2', 'private/copy');
  const bot = copy.participants[1];
  const telemetry = copy.rounds[0]?.bots[0];
  if (!bot || !telemetry) throw new Error('Missing copied bot');
  bot.id = 'copy';
  telemetry.botId = 'copy';
  const { winTable, winBreakdown } = standings([source, copy]);
  for (const table of [winTable, ...Object.values(winBreakdown)]) {
    expect(
      table
        ?.filter((row) => row.isAi)
        .map((row) => row.name)
        .sort((a, b) => a.localeCompare(b, 'en')),
    ).toEqual(['Scout', 'Бот']);
  }
});

test('a later lower-ID namesake cannot take the first character label in either table', () => {
  const first = apiMatch('guest', 'host', '21', 'Atlas', 'private/first');
  const later = apiMatch('guest', 'host', '22', 'Atlas', 'private/later');
  later.participants.pop();
  const [viewer, bot] = later.participants;
  const telemetry = later.rounds[0]?.bots[0];
  if (!viewer || !bot || !telemetry) throw new Error('Missing namesake');
  bot.id = 'a-later';
  telemetry.botId = 'a-later';
  bot.rank = 1;
  viewer.rank = 2;
  const original = { name: 'Atlas', isAi: true, wins: 0, games: 1 };
  const { characters, charactersWithOthers } = standings([first, later]).winBreakdown;
  expect(characters.filter((row) => row.isAi)).toEqual([
    { name: 'Atlas №2', isAi: true, wins: 1, games: 1 },
    original,
  ]);
  expect(charactersWithOthers.filter((row) => row.isAi)).toEqual([original]);
});

test('all standings hide truncated private copies without hiding short public aliases', () => {
  const route = 'private/abcdefghijklmnop';
  const internal = 'internalabcdefghijklmnop';
  const source = apiMatch('guest', 'host', '21', 'Scout', 'private/source');
  const bot = source.participants[1];
  const telemetry = source.rounds[0]?.bots[0];
  if (!bot || !telemetry) throw new Error('Missing source bot');
  bot.id = internal;
  telemetry.botId = internal;
  for (const [model, alias, expected] of [
    [route, 'private/abcdefghijklmn 2', 'Бот'],
    [route, 'private/abcdefghijklm 10', 'Бот'],
    [route, 'internalabcdefghijklmn 2', 'Бот'],
    ['private/abcdefghijkl', 'private/abcdefghijkl 1 2', 'Бот'],
    [route, 'private 2', 'private 2'],
  ] as const) {
    const copy = apiMatch('guest', 'host', '22', alias, model);
    const { winTable, winBreakdown } = standings([source, copy]);
    for (const table of [winTable, ...Object.values(winBreakdown)]) {
      const names = table?.filter((row) => row.isAi).map((row) => row.name);
      expect(names).toHaveLength(2);
      expect(names).toContain('Scout');
      expect(names).toContain(expected);
    }
  }
});

function personalApi(
  profiles: ProfileStore,
  records: MatchRecord[],
  accountId?: string,
  viewer = accountId,
) {
  const handler = createStatisticsHandler(
    { getMatchRecords: () => records, flushMatchWrites: () => Promise.resolve() },
    profiles,
    createAuthRateLimiter('local'),
    {},
    undefined,
    undefined,
    accountId ? () => profiles.getById(accountId) : undefined,
  );
  async function request(token: string, route: string, update?: unknown) {
    const url = new URL(`http://localhost/api/statistics${route}`);
    const headers = new Headers({ 'content-type': 'application/json' });
    if (token) headers.set('authorization', `Bearer ${token}`);
    if (viewer) headers.set(statisticsViewerHeader, encodeStatisticsViewer(viewer));
    const req = new Request(url, {
      headers,
      method: update ? 'POST' : 'GET',
      body: JSON.stringify(update),
    });
    const response = await handler(req, url, undefined, accountId ? () => true : undefined);
    if (!response) throw new Error('Missing statistics response');
    return response;
  }
  return {
    request,
    async get(token: string) {
      const response = await request(token, '');
      expect(response.status).toBe(200);
      return (await response.json()) as StatisticsOverview;
    },
    async save(token: string, update: unknown) {
      return (await request(token, '/preferences', update)).status;
    },
    detail: (token: string, id: string) => request(token, `/matches/${id}`),
  };
}

test('profile codes and accounts cannot read or edit statistics until acknowledgement', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pending-statistics-'));
  try {
    const profiles = new ProfileStore(path.join(dir, 'profiles.json'));
    const pending = await profiles.create({ nick: 'Owner', color: 'p-1', role: 'host' });
    const records = [matchRecord(pending.profileId, 'a'.repeat(32))];
    const match = getStatisticsOverview(records, pending, 'self', 0)?.matches[0];
    if (!match) throw new Error('Missing pending match');
    const clients = [
      [personalApi(profiles, records), pending.profileToken],
      [personalApi(profiles, records, pending.profileId), ''],
    ] as const;
    for (const [api, token] of clients) {
      expect((await api.request(token, '')).status).toBe(401);
      expect((await api.detail(token, match.id)).status).toBe(401);
      expect(await api.save(token, { filter: 'all' })).toBe(401);
      expect(await api.save(token, { matchId: match.id, excluded: true })).toBe(401);
    }
    expect(profiles.getById(pending.profileId)).toEqual(pending);
    await profiles.acceptDiagnostics(pending.profileId);
    for (const [api, token] of clients) {
      expect((await api.get(token)).matches[0]?.id).toBe(match.id);
      expect((await api.detail(token, match.id)).status).toBe(200);
      expect(await api.save(token, { filter: 'all' })).toBe(204);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// protects=durable personal changes without revising a shared loss or replay;
// fails_when=a failed write leaks, a retry toggles or a viewer edits another archive; no_claim=browser rendering.
test('only participants can exclude their own copy, retry a failure and restore after reopening', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'personal-statistics-'));
  try {
    const file = path.join(dir, 'profiles.json');
    const profiles = new ProfileStore(file);
    const winner = await acceptedProfile(profiles, { nick: 'Winner', color: 'p-1', role: 'guest' });
    const loser = await acceptedProfile(profiles, { nick: 'Host', color: 'p-2', role: 'host' });
    const stranger = await acceptedProfile(profiles, {
      nick: 'Other',
      color: 'p-3',
      role: 'guest',
    });
    const records = [apiMatch(winner.profileId, loser.profileId, '01', 'Bot', 'private')];
    const original = structuredClone(records);
    const api = personalApi(profiles, records);
    const token = loser.profileToken;
    const before = await api.get(token);
    const other = await api.get(winner.profileToken);
    const matchId = before.matches[0]?.id;
    if (!matchId) throw new Error('Missing personal match');
    expect(before.winTable?.find((row) => row.isSelf)).toMatchObject({ games: 1, wins: 0 });
    const exclude = { matchId, excluded: true };
    const stale = personalApi(profiles, records, winner.profileId, loser.profileId);
    expect(await stale.save('', exclude)).toBe(412);
    expect(await stale.save('', { filter: 'all' })).toBe(412);
    expect((await stale.request('', '')).status).toBe(412);
    expect((await stale.detail('', matchId)).status).toBe(412);
    const unbound = personalApi(profiles, records, winner.profileId, '');
    expect(await unbound.save('', exclude)).toBe(412);
    expect(await api.get(winner.profileToken)).toEqual(other);
    expect(await api.save('', exclude)).toBe(401);
    expect(await api.save(stranger.profileToken, exclude)).toBe(404);
    expect(await api.save(token, { ...exclude, profileId: winner.profileId })).toBe(400);
    expect(await api.save(token, { filter: 'unknown' })).toBe(400);
    renameSync(file, `${file}.saved`);
    mkdirSync(file);
    expect(await api.save(token, exclude)).toBe(503);
    expect(await api.get(token)).toEqual(before);
    rmSync(file, { recursive: true });
    renameSync(`${file}.saved`, file);
    expect(await api.save(token, exclude)).toBe(204);
    expect(await api.save(token, exclude)).toBe(204);
    const reopened = personalApi(new ProfileStore(file), records);
    const hidden = await reopened.get(token);
    expect(hidden.excludedMatches?.map((m) => m.id)).toEqual([matchId]);
    expect(hidden.matches).toEqual([]);
    expect(hidden.winTable).toEqual(before.winTable);
    expect(hidden.winBreakdown).toEqual(before.winBreakdown);
    expect(await reopened.get(winner.profileToken)).toEqual(other);
    expect((await reopened.detail(token, matchId)).status).toBe(200);
    expect((await reopened.detail(stranger.profileToken, matchId)).status).toBe(404);
    for (let i = 0; i < 2; i++)
      expect(await reopened.save(token, { matchId, excluded: false })).toBe(204);
    expect(await reopened.get(token)).toEqual(before);
    expect(records).toEqual(original);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
