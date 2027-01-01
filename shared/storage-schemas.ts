import { validGhostRecord, matchParticipantSummarySchema } from './ghost-record.ts';
import { ghostAnswerSchema } from './ghost.ts';
import { previousSchema } from './dejavu.ts';
import { MAX_SAVED_BOTS } from './participant-limits.ts';
import { privateOpeningSchema, privateUnexposedSchema } from './opening-view.ts';
import { CAMERA_MODES } from './camera.ts';
import { avatarAppearanceSchema } from './avatar.ts';
import { z } from 'zod';
import { audioPreferencesSchema } from './audio-preferences.ts';
import { botJournalSchema } from './bot-journal.ts';
import {
  BOT_NAME_MAX_LEN,
  DIFFICULTY_PRESETS,
  EFFORT_LEVELS,
  PERSONALITY_PRESETS,
  personalityTextSchema,
} from './bot-tools.ts';
import { PARTICIPANT_COLOR_IDS } from './colors.ts';
import { pinPointFeedbackSchema, privateGuessTrailSchema } from './guess-trail.ts';
import type { DamageStanding } from './match-goals.ts';
import { MAP_IDS } from './maps.ts';
import { PLAY_STYLES } from './play-style.ts';
import { regionIdSchema } from './region-ids.ts';
import { replyLanguageSchema } from './reply-languages.ts';

export { AREA_REGION_IDS, type AreaRegionId, type RegionId } from './region-ids.ts';

const cameraModeSchema = z.enum(CAMERA_MODES);
export const cameraSelectionFields = {
  cameraModes: z
    .array(cameraModeSchema)
    .min(1)
    .max(CAMERA_MODES.length)
    .refine((modes) => new Set(modes).size === modes.length)
    .transform((modes) => CAMERA_MODES.filter((mode) => modes.includes(mode)))
    .optional(),
  cameraShuffle: z.boolean().optional(),
  blinkMoveEnabled: z.boolean().optional(),
  blinkNmpz: z.boolean().optional(),
};

export const DEFAULT_BLINK_SECONDS = 10;
export const blinkSecondsSchema = z.number().int().min(1).max(599);

export const PUSH_SECONDS_MIN = 1;
export const PUSH_SECONDS_MAX = 60;
const DEFAULT_PUSH_SECONDS = 15;
export const pushSecondsSchema = z.number().int().min(PUSH_SECONDS_MIN).max(PUSH_SECONDS_MAX);

export const DEFAULT_SCORE_TARGET = 25_000;
export const DEFAULT_STARTING_HEALTH = 10_000;
export const MAX_GOAL_VALUE = 1_000_000;
const goalValue = z.number().int().min(1).max(MAX_GOAL_VALUE);
/** An omitted condition means fixed rounds. Keep dormant values when switching goals. */
export const matchGoalSettingsSchema = z.object({
  winCondition: z.enum(['rounds', 'score', 'damage']).optional(),
  scoreTarget: goalValue.optional(),
  startingHealth: goalValue.optional(),
});
export type MatchGoalSettings = z.infer<typeof matchGoalSettingsSchema>;
export type WinCondition = NonNullable<MatchGoalSettings['winCondition']>;

export interface MatchGoalResult extends MatchGoalSettings {
  stopReason?: string;
  completed?: boolean;
  damage?: DamageStanding[];
}

export const MAX_MATCH_ROUNDS = 20;
/** 0 advances automatically, 1 pauses every round, and 2+ pauses at block boundaries. */
export const pauseEveryRoundsSchema = z.number().int().min(0).max(MAX_MATCH_ROUNDS);
export const COUNTRY_MULTIPLIER_MIN = 1;
export const COUNTRY_SCORE_CAP_MAX = Math.floor(Number.MAX_SAFE_INTEGER / MAX_MATCH_ROUNDS);
// A recorded rule must be complete. Only lobby settings can inherit defaults.
const archivedCountryBonusSchema = z.object({
  countryBonusEnabled: z.boolean(),
  countryMultiplier: z.number().finite().min(COUNTRY_MULTIPLIER_MIN),
  countryScoreCap: z.number().int().min(0).max(COUNTRY_SCORE_CAP_MAX),
});
export const countryBonusSettingsSchema = z.object({
  countryBonusEnabled: archivedCountryBonusSchema.shape.countryBonusEnabled.default(false),
  countryMultiplier: archivedCountryBonusSchema.shape.countryMultiplier.default(1.3),
  countryScoreCap: archivedCountryBonusSchema.shape.countryScoreCap.default(4000),
});
export type CountryBonusSettings = z.infer<typeof countryBonusSettingsSchema>;

export const ROUND_GROWTH_PERCENT_MIN = 1;
export const ROUND_GROWTH_PERCENT_MAX = 100;
/** Round 1 is the base every later round grows from, so growth starts at round 2 at the earliest. */
export const ROUND_GROWTH_START_MIN = 2;
/** Later rounds are worth more, so a player who lost early points can catch up at the end. */
export const roundGrowthSettingsSchema = z.object({
  roundGrowthEnabled: z.boolean().default(false),
  /** Each growing round is worth this many percent more than the round before it. */
  roundGrowthPercent: z
    .number()
    .int()
    .min(ROUND_GROWTH_PERCENT_MIN)
    .max(ROUND_GROWTH_PERCENT_MAX)
    .default(5),
  /** The first round worth more than round 1. */
  roundGrowthStartRound: z
    .number()
    .int()
    .min(ROUND_GROWTH_START_MIN)
    .max(MAX_MATCH_ROUNDS)
    .default(2),
});
export type RoundGrowthSettings = z.infer<typeof roundGrowthSettingsSchema>;

/** Growth can start at the last round of the match at the latest (and never before round 2). */
export function lastRoundGrowthStart(rounds: number): number {
  return Math.max(ROUND_GROWTH_START_MIN, rounds);
}

export const HARNESS_IDS = ['codex', 'claude', 'agy', 'api'] as const;
export type HarnessId = (typeof HARNESS_IDS)[number];

export const visionCheckRecordSchema = z.object({
  passed: z.boolean(),
  elapsedMs: z.number().int().nonnegative(),
  model: z.string(),
  effort: z.enum(EFFORT_LEVELS),
  imageSize: z.union([z.literal(256), z.literal(400), z.literal(640)]),
  error: z.string().optional(),
  checkedAt: z.string(),
  /** Opaque route identity, absent on CLI and legacy checks. */
  apiCheckId: z.string().min(1).max(256).optional(),
});

export const botModelSchema = z.string().trim().min(1).max(120);

/** The CLI and the model of one process, for the eyes of a Detective that differ from the brain. */
export const roleModelSchema = z.object({
  harness: z.enum(HARNESS_IDS),
  model: botModelSchema,
});

/** Bot ids become directory names under the run dir, so only path-safe characters are allowed. */
export const botSlotIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

export const botSlotConfigSchema = z.object({
  avatar: avatarAppearanceSchema.optional(),
  id: botSlotIdSchema,
  name: z.string().trim().min(1).max(BOT_NAME_MAX_LEN),
  color: z.enum(PARTICIPANT_COLOR_IDS),
  enabled: z.boolean(),
  harness: z.enum(HARNESS_IDS),
  model: botModelSchema,
  effort: z.enum(EFFORT_LEVELS),
  moveLimit: z.number().int().min(0).max(20),
  imageSize: z.union([z.literal(256), z.literal(400), z.literal(640)]),
  budgetSec: z.number().int().min(60).max(600),
  /** Absent in settings saved before the Detective style existed: those bots play Intuit. */
  playStyle: z.enum(PLAY_STYLES).optional(),
  /** Detective only: where the eyes run. Absent means on the brain's harness and model. */
  eyes: roleModelSchema.optional(),
  /** Detective only: the effort the eyes look at. Absent means low (`EYES_EFFORT`). */
  eyesEffort: z.enum(EFFORT_LEVELS).optional(),
  difficultyPreset: z.enum(DIFFICULTY_PRESETS),
  personalityPreset: z.enum(PERSONALITY_PRESETS),
  personalityText: personalityTextSchema,
  disabledReason: z.string().optional(),
  lastVisionCheck: visionCheckRecordSchema.optional(),
  winResetAt: z.string().optional(),
});

export type BotSlotConfig = z.infer<typeof botSlotConfigSchema>;

/** Version of `settings.json`. Version 2 split the map from the region. */
export const SETTINGS_FILE_VERSION = 2;

export const settingsFileSchema = z.object({
  version: z.literal(SETTINGS_FILE_VERSION),
  ...matchGoalSettingsSchema.shape,
  rounds: z.number().int().min(1).max(MAX_MATCH_ROUNDS),
  roundDurationSec: z.number().int().min(30).max(600),
  ...cameraSelectionFields,
  moveEnabled: z.boolean(),
  nmpz: z.boolean().optional(),
  blink: z.boolean().optional(),
  blinkSeconds: blinkSecondsSchema.optional(),
  /** The pool of places a round can start in. */
  map: z.enum(MAP_IDS),
  /** Narrows the map to the world, a continent or one country. */
  region: regionIdSchema,
  replyLanguage: replyLanguageSchema.default('en'),
  aiWaitWindowSec: z.number().int().min(0).max(120),
  /** Absent in older settings files: show standings after each completed round. */
  showMatchStandings: z.boolean().default(true),
  pauseEveryRounds: pauseEveryRoundsSchema.default(1),
  /** Absent in older settings files: round pushes are disabled. */
  pushEnabled: z.boolean().default(false),
  /** Absent in older settings files: a push keeps the historical 15-second window. */
  pushSeconds: pushSecondsSchema.default(DEFAULT_PUSH_SECONDS),
  /** Absent in older settings files: bots may use pushes when the host enables them. */
  allowBotPush: z.boolean().default(true),
  ...countryBonusSettingsSchema.shape,
  ...roundGrowthSettingsSchema.shape,
  /** Private preference for the inactive rules: damage or rounds/score. */
  otherGoalGrowth: roundGrowthSettingsSchema.optional(),
  bots: z.array(botSlotConfigSchema).max(MAX_SAVED_BOTS),
  quotaCeilings: z
    .object({
      staticRequests: z.number().int().positive().optional(),
      panoLoads: z.number().int().positive().optional(),
      mapLoads: z.number().int().positive().optional(),
      streetViewTiles: z.number().int().nonnegative().optional(),
    })
    .optional(),
});

export type SettingsFile = z.infer<typeof settingsFileSchema>;

export function createDefaultSettings(): SettingsFile {
  return {
    version: SETTINGS_FILE_VERSION,
    rounds: 5,
    roundDurationSec: 120,
    moveEnabled: true,
    map: 'standard',
    region: 'world',
    replyLanguage: 'en',
    aiWaitWindowSec: 20,
    showMatchStandings: true,
    pauseEveryRounds: 1,
    pushEnabled: false,
    pushSeconds: DEFAULT_PUSH_SECONDS,
    allowBotPush: true,
    ...countryBonusSettingsSchema.parse({}),
    ...roundGrowthSettingsSchema.parse({}),
    bots: [],
  };
}

/**
 * Version 1 kept the airports map among the regions. Used for the settings file and for match
 * records: both stored `region` the same way.
 */
export function splitLegacyRegion(region: unknown): { map: string; region: unknown } {
  return region === 'airports' ? { map: 'airports', region: 'world' } : { map: 'standard', region };
}

export const quotaFileSchema = z.object({
  version: z.literal(1),
  month: z.string().regex(/^\d{4}-\d{2}$/),
  staticRequests: z.number().int().nonnegative(),
  replayStaticRequests: z.number().int().nonnegative().optional(),
  panoLoads: z.number().int().nonnegative(),
  mapLoads: z.number().int().nonnegative(),
  streetViewTiles: z.number().int().nonnegative().optional(),
  daily: z
    .record(
      z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      z.object({
        staticRequests: z.number().int().nonnegative(),
        panoLoads: z.number().int().nonnegative(),
        mapLoads: z.number().int().nonnegative(),
        streetViewTiles: z.number().int().nonnegative().optional(),
      }),
    )
    .optional(),
});

export type QuotaFile = z.infer<typeof quotaFileSchema>;

export const botRoundTelemetrySchema = z.object({
  botId: z.string(),
  name: z.string(),
  harness: z.enum(HARNESS_IDS),
  model: z.string(),
  hadGuessBeforeStop: z.boolean(),
  timeToFirstGuessMs: z.number().int().nonnegative().nullable(),
  timeToLastGuessMs: z.number().int().nonnegative().nullable(),
  turnsUsed: z.number().int().nonnegative(),
  score: z.number().int().nonnegative(),
  distanceKm: z.number().nonnegative().nullable(),
  terminationReason: z.string(),
});

export type BotRoundTelemetry = z.infer<typeof botRoundTelemetrySchema>;

const archivedTokenUsageSchema = z.object({
  inputTokens: z.number().nonnegative(),
  outputTokens: z.number().nonnegative(),
  cachedInputTokens: z.number().nonnegative(),
  totalTokens: z.number().nonnegative(),
});

const archivedBotDetailsSchema = z.object({
  journal: botJournalSchema.optional(),
  recovered: z.literal(true).optional(),
  quip: z.string().optional(),
  turnsUsed: z.number().int().nonnegative().optional(),
  elapsedMs: z.number().nonnegative().optional(),
  tokenUsage: archivedTokenUsageSchema.optional(),
  roleUsage: z
    .object({
      brain: archivedTokenUsageSchema.optional(),
      eyes: archivedTokenUsageSchema.optional(),
    })
    .optional(),
  roleModels: z.object({ brain: z.string(), eyes: z.string() }).optional(),
  costUsd: z.number().nonnegative().nullable().optional(),
  matchedModelId: z.string().optional(),
  isApproximateMatch: z.boolean().optional(),
});

const archivedAnswerSchema = z.object({
  id: z.string(),
  lat: z.number().finite().nullable(),
  lng: z.number().finite().nullable(),
  distanceKm: z.number().nonnegative().nullable(),
  roundScore: z.number().int().nonnegative(),
  countryBonusPoints: z.number().int().nonnegative().optional(),
  /** Points the round's growth added; statistics leave them out. Absent means none. */
  growthPoints: z.number().int().nonnegative().optional(),
  correctCountry: z.boolean().optional(),
  explanation: z.string().optional(),
  usedDraft: z.boolean().optional(),
  bot: archivedBotDetailsSchema.optional(),
  previous: previousSchema.optional(),
  ghost: ghostAnswerSchema.optional(),
  /** A human draft history; only this answer’s profile can read it through statistics. */
  privateGuessTrail: privateGuessTrailSchema.optional(),
  privatePinFeedback: pinPointFeedbackSchema.optional(),
});

export type ArchivedAnswer = z.infer<typeof archivedAnswerSchema>;

export const matchRoundRecordSchema = z.object({
  privateOpening: privateOpeningSchema.optional(),
  privateUnexposed: privateUnexposedSchema.optional(),
  countryId: z.string().optional(),
  fakeSceneIndex: z.number().int().nonnegative().optional(),
  roundNumber: z.number().int().positive(),
  targetLat: z.number(),
  targetLng: z.number(),
  countryNameRu: z.string(),
  humanWaitMs: z.number().int().nonnegative().nullable(),
  bots: z.array(botRoundTelemetrySchema),
  answers: z.array(archivedAnswerSchema).optional(),
});

export { matchParticipantSummarySchema };

/** Version of a line in `matches.jsonl`. Version 2 added the map. */
export const MATCH_RECORD_VERSION = 2;

/** A version 1 line had no map: the airports map was stored as its region. */
function upgradeLegacyMatchRecord(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || !('version' in raw) || raw.version !== 1) {
    return raw;
  }
  const legacy = raw as Record<string, unknown>;
  return { ...legacy, ...splitLegacyRegion(legacy.region), version: MATCH_RECORD_VERSION };
}

const positiveRound = z.number().int().positive();
const damageStandingSchema: z.ZodType<DamageStanding> = z
  .object({
    id: z.string().min(1),
    health: z.number().int().min(0).max(MAX_GOAL_VALUE),
    damage: z.number().int().min(0).max(MAX_GOAL_VALUE),
    score: z.number().int().nonnegative(),
    rank: z.number().int().positive(),
    eliminatedRound: positiveRound.optional(),
    forfeitedRound: positiveRound.optional(),
    forfeitedAfter: z.boolean().optional(),
  })
  .refine(
    (row) =>
      (row.health === 0) === (row.eliminatedRound !== undefined) &&
      (row.forfeitedRound === undefined
        ? row.forfeitedAfter === undefined
        : row.forfeitedRound === row.eliminatedRound),
  );

function validGoalResult(record: MatchRecord): boolean {
  const { winCondition, damage, completed, playedRounds, participants } = record;
  if (winCondition !== 'damage' && winCondition !== 'score') {
    return !damage && (record.cameraSchedule?.length ?? 0) <= MAX_MATCH_ROUNDS;
  }
  if (completed === undefined || (completed && playedRounds === 0)) return false;
  if (winCondition === 'score') return !damage;
  if (!damage || damage.length < 2) return false;

  // Late arrivals may have scores without being part of the starting HP roster.
  const ids = new Set(participants.map((player) => player.id));
  if (ids.size !== participants.length) return false;
  const hp = record.startingHealth ?? DEFAULT_STARTING_HEALTH;
  for (const row of damage) {
    if (!ids.delete(row.id) || row.health + row.damage > hp) return false;
  }
  return !completed || damage.filter((row) => row.health > 0).length === 1;
}

const currentMatchRecordSchema = z.object({
  ghostMode: z.literal(true).optional(),
  ...matchGoalSettingsSchema.shape,
  stopReason: z.string().min(1).optional(),
  completed: z.boolean().optional(),
  damage: z.array(damageStandingSchema).optional(),
  version: z.literal(MATCH_RECORD_VERSION),
  matchId: z.string(),
  startedAt: z.string(),
  endedAt: z.string(),
  map: z.enum(MAP_IDS),
  region: regionIdSchema,
  plannedRounds: z.number().int().positive(),
  playedRounds: z.number().int().nonnegative(),
  ...cameraSelectionFields,
  moveEnabled: z.boolean(),
  cameraSchedule: z.array(cameraModeSchema).optional(),
  nmpz: z.literal(true).optional(),
  blinkSeconds: blinkSecondsSchema.optional(),
  /** Present only when later rounds grew; absent in matches without growth and older ones. */
  roundGrowth: roundGrowthSettingsSchema.optional(),
  /** Absent in older matches. A disabled bonus is an explicit rule in new matches. */
  countryBonus: archivedCountryBonusSchema.optional(),
  participants: z.array(matchParticipantSummarySchema),
  humanVsAi: z.object({
    visible: z.boolean(),
    humansTotal: z.number().int().nonnegative(),
    aiTotal: z.number().int().nonnegative(),
  }),
  rounds: z.array(matchRoundRecordSchema),
});

/** Reads a line of any supported version and gives it back in the current one. */
export const matchRecordSchema = z.preprocess(
  upgradeLegacyMatchRecord,
  currentMatchRecordSchema.refine(validGoalResult).refine(validGhostRecord),
);

export type MatchRecord = z.infer<typeof currentMatchRecordSchema>;

export const harnessVerifiedEntrySchema = z.object({
  cliVersion: z.string(),
  verifiedAt: z.string(),
  deliveryMode: z.enum(['mcp', 'file']),
});

export const harnessVerifiedFileSchema = z.object({
  version: z.literal(1),
  harnesses: z
    .object({
      codex: harnessVerifiedEntrySchema,
      claude: harnessVerifiedEntrySchema,
      agy: harnessVerifiedEntrySchema,
      api: harnessVerifiedEntrySchema,
    })
    .partial(),
});

export type HarnessVerifiedFile = z.infer<typeof harnessVerifiedFileSchema>;

export const statisticsFilterSchema = z.enum(['all', 'completed', 'unfinished']);
export const statisticsMatchIdSchema = z.string().regex(/^[A-Za-z0-9_-]{24}$/);

export const storedProfileSchema = z.object({
  diagnosticsAccepted: z.literal(true).optional(),
  avatar: avatarAppearanceSchema.optional(),
  profileId: z.string().min(1).max(64),
  profileToken: z.string().regex(/^[0-9a-f]{32}$/),
  nick: z.string().trim().min(1).max(20),
  color: z.enum(PARTICIPANT_COLOR_IDS),
  role: z.enum(['host', 'guest']),
  audioPreferences: audioPreferencesSchema.optional(),
  statisticsFilter: statisticsFilterSchema.optional(),
  excludedMatchIds: z
    .array(statisticsMatchIdSchema)
    .refine((ids) => new Set(ids).size === ids.length)
    .optional(),
});
export type StoredProfile = z.infer<typeof storedProfileSchema>;
export const profilesFileSchema = z
  .object({
    version: z.literal(1),
    profiles: z.array(storedProfileSchema),
  })
  .superRefine((file, ctx) => {
    for (const field of ['profileId', 'profileToken'] as const) {
      if (new Set(file.profiles.map((p) => p[field])).size !== file.profiles.length) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Duplicate profile identity' });
      }
    }
  });
