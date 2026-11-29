import { z } from 'zod';

export const replayFrameSchema = z.object({
  panoId: z.string().min(1).max(512),
  heading: z.number().finite(),
  pitch: z.number().finite(),
  fov: z.number().finite(),
  size: z.union([z.literal(256), z.literal(400), z.literal(640)]),
  action: z.enum(['observe', 'look', 'move']),
  step: z.number().finite().optional(),
  fakeSceneIndex: z.number().int().optional(),
});

export type ReplayFrame = z.infer<typeof replayFrameSchema>;
