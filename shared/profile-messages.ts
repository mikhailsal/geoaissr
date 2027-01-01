import { vision } from './i18n/vision.ts';
import { z } from 'zod';
import { AVATAR_GESTURES, avatarAppearanceSchema } from './avatar.ts';
import { PARTICIPANT_COLOR_IDS } from './colors.ts';
import { hasTerminalControlCharacters } from './display-name.ts';

export const MAX_NICK_LEN = 20;

export const participantNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(MAX_NICK_LEN)
  .refine((value) => !hasTerminalControlCharacters(value), vision.en.nameControls);

// Parse old clients too so they receive an explicit upgrade error.
const entryClient = {
  diagnosticsVersion: z.number().int().optional(),
  browserId: z.string().uuid().optional(),
};

export const acceptDiagnosticsMessageSchema = z
  .object({
    type: z.literal('accept_diagnostics'),
    challenge: z.string().uuid(),
    diagnosticsAccepted: z.literal(true),
  })
  .strict();

export const helloMessageSchema = z.object({
  ...entryClient,
  type: z.literal('hello'),
  expectedRole: z.literal('host').optional(),
  token: z.string().min(1).max(128),
  playerId: z.string().min(1).max(64).optional(),
  playerSecret: z.string().min(1).max(128).optional(),
  profileId: z.string().min(1).max(64).optional(),
});

export const profileLoginMessageSchema = z
  .object({
    ...entryClient,
    type: z.literal('profile_login'),
    profileToken: z.string().max(64),
    expectedRole: z.literal('host').optional(),
  })
  .strict();

export interface ProfileLoginError {
  type: 'profile_login_error';
  serverNow: number;
  code: 'invalid_profile_token' | 'room_full' | 'profile_store_unavailable' | 'host_required';
  message: string;
}

export type DiagnosticsResponse =
  | { type: 'diagnostics_required'; serverNow: number; challenge: string; nick: string }
  | { type: 'diagnostics_error'; serverNow: number; message: string };

export const joinMessageSchema = z.object({
  type: z.literal('join'),
  diagnosticsAccepted: z.boolean().optional(),
  seq: z.number().int().nonnegative(),
  nick: participantNameSchema,
  avatar: avatarAppearanceSchema.optional(),
  color: z.enum(PARTICIPANT_COLOR_IDS),
  profileId: z.string().min(1).max(64).optional(),
});

export const updateProfileMessageSchema = joinMessageSchema
  .omit({ profileId: true, diagnosticsAccepted: true })
  .extend({ type: z.literal('update_profile') });

/** A lobby-only host action to release a disconnected guest's room seat. */
export const releaseGuestSeatMessageSchema = z
  .object({
    type: z.literal('release_guest_seat'),
    seq: z.number().int().nonnegative(),
    playerId: z.string().min(1).max(64),
  })
  .strict();

export const avatarGestureMessageSchema = z
  .object({
    type: z.literal('avatar_gesture'),
    seq: z.number().int().nonnegative(),
    gesture: z.enum(AVATAR_GESTURES),
    botId: z.string().min(1).max(64).optional(),
  })
  .strict();

export const avatarSpinMessageSchema = z
  .object({
    type: z.literal('avatar_spin'),
    seq: z.number().int().nonnegative(),
    participantId: z.string().min(1).max(64),
  })
  .strict();

export const avatarTurnMessageSchema = avatarSpinMessageSchema.extend({
  type: z.literal('avatar_turn'),
  yaw: z.number().finite().min(-Math.PI).max(Math.PI),
});
