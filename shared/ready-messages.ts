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
  /** A click on an earlier final screen is dropped. */
  gen: z.number().int().nonnegative(),
});

export const startMatchMessageSchema = z.object({
  type: z.literal('start_match'),
  seq: z.number().int().nonnegative(),
  force: z.boolean().optional(),
});

export const getFinalBotCardMessageSchema = z.object({
  type: z.literal('get_final_bot_card'),
  seq: z.number().int().nonnegative(),
  gen: z.number().int().nonnegative(),
  roundNumber: z.number().int().positive(),
  botId: z.string().min(1).max(64),
});
