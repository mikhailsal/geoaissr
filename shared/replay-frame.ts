import { z } from 'zod';
import { nmpzViewportSchema } from './nmpz.ts';

export const replayFrameSchema = z.object({
  panoId: z.string().min(1).max(512),
  heading: z.number().finite(),
  pitch: z.number().finite(),
  fov: z.number().finite(),
  size: z.union([z.literal(256), z.literal(400), z.literal(640)]),
  /** NMPZ: actual request dimensions; return the still without a label or resize. */
  dimensions: nmpzViewportSchema.optional(),
  action: z.enum(['observe', 'look', 'move']),
  step: z.number().finite().optional(),
  fakeSceneIndex: z.number().int().optional(),
});

export type ReplayFrame = z.infer<typeof replayFrameSchema>;
