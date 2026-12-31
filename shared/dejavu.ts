import { z } from 'zod';
import { MAP_IDS } from './maps.ts';
import { CAMERA_MODES, type PlayedCamera } from './camera.ts';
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

const positiveInteger = z.number().int().positive().safe();
const threshold = z.number().finite().nonnegative();
export const dejavuFiltersSchema = z
  .object({
    minDays: positiveInteger.optional(),
    encounters: positiveInteger.optional(),
    missOverKm: threshold.optional(),
    confirmAfterSec: threshold.optional(),
    wrongCountry: z.boolean().optional(),
    modes: z.array(z.enum(CAMERA_MODES)).optional(),
    maps: z.array(z.enum([...MAP_IDS, 'ghost'] as const)).optional(),
    people: z.enum(['any', 'majority', 'all']).optional(),
  })
  .strict();
export type DejavuFilters = z.infer<typeof dejavuFiltersSchema>;

export const practicePresets: Record<string, DejavuFilters> = {
  'Хорошо забытое старое': { minDays: 30 },
  'Работа над ошибками': { missOverKm: 500, people: 'any' },
  'Урок географии': { wrongCountry: true, people: 'any' },
  'Все облажались': { missOverKm: 1000, people: 'all' },
  'Второй шанс': { encounters: 1, people: 'any' },
};

export function hasDejavuFilters(filters: DejavuFilters = {}): boolean {
  return (
    filters.minDays !== undefined ||
    filters.encounters !== undefined ||
    filters.missOverKm !== undefined ||
    filters.confirmAfterSec !== undefined ||
    !!filters.wrongCountry ||
    !!filters.modes?.length ||
    !!filters.maps?.length
  );
}

export function dejavuShortage(
  count: number,
  required: number,
  filters?: DejavuFilters,
): string | null {
  if (count >= required) return null;
  if (hasDejavuFilters(filters))
    return `После фильтрации доступно ${String(count)}, нужно ${String(required)}. Ослабьте фильтры или уменьшите число раундов.`;
  return `Для «Дежавю» не хватает общих панорам: доступно ${String(count)}, нужно ${String(required)}. Сыграйте этим составом обычную партию, уменьшите число раундов или смените регион.`;
}
