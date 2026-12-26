import { z } from 'zod';
import type { PlayedCamera } from './camera.ts';
import type { PrivateOpening } from './opening-view.ts';

export type Opening = Pick<PrivateOpening, 'heading' | 'pitch' | 'horizontalFov'>;
export type Camera = PlayedCamera;

const movement = z.enum(['moving', 'stationary', 'nmpz']);
const cameraSchema: z.ZodType<Camera> = z.union([
  z.object({ mode: movement }),
  z.object({
    mode: z.literal('blink'),
    movement: movement.optional(),
    seconds: z.number().int().positive().optional(),
  }),
]);

/** Public at reveal. Never copy the source participant, game or draft history here. */
export const previousSchema = z.object({
  seenAtMs: z.number().int().nonnegative(),
  pin: z
    .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
    .nullable(),
  distanceKm: z.number().nonnegative().nullable(),
  camera: cameraSchema.optional(),
  outcome: z.enum(['confirmed', 'automatic', 'none']).optional(),
  elapsedMs: z.number().int().nonnegative().optional(),
});
export type Previous = z.infer<typeof previousSchema>;

export function dejavuShortage(count: number, required: number): string | null {
  if (count >= required) return null;
  return `Для «Дежавю» не хватает общих панорам: доступно ${String(count)}, нужно ${String(required)}. Сыграйте этим составом обычную партию, уменьшите число раундов или смените регион.`;
}
