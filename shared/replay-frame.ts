import { z } from 'zod';
import { NMPZ_MAX_HEIGHT, NMPZ_MAX_WIDTH } from './nmpz.ts';

export const replayFrameSchema = z.object({
  panoId: z.string().min(1).max(512),
  heading: z.number().finite(),
  pitch: z.number().finite(),
  fov: z.number().finite(),
  size: z.union([z.literal(256), z.literal(400), z.literal(640)]),
  /** NMPZ: actual request dimensions; return the still without a label or resize. */
  dimensions: z
    .object({
      width: z.number().int().min(1).max(NMPZ_MAX_WIDTH),
      height: z.number().int().min(1).max(NMPZ_MAX_HEIGHT),
    })
    .optional(),
  action: z.enum(['observe', 'look', 'move']),
  step: z.number().finite().optional(),
  fakeSceneIndex: z.number().int().optional(),
});

export type ReplayFrame = z.infer<typeof replayFrameSchema>;
