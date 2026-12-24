import { z } from 'zod';
import type { AvatarAppearance } from './avatar.ts';
import type { ParticipantColorId } from './colors.ts';
import { previousSchema } from './dejavu.ts';

export interface GhostSeat {
  id: string;
  name: string;
  color: ParticipantColorId;
  avatar?: AvatarAppearance;
  isGhost: true;
}

export interface GhostChoice {
  token: string;
  name: string;
  self: boolean;
  count: number;
}

export interface GhostView {
  ghostMode?: true;
  ghosts?: GhostSeat[];
  ghostChoices?: GhostChoice[];
  removableGhostIds?: string[];
}

/** The only archived answer context a revealed ghost may carry. */
export const ghostAnswerSchema = z.object({
  status: z.enum(['hit', 'miss']),
  camera: previousSchema.shape.camera,
  outcome: z.enum(['confirmed', 'automatic']).optional(),
  elapsedMs: previousSchema.shape.elapsedMs,
});
export type GhostAnswer = z.infer<typeof ghostAnswerSchema>;
