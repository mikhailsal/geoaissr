import { z } from 'zod';

export const nextRoundMessageSchema = z.object({
  type: z.enum(['next_round', 'ready_next']),
  seq: z.number().int().nonnegative(),
  roundNumber: z.number().int().positive(),
  /** next_round: the host has been asked and starts without those who are not ready. */
  force: z.boolean().optional(),
  /** ready_next: the match of the click; a click that arrives in a later match is dropped. */
  matchId: z.string().max(64).optional(),
});

export const leaveFinalMessageSchema = z.object({
  type: z.literal('play_again'),
  seq: z.number().int().nonnegative(),
  /** Older hosts did not send a generation. */
  gen: z.number().int().nonnegative().optional(),
});

/** Older guests used this button instead of “Back to lobby”. */
export const legacyReadyLobbyMessageSchema = z.object({
  type: z.literal('ready_lobby'),
  seq: z.number().int().nonnegative(),
  gen: z.number().int().nonnegative(),
});

export const lobbyReadyMessageSchema = z.object({
  type: z.enum(['lobby_ready', 'lobby_unready']),
  seq: z.number().int().nonnegative(),
  gen: z.number().int().nonnegative(),
});

const confirmedReadersSchema = z.object({
  /** Every voluntary cancellation invalidates earlier host confirmations, even for the same IDs. */
  cancellation: z.number().int().nonnegative().optional(),
  gen: z.number().int().nonnegative(),
  playerIds: z.array(z.string().min(1).max(64)).max(8),
});

export type ConfirmedReaders = z.infer<typeof confirmedReadersSchema>;

export const startMatchMessageSchema = z.object({
  type: z.literal('start_match'),
  seq: z.number().int().nonnegative(),
  confirmedReaders: confirmedReadersSchema.optional(),
  /** Older host tabs only know how to confirm players reading final results. */
  lobbyReady: z.literal(true).optional(),
});

export const getFinalBotCardMessageSchema = z.object({
  type: z.literal('get_final_bot_card'),
  seq: z.number().int().nonnegative(),
  gen: z.number().int().nonnegative(),
  roundNumber: z.number().int().positive(),
  botId: z.string().min(1).max(64),
});
