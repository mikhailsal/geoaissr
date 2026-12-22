import { z } from 'zod';

const screen = z.enum(['lobby', 'round', 'results', 'other']);
const pixels = z.number().int().min(0).max(65536);
const fps = z.number().finite().min(0).max(2000);
const setup = z
  .object({
    kind: z.literal('setup'),
    browser: z.string().max(80),
    os: z.string().max(80),
    screenWidth: pixels,
    screenHeight: pixels,
    dpr: z.number().positive().max(64),
    width: pixels,
    height: pixels,
    refreshHz: fps.nullable(),
    cores: z.number().int().positive().max(1024).nullable(),
    webgl2: z.boolean(),
    offscreen: z.boolean(),
    reducedMotion: z.boolean(),
  })
  .strict();
const renderer = z
  .object({
    kind: z.literal('renderer'),
    renderer: z.enum(['webgl', 'software']),
    reason: z
      .enum(['no_webgl2', 'performance_caveat', 'software_gpu', 'context_lost', 'unknown'])
      .nullable(),
    gpu: z.string().max(160).nullable(),
    workers: z.number().int().min(0).max(64),
  })
  .strict();
const summary = z
  .object({
    kind: z.literal('fps'),
    screen,
    pageFps: fps,
    avatarFps: fps.nullable(),
    avatars: z.number().int().min(0).max(1024),
    canvasWidth: pixels,
    canvasHeight: pixels,
    seconds: z.number().positive().max(3600),
  })
  .strict();
const error = z
  .object({
    kind: z.literal('error'),
    screen,
    source: z.enum(['error', 'rejection', 'worker', 'fallback', 'context_lost']),
    message: z.string().max(200),
    stack: z.string().max(600),
    count: z.number().int().positive().max(10000),
  })
  .strict();

export const telemetryMessageSchema = z
  .object({
    type: z.literal('telemetry'),
    version: z.string().min(1).max(40),
    report: z.discriminatedUnion('kind', [setup, renderer, summary, error]),
  })
  .strict();

export type TelemetryScreen = z.infer<typeof screen>;
export type RendererInfo = Omit<z.infer<typeof renderer>, 'kind'>;
export type TelemetryReport = z.infer<typeof telemetryMessageSchema>['report'];
