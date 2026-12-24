import { z } from 'zod';

export const panoLoadedMessageSchema = z.object({
  type: z.literal('pano_loaded'),
  seq: z.number().int().nonnegative(),
  roundNumber: z.number().int().positive(),
  countedLoad: z.boolean(),
});

const geometry = {
  heading: z.number().min(0).lt(360),
  pitch: z.number().min(-90).max(90),
  horizontalFov: z.number().positive().max(180),
};

/** A live, uncovered render, distinct from a billable panorama load during preparation. */
export const viewRenderedMessageSchema = z.object({
  type: z.literal('view_rendered'),
  seq: z.number().int().nonnegative(),
  matchId: z.string().min(1).max(64),
  gen: z.number().int().nonnegative(),
  roundNumber: z.number().int().positive(),
  ...geometry,
});
export type ViewRendered = Omit<z.infer<typeof viewRenderedMessageSchema>, 'seq'>;

const movement = z.enum(['moving', 'stationary', 'nmpz']);
const camera = z.union([
  z.object({ mode: movement }),
  z.object({ mode: z.literal('blink'), movement, seconds: z.number().int().positive() }),
]);
const participant = {
  id: z.string().min(1),
  profileId: z.string().min(1),
  exposedAtMs: z.number().int().nonnegative(),
  clockShortened: z.boolean(),
};
const attempt = z.discriminatedUnion('outcome', [
  z.object({
    ...participant,
    outcome: z.literal('confirmed'),
    elapsedMs: z.number().int().nonnegative().optional(),
  }),
  z.object({
    ...participant,
    outcome: z.enum(['unconfirmed', 'no_pin']),
    atTimeout: z.boolean(),
  }),
]);

/** Server-only. Join attempts to final answers by participant id, never by name. */
export const privateOpeningSchema = z.object({
  panoId: z.string().min(1),
  ...geometry,
  camera,
  roundDurationSec: z.number().int().positive(),
  attempts: z.array(attempt).min(1),
});
export type PrivateOpening = z.infer<typeof privateOpeningSchema>;
