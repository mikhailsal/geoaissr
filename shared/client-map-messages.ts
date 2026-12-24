import { z } from 'zod';

export const mapLoadedMessageSchema = z.object({
  type: z.literal('map_loaded'),
  seq: z.number().int().nonnegative(),
  kind: z.enum(['guess', 'results']),
});
export const clientErrorMessageSchema = z.object({
  type: z.literal('client_error'),
  seq: z.number().int().nonnegative(),
  source: z.enum(['maps_js', 'pano', 'map']),
  code: z.string().max(120),
  message: z.string().max(400),
});
