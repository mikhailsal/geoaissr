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
const participant = z.object({
  id: z.string().min(1),
  profileId: z.string().min(1),
  exposedAtMs: z.number().int().nonnegative(),
});
const outcome = z.discriminatedUnion('outcome', [
  z.object({
    clockShortened: z.boolean(),
    outcome: z.literal('confirmed'),
    elapsedMs: z.number().int().nonnegative().optional(),
  }),
  z.object({
    clockShortened: z.boolean(),
    outcome: z.enum(['unconfirmed', 'no_pin']),
    atTimeout: z.boolean(),
  }),
]);

/** Server-only. Join attempts to final answers by participant id, never by name. */
export const privateOpeningSchema = z.object({
  panoId: z.string().min(1),
  ...geometry,
  // Older exposures may prove the opening without identifying the controls.
  camera: camera.optional(),
  roundDurationSec: z.number().int().positive(),
  attempts: z.array(participant.and(outcome)).min(1),
});
export type PrivateOpening = z.infer<typeof privateOpeningSchema>;

/** Scored human answers without render evidence. Never a source of matching views. */
export const privateUnexposedSchema = z.object({
  camera,
  roundDurationSec: z.number().int().positive(),
  attempts: z
    .array(participant.omit({ exposedAtMs: true }).partial({ profileId: true }).and(outcome))
    .min(1),
});
export type PrivateUnexposed = z.infer<typeof privateUnexposedSchema>;
