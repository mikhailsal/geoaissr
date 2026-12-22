import { expect, test } from 'bun:test';
import type { z } from 'zod';
import { clientMessageSchema, MAX_WS_MESSAGE_BYTES } from './protocol.ts';
import { telemetryMessageSchema, type TelemetryReport } from './telemetry.ts';

const setup = {
  kind: 'setup',
  browser: 'Firefox 142',
  os: 'Linux',
  screenWidth: 3840,
  screenHeight: 2160,
  width: 1800,
  height: 960,
  cores: 2,
  dpr: 2,
  offscreen: true,
  reducedMotion: false,
  webgl2: false,
  refreshHz: null,
} as const;
const renderer = {
  kind: 'renderer',
  renderer: 'software',
  gpu: null,
  reason: 'no_webgl2',
  workers: 1,
} as const;
const fps = {
  kind: 'fps',
  screen: 'round',
  pageFps: 58,
  avatarFps: null,
  avatars: 0,
  canvasWidth: 0,
  canvasHeight: 0,
  seconds: 30,
} as const;
const error = {
  kind: 'error',
  screen: 'other',
  source: 'rejection',
  message: 'x'.repeat(200),
  stack: 'y'.repeat(600),
  count: 1,
} as const;
const message = (report: TelemetryReport): z.infer<typeof telemetryMessageSchema> => ({
  type: 'telemetry',
  version: '1'.repeat(40),
  report,
});

test('all four reports fit the game transport without action sequencing', () => {
  for (const report of [setup, renderer, fps, error]) {
    const value = message(report);
    expect(clientMessageSchema.parse(value)).toEqual(value);
    expect(Buffer.byteLength(JSON.stringify(value))).toBeLessThan(MAX_WS_MESSAGE_BYTES);
    expect(telemetryMessageSchema.safeParse({ ...value, seq: 1 }).success).toBe(false);
    expect(telemetryMessageSchema.safeParse({ ...value, version: 'x'.repeat(41) }).success).toBe(
      false,
    );
  }
});

test('reports reject extra fields, unbounded strings, unsupported enums and invalid numbers', () => {
  for (const report of [
    { ...setup, ip: '127.0.0.1' },
    { ...setup, os: 'x'.repeat(81) },
    { ...setup, browser: 'x'.repeat(81) },
    { ...setup, cores: 0 },
    { ...setup, width: 65537 },
    { ...setup, dpr: NaN },
    { ...setup, refreshHz: Infinity },
    { ...renderer, gpu: 'x'.repeat(161) },
    { ...renderer, workers: 1.5 },
    { ...renderer, reason: 'other' },
    { ...fps, screen: 'login' },
    { ...fps, pageFps: -1 },
    { ...fps, avatars: 99999 },
    { ...fps, seconds: 0 },
    { ...error, message: 'x'.repeat(201) },
    { ...error, stack: 'x'.repeat(601) },
    { ...error, count: 10001 },
    { ...error, source: 'unknown' },
  ])
    expect(clientMessageSchema.safeParse({ ...message(error), report }).success).toBe(false);
});
