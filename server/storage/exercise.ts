import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import {
  MATCH_RECORD_VERSION,
  type BotSlotConfig,
  type MatchRecord,
  type StoredProfile,
} from '../../shared/storage-schemas.ts';
import { AccountStore } from '../accounts/store.ts';
import { privateProfilesSchema } from '../accounts/store-schema.ts';
import { botLibraryFile, type AppPaths } from '../paths.ts';
import { openBotLibrary } from './bot-library.ts';
import { exerciseSettings, goalFixture } from './exercise-goals.ts';
import { canonical, fail } from './identity.ts';
import { appendMatchRecord, readMatchRecords } from './matches.ts';
import { readBotLibrary } from './preflight.ts';
import { ProfileStore } from './profiles.ts';
import { loadSettings, saveSettings } from './settings.ts';
import { getStatisticsOverview } from './statistics.ts';

function serialized(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}
const password = 'synthetic-exercise-password';
const bootstrap = 'synthetic-exercise-bootstrap';
const resultSchema = z
  .object({
    stage: z.enum(['seed', 'play']),
    ownerId: z.string(),
    retiredCode: z.string(),
    playerIds: z.array(z.string()),
    profiles: z.unknown(),
    matches: z.unknown(),
    statistics: z.unknown(),
  })
  .strict();
type Result = z.infer<typeof resultSchema>;

function requireCondition(value: unknown): asserts value {
  if (!value) fail('exercise_mismatch');
}

const opponents: BotSlotConfig[] = [
  {
    id: 'exercise-opponent',
    name: 'Scout',
    color: 'p-1',
    enabled: false,
    harness: 'claude',
    model: 'brain',
    effort: 'medium',
    moveLimit: 2,
    imageSize: 400,
    budgetSec: 120,
    difficultyPreset: 'custom',
    personalityPreset: 'neutral',
    personalityText: '',
    playStyle: 'detective',
    eyes: { harness: 'codex', model: 'eyes' },
    winResetAt: '2024-01-01T00:01:00.000Z',
  },
];

function fixture(profile: StoredProfile, id: string): MatchRecord {
  return {
    version: MATCH_RECORD_VERSION,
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
        countryName: 'Russia',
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

// All exercise rounds use Russia. Pin the exact stable disk representation independently of
// the writer so a changed label, version or discarded field still fails the exercise.
const countryNameRu = new Intl.DisplayNames('ru', { type: 'region' }).of('RU');

function diskFixture(record: MatchRecord) {
  requireCondition(z.literal(MATCH_RECORD_VERSION).safeParse(record.version).success);
  const rounds = record.rounds.map(({ countryName, ...round }) => {
    requireCondition(countryName === 'Russia' && countryNameRu);
    return { ...round, countryNameRu };
  });
  return { ...record, version: 2, rounds };
}

// The previous adapter exchanges v2 records and uses their labels in every statistics
// country field. Translate only these validated fields, never values from the peer.
function interchangeStatistics(statistics: unknown): unknown {
  return JSON.parse(
    JSON.stringify(statistics, (key, value: unknown) => {
      if (key !== 'country') return value;
      requireCondition(value === 'Russia' && countryNameRu);
      return countryNameRu;
    }),
  ) as unknown;
}

function snapshot(
  paths: AppPaths,
  result: Pick<Result, 'stage' | 'ownerId' | 'retiredCode' | 'playerIds'>,
): { domain: Result; interchange: Result } {
  const profiles = new ProfileStore(paths.profilesFile);
  requireCondition(profiles.isAvailable());
  const archive = readMatchRecords(paths.matchesFile);
  requireCondition(!archive.skippedInvalid && !archive.skippedNewer);
  const rawMatches = readFileSync(paths.matchesFile, 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line): unknown => JSON.parse(line) as unknown);
  const matches = archive.records.map(diskFixture);
  requireCondition(canonical(rawMatches) === canonical(matches));
  const statistics = [result.ownerId, ...result.playerIds].map((id) => {
    const profile = profiles.getById(id);
    requireCondition(profile);
    return getStatisticsOverview(archive.records, profile, 'self', 0);
  });
  const domain = {
    ...result,
    profiles: JSON.parse(readFileSync(paths.profilesFile, 'utf8')) as unknown,
    matches: archive.records,
    statistics: serialized(statistics),
  };
  return {
    domain,
    interchange: { ...domain, matches, statistics: interchangeStatistics(statistics) },
  };
}

function validateScenario(paths: AppPaths, result: Result): void {
  const document = privateProfilesSchema.parse(result.profiles);
  const profiles = new ProfileStore(paths.profilesFile);
  const owner = profiles.getById(result.ownerId);
  requireCondition(
    owner && document.profiles.length === 3 && document.registry.accounts.length === 3,
  );
  requireCondition(document.registry.invites.length === 0 && document.registry.resets.length === 0);
  const first = profiles.getById(result.playerIds[0] ?? '');
  const second = profiles.getById(result.playerIds[1] ?? '');
  requireCondition(first && second && first.nick === 'Edited player' && first.color === 'p-3');
  requireCondition(new Set([owner.profileId, first.profileId, second.profileId]).size === 3);
  const expected = [fixture({ ...owner, nick: 'Historical host' }, 'exercise-historical')];
  const library = readBotLibrary(paths, botLibraryFile(paths, owner.profileId));
  requireCondition(library && canonical(library.bots) === canonical(opponents));
  const settings = loadSettings(paths.settingsFile);
  requireCondition(
    settings.status === 'ok' && canonical(settings.value) === canonical(exerciseSettings),
  );
  expected.push(...playedFixtures(first, second));
  requireCondition(canonical(result.matches) === canonical(expected));
  const statistics = [owner, first, second].map((profile) =>
    getStatisticsOverview(expected, profile, 'self', 0),
  );
  requireCondition(canonical(result.statistics) === canonical(serialized(statistics)));
  requireCondition(
    statistics[0]?.metrics.rounds === 1 &&
      statistics[1]?.metrics.rounds === 25 &&
      statistics[2]?.metrics.rounds === 25,
  );
}

async function authenticate(paths: AppPaths, result: Result): Promise<void> {
  const profiles = new ProfileStore(paths.profilesFile);
  const accounts = new AccountStore(profiles, bootstrap);
  requireCondition(!profiles.getByToken(result.retiredCode));
  const ids = [result.ownerId, ...result.playerIds];
  const names = ['exercise-owner', ...result.playerIds.map((_, i) => `exercise-player-${i + 1}`)];
  requireCondition(accounts.list().length === ids.length);
  for (const [i, name] of names.entries()) {
    const account = await accounts.login(name, password);
    requireCondition(account.profileId === ids[i]);
    if (i === 0) requireCondition(account.isOwner && account.canHost);
    if (i === 1 && result.stage === 'play') requireCondition(!account.canHost);
  }
}

async function seed(paths: AppPaths): Promise<Result> {
  requireCondition(!existsSync(paths.profilesFile) && !existsSync(paths.matchesFile));
  const profiles = new ProfileStore(paths.profilesFile);
  const legacy = await profiles.create({ nick: 'Historical host', color: 'p-2', role: 'host' });
  await appendMatchRecord(paths.matchesFile, fixture(legacy, 'exercise-historical'));
  const account = await new AccountStore(profiles, bootstrap).enroll({
    diagnosticsAccepted: true,
    login: 'exercise-owner',
    password,
    code: legacy.profileToken,
    bootstrap,
  });
  requireCondition(account.profileId === legacy.profileId);
  const { domain, interchange } = snapshot(paths, {
    stage: 'seed',
    ownerId: account.profileId,
    retiredCode: legacy.profileToken,
    playerIds: [],
  });
  requireCondition(
    canonical(domain.matches) === canonical([fixture(legacy, 'exercise-historical')]),
  );
  await authenticate(paths, domain);
  return interchange;
}

async function play(paths: AppPaths, previous: Result): Promise<Result> {
  requireCondition(previous.stage === 'seed' && previous.playerIds.length === 0);
  requireCondition(canonical(snapshot(paths, previous).interchange) === canonical(previous));
  await authenticate(paths, previous);
  const profiles = new ProfileStore(paths.profilesFile);
  const accounts = new AccountStore(profiles, bootstrap);
  const players = [];
  for (let i = 1; i <= 2; i++) {
    const invite = await accounts.createInvite(previous.ownerId);
    players.push(
      await accounts.enroll({
        diagnosticsAccepted: true,
        login: `exercise-player-${i}`,
        password,
        invite,
        nick: `Player ${i}`,
      }),
    );
  }
  const first = players[0];
  requireCondition(first);
  await accounts.setHost(previous.ownerId, first.profileId, true);
  await accounts.createInvite(first.profileId);
  await accounts.setHost(previous.ownerId, first.profileId, false);
  await profiles.edit(first.profileId, 'Edited player', 'p-3');
  const second = players[1];
  requireCondition(second);
  const edited = profiles.getById(first.profileId);
  const opponent = profiles.getById(second.profileId);
  requireCondition(edited && opponent);
  saveSettings(paths.settingsFile, exerciseSettings);
  openBotLibrary(paths, previous.ownerId, true, opponents);
  for (const record of playedFixtures(edited, opponent)) {
    await appendMatchRecord(paths.matchesFile, record);
  }
  const { domain, interchange } = snapshot(paths, {
    ...previous,
    stage: 'play',
    playerIds: players.map((p) => p.profileId),
  });
  await authenticate(paths, domain);
  validateScenario(paths, domain);
  return interchange;
}

/** Run only on a disposable synthetic pair; the returned value travels over private stdio. */
export async function exercise(
  paths: AppPaths,
  phase: 'seed' | 'play' | 'verify',
  previous: unknown,
): Promise<unknown> {
  if (phase === 'seed') return seed(paths);
  const parsed = resultSchema.safeParse(previous);
  requireCondition(parsed.success);
  if (phase === 'play') return play(paths, parsed.data);
  requireCondition(parsed.data.stage === 'play' && parsed.data.playerIds.length === 2);
  const { domain, interchange } = snapshot(paths, parsed.data);
  requireCondition(canonical(interchange) === canonical(parsed.data));
  await authenticate(paths, parsed.data);
  validateScenario(paths, domain);
  return parsed.data;
}
