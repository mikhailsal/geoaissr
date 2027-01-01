import { z } from 'zod';
import { dejavuFiltersSchema } from './dejavu.ts';
import { MAP_IDS } from './maps.ts';
import { regionIdSchema } from './region-ids.ts';
import { replyLanguageSchema } from './reply-languages.ts';
import {
  MAX_MATCH_ROUNDS,
  blinkSecondsSchema,
  cameraSelectionFields,
  countryBonusSettingsSchema,
  matchGoalSettingsSchema,
  pauseEveryRoundsSchema,
  pushSecondsSchema,
  roundGrowthSettingsSchema,
} from './storage-schemas.ts';

/** The lobby settings the host may change; each field is checked as the settings file checks it. */
export const lobbySettingsPatchSchema = z.object({
  ...matchGoalSettingsSchema.shape,
  rounds: z.number().int().min(1).max(MAX_MATCH_ROUNDS).optional(),
  roundDurationSec: z.number().int().min(30).max(600).optional(),
  ...cameraSelectionFields,
  moveEnabled: z.boolean().optional(),
  nmpz: z.boolean().optional(),
  blink: z.boolean().optional(),
  blinkSeconds: blinkSecondsSchema.optional(),
  dejavuFilters: dejavuFiltersSchema.optional(),
  ghostMode: z.boolean().optional(),
  map: z.enum(MAP_IDS).optional(),
  region: regionIdSchema.optional(),
  replyLanguage: replyLanguageSchema.optional(),
  aiWaitWindowSec: z.number().int().min(0).max(120).optional(),
  showMatchStandings: z.boolean().optional(),
  pauseEveryRounds: pauseEveryRoundsSchema.optional(),
  pushEnabled: z.boolean().optional(),
  pushSeconds: pushSecondsSchema.optional(),
  allowBotPush: z.boolean().optional(),
  ...countryBonusSettingsSchema.partial().shape,
  ...roundGrowthSettingsSchema.partial().shape,
});

export type LobbySettingsPatch = z.infer<typeof lobbySettingsPatchSchema>;

export const updateLobbyMessageSchema = z.object({
  type: z.literal('update_lobby'),
  seq: z.number().int().nonnegative(),
  patch: lobbySettingsPatchSchema,
});

export const addGhostMessageSchema = z.object({
  type: z.literal('add_ghost'),
  seq: z.number().int().nonnegative(),
  token: z.string().min(1).max(100),
});
export const removeGhostMessageSchema = z.object({
  type: z.literal('remove_ghost'),
  seq: z.number().int().nonnegative(),
  ghostId: z.string().min(1).max(100),
});
