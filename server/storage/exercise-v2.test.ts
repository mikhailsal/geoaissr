import { expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import type { MatchRecord, StoredProfile } from '../../shared/storage-schemas.ts';
import { AccountStore } from '../accounts/store.ts';
import type { AppPaths } from '../paths.ts';
import { exercise } from './exercise.ts';
import { ProfileStore } from './profiles.ts';
import { disposable, pathsAt, read } from './recovery-fixture.ts';
import { getStatisticsOverview } from './statistics.ts';

// Freeze the 650a9fbf exercise fixtures here. The peer must not import the candidate's
// fixture builders, match reader or writer, or need git history on the test runner.
const countryNameRu = 'Россия'; // language-fixture: the v2 exercise's stored label
const goals = { scoreTarget: 150_000, startingHealth: 5000 };
const growth = { roundGrowthEnabled: true, roundGrowthPercent: 12, roundGrowthStartRound: 3 };
type V2Round = Omit<MatchRecord['rounds'][number], 'countryName'> & { countryNameRu: string };
type V2Match = Omit<MatchRecord, 'version' | 'rounds'> & { version: 2; rounds: V2Round[] };

function fixture(profile: StoredProfile, id: string): V2Match {
  return {
    version: 2,
    matchId: id,
    // Keep the historical seed unchanged and prove the return reader preserves new rules.
    ...(id !== 'exercise-historical' && {
      countryBonus: { countryBonusEnabled: true, countryMultiplier: 1.4, countryScoreCap: 6200 },
    }),
    startedAt: '2024-01-01T00:00:00.000Z',
    endedAt: '2024-01-01T00:01:00.000Z',
    map: 'standard',
    region: 'world',
    plannedRounds: 1,
    playedRounds: 1,
    moveEnabled: false,
    participants: [
      {
        profileId: profile.profileId,
        id: 'seat',
        name: profile.nick,
        isAi: false,
        color: profile.color,
        totalScore: 321,
        rank: 1,
        answeredRounds: 1,
        totalDistanceKm: 12,
      },
    ],
    humanVsAi: { visible: false, humansTotal: 321, aiTotal: 0 },
    rounds: [
      {
        roundNumber: 1,
        targetLat: 55,
        targetLng: 37,
        countryNameRu,
        humanWaitMs: 10,
        bots: [],
      },
    ],
  };
}

// Preserve 50 candidate writes and 25 completed rounds per player. Only the
// damage duel counts; the score match stops early despite equal round counts.
function playedFixtures(first: StoredProfile, second: StoredProfile) {
  const matches = Array.from({ length: 48 }, (_, i) =>
    fixture(i % 2 === 0 ? first : second, `exercise-match-${i + 1}`),
  );
  matches.push(
    goalFixture(fixture(first, 'exercise-match-49'), first, second, 'score'),
    goalFixture(fixture(first, 'exercise-match-50'), first, second, 'damage'),
  );
  return matches;
}

function goalFixture(
  base: V2Match,
  first: StoredProfile,
  second: StoredProfile,
  winCondition: 'score' | 'damage',
): V2Match {
  const completed = winCondition === 'damage';
  const playedRounds = completed ? 1 : 21;
  const totalScore = playedRounds * 6200;
  const rounds = Array.from({ length: playedRounds }, (_, i) => ({
    roundNumber: i + 1,
    targetLat: 55,
    targetLng: 37,
    countryNameRu,
    humanWaitMs: 30_000,
    bots: [],
    answers: [
      {
        id: 'a',
        lat: 55,
        lng: 37,
        distanceKm: 0,
        roundScore: 6200,
        countryBonusPoints: 1200,
        correctCountry: true,
      },
      {
        id: 'b',
        lat: null,
        lng: null,
        distanceKm: null,
        roundScore: 0,
        countryBonusPoints: 0,
        correctCountry: false,
      },
    ],
  }));
  return {
    ...base,
    ...goals,
    winCondition,
    completed,
    endedAt: completed ? base.endedAt : '2024-01-01T00:21:00.000Z',
    playedRounds,
    plannedRounds: playedRounds,
    moveEnabled: true,
    cameraModes: ['moving', 'stationary'],
    cameraShuffle: false,
    cameraSchedule: rounds.map((_, i) => (i % 2 === 0 ? 'moving' : 'stationary')),
    participants: [seat(first, 'a', 1, totalScore, playedRounds), seat(second, 'b', 2, 0, 0)],
    humanVsAi: { visible: false, humansTotal: totalScore, aiTotal: 0 },
    rounds,
    ...(completed && {
      roundGrowth: growth,
      damage: [
        { id: 'a', health: 5000, damage: 0, score: totalScore, rank: 1 },
        { id: 'b', health: 0, damage: 5000, score: 0, rank: 2, eliminatedRound: 1 },
      ],
    }),
  };
}

function seat(
  profile: StoredProfile,
  id: string,
  rank: number,
  totalScore: number,
  answeredRounds: number,
) {
  return {
    id,
    profileId: profile.profileId,
    name: profile.nick,
    color: profile.color,
    isAi: false,
    rank,
    totalScore,
    answeredRounds,
    totalDistanceKm: 0,
  };
}

// The v2 statistics calculation used countryNameRu directly. Give the same values
// to the renamed accessor without translating them or running a match migration.
function v2Statistics(matches: V2Match[], profiles: StoredProfile[]) {
  const records: MatchRecord[] = matches.map((record) => ({
    ...record,
    version: 3,
    rounds: record.rounds.map(({ countryNameRu, ...round }) => ({
      ...round,
      countryName: countryNameRu,
    })),
  }));
  const statistics = profiles.map((profile) => getStatisticsOverview(records, profile, 'self', 0));
  return JSON.parse(JSON.stringify(statistics)) as unknown;
}

async function v2Seed(paths: AppPaths) {
  const profiles = new ProfileStore(paths.profilesFile);
  const legacy = await profiles.create({ nick: 'Historical host', color: 'p-2', role: 'host' });
  const historical = fixture(legacy, 'exercise-historical');
  writeFileSync(paths.matchesFile, JSON.stringify(historical) + '\n');
  const bootstrap = 'synthetic-exercise-bootstrap';
  const account = await new AccountStore(profiles, bootstrap).enroll({
    diagnosticsAccepted: true,
    login: 'exercise-owner',
    password: 'synthetic-exercise-password',
    code: legacy.profileToken,
    bootstrap,
  });
  const owner = profiles.getById(account.profileId);
  if (!owner) throw new Error('Missing owner');
  return {
    stage: 'seed',
    ownerId: owner.profileId,
    retiredCode: legacy.profileToken,
    playerIds: [],
    profiles: read(paths.profilesFile),
    matches: [historical],
    statistics: v2Statistics([historical], [owner]),
  };
}

function v2Verify(paths: AppPaths, seed: Awaited<ReturnType<typeof v2Seed>>, played: unknown) {
  const { playerIds } = z.object({ playerIds: z.tuple([z.string(), z.string()]) }).parse(played);
  const profiles = new ProfileStore(paths.profilesFile);
  const owner = profiles.getById(seed.ownerId);
  const first = profiles.getById(playerIds[0]);
  const second = profiles.getById(playerIds[1]);
  if (!owner || !first || !second) throw new Error('Missing exercise profiles');
  const matches = [...seed.matches, ...playedFixtures(first, second)];
  const raw = readFileSync(paths.matchesFile, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as unknown);
  expect(raw).toEqual(matches);
  // Pin every 650a9fbf exercise setting plus the candidate's new default. An older
  // reader dropping replyLanguage must still fail the separate lossless preflight.
  expect(read(paths.settingsFile)).toEqual({
    version: 2,
    rounds: 5,
    roundDurationSec: 120,
    moveEnabled: true,
    map: 'standard',
    region: 'world',
    aiWaitWindowSec: 20,
    showMatchStandings: true,
    pauseEveryRounds: 1,
    pushEnabled: false,
    pushSeconds: 15,
    allowBotPush: true,
    bots: [],
    ...goals,
    ...growth,
    winCondition: 'damage',
    countryBonusEnabled: true,
    countryMultiplier: 1.4,
    countryScoreCap: 6200,
    otherGoalGrowth: { roundGrowthEnabled: false, roundGrowthPercent: 7, roundGrowthStartRound: 4 },
    replyLanguage: 'en',
  });
  expect(played).toEqual({
    ...seed,
    stage: 'play',
    playerIds,
    profiles: read(paths.profilesFile),
    matches,
    statistics: v2Statistics(matches, [owner, first, second]),
  });
}

// Value: protects=the 650a9fbf exercise interchange; fails_when=either leg leaks the v3 model or English labels; no_claim=admission by a reader that drops new settings.
test('v2 seed -> candidate play -> v2 matches and statistics', async () => {
  await disposable(async (root) => {
    const paths = pathsAt(root);
    const seed = await v2Seed(paths);
    const badSeed = structuredClone(seed);
    const round = badSeed.matches[0]?.rounds[0];
    if (!round) throw new Error('Missing historical round');
    round.countryNameRu = 'Russia';
    expect(await exercise(paths, 'play', badSeed).catch((e: unknown) => e)).toMatchObject({
      blocker: 'exercise_mismatch',
    });
    const played = await exercise(paths, 'play', seed);
    v2Verify(paths, seed, played);
    expect(await exercise(paths, 'verify', played)).toEqual(played);
    const incorrect = z
      .object({
        statistics: z.array(
          z
            .object({ countries: z.array(z.object({ country: z.string() }).passthrough()) })
            .passthrough(),
        ),
      })
      .passthrough()
      .parse(played);
    const row = incorrect.statistics[1]?.countries[0];
    if (!row) throw new Error('Missing damage duel statistics');
    expect(row.country).toBe(countryNameRu);
    row.country = 'Russia';
    expect(await exercise(paths, 'verify', incorrect).catch((e: unknown) => e)).toMatchObject({
      blocker: 'exercise_mismatch',
    });
  });
});
