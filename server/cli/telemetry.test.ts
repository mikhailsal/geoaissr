import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TelemetryReport } from '../../shared/telemetry.ts';
import { createServerLogger } from '../log.ts';
import { summarizeTelemetry } from './telemetry.ts';

const ts = '2026-12-15T01:02:03.000Z';
const identity = { playerId: 'private-player', name: 'Саша', connectionId: 'private-socket' };
function line(report: TelemetryReport, who = identity): string {
  return JSON.stringify({
    ts,
    event: 'client_telemetry',
    data: { ...who, version: '0.7.20', report },
  });
}
function summary(lines: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'telemetry-'));
  try {
    writeFileSync(join(dir, '2026-12-15.jsonl'), lines.join('\n'));
    writeFileSync(join(dir, '2026-11-01.jsonl'), line(renderer, { ...identity, name: 'Old' }));
    return summarizeTelemetry(dir, Date.parse(ts));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const setup: TelemetryReport = {
  kind: 'setup',
  browser: 'Firefox 143',
  os: 'Linux',
  screenWidth: 3840,
  screenHeight: 2160,
  dpr: 2,
  width: 1920,
  height: 980,
  refreshHz: 120,
  cores: 2,
  webgl2: false,
  offscreen: true,
  reducedMotion: false,
};
const renderer: TelemetryReport = {
  kind: 'renderer',
  renderer: 'software',
  reason: 'no_webgl2',
  workers: 1,
  gpu: 'Example GPU',
};
const fps: TelemetryReport = {
  kind: 'fps',
  screen: 'lobby',
  pageFps: 60,
  avatarFps: 20,
  avatars: 4,
  canvasWidth: 320,
  canvasHeight: 320,
  seconds: 30,
};

test('host can compare reported hardware, renderer and duration-weighted rates by screen', () => {
  const out = summary([
    line(setup),
    line(renderer),
    line(fps),
    line({ ...fps, pageFps: 20, seconds: 10, avatarFps: null }),
    line({ ...fps, screen: 'round', avatarFps: 0 }),
    line({ ...fps, screen: 'results', avatarFps: null }),
  ]);
  for (const detail of [
    'Саша',
    '0.7.20',
    'Firefox 143',
    'Linux',
    '3840×2160',
    'DPR 2',
    '1920×980',
    '120 Гц',
    'ядер: 2',
    'WebGL2: нет',
    'OffscreenCanvas: да',
    'CPU',
    'no_webgl2',
    'Example GPU',
    'воркеров: 1',
    'аватаров 4',
    '320×320',
  ])
    expect(out).toContain(detail);
  expect(out).toMatch(/Лобби .*50\.0.*20\.0/);
  expect(out).toMatch(/Раунд .*60\.0.*аватар 0\.0/);
  expect(out).toMatch(/Результаты .*аватар —/);
  expect(out).not.toContain('Old');
});

test('both connection and player identify sessions, including Maps-only sessions', () => {
  const maps = JSON.stringify({
    ts,
    event: 'client_error',
    data: { ...identity, source: 'maps_js', code: 'gm_authFailure', message: 'pasted value' },
  });
  const out = summary([
    maps,
    maps,
    line(renderer, { ...identity, connectionId: 'new' }),
    line(fps, { ...identity, playerId: 'another' }),
  ]);
  expect(out.match(/Саша/g)).toHaveLength(3);
  expect(out).toContain('×2 · Google Maps / maps_js: gm_authFailure');
  expect(out.indexOf('Лобби')).toBeLessThan(out.indexOf('CPU'));
  expect(out).not.toMatch(/private|pasted/);
});

test('skip malformed and oversized lines, collapse sanitized errors and never dump payloads', () => {
  const failure = line(
    {
      kind: 'error',
      source: 'worker',
      screen: 'round',
      count: 3,
      message: 'Worker failed token=abcdef',
      stack: 'pasted value',
    },
    { ...identity, name: 'Саша\u001b[31m\n' },
  );
  const out = summary([
    '{client_',
    'x'.repeat(70000),
    line(fps).replace('"pageFps":60', '"pageFps":-1'),
    failure,
    failure,
  ]);
  expect(out).toContain('×6 · Раунд / worker: Worker failed');
  expect(out).not.toMatch(/abcdef|pasted|FPS|31m/);
  expect(out).not.toContain('\u001b');
  expect(summary(['bad'])).toContain('Нет данных');
});

test('retain only the most recent connections', () => {
  const out = summary(
    Array.from({ length: 51 }, (_, i) =>
      line(renderer, { ...identity, name: `Player ${i}`, connectionId: String(i) }),
    ),
  );
  expect(out).not.toContain('Player 0 ');
  expect(out).toContain('Player 50 ');
});

test('a returning connection retains diagnostics from before 50 intervening connections', () => {
  const out = summary([
    line(setup),
    line(renderer),
    line(fps),
    line({
      kind: 'error',
      screen: 'round',
      source: 'worker',
      message: 'TypeError',
      stack: '',
      count: 2,
    }),
    ...Array.from({ length: 50 }, (_, i) =>
      line(fps, { ...identity, name: `Player ${i}`, connectionId: String(i) }),
    ),
    line({ ...fps, pageFps: 20, seconds: 10, avatars: 3 }),
    line(fps, { ...identity, name: 'Invalid', connectionId: 'bad' }).replace(
      '"pageFps":60',
      '"pageFps":-1',
    ),
  ]);
  const blocks = out.split('\n\n');
  expect(blocks).toHaveLength(50);
  expect(blocks[0]).toContain('Саша');
  expect(blocks[0]).toContain('Firefox 143');
  expect(blocks[0]).toContain('Example GPU');
  expect(blocks[0]).toContain('×2 · Раунд / worker: TypeError');
  expect(blocks[0]).toMatch(/Лобби .*50\.0.*20\.0.*аватаров 3/);
  expect(blocks[1]).toContain('Player 49 ');
  expect(blocks[49]).toContain('Player 1 ');
  expect(out).not.toMatch(/Player 0 |Invalid/);
});

test('logger to CLI: Unicode names and short player tags distinguish namesakes across connections', () => {
  const dir = mkdtempSync(join(tmpdir(), 'telemetry-'));
  try {
    const now = Date.parse(ts);
    const logger = createServerLogger(dir, () => now);
    const data = { ...identity, name: "José O'Neil 小明", version: '0.7.20' };
    const report: TelemetryReport = {
      kind: 'error',
      source: 'error',
      screen: 'round',
      count: 2,
      message: 'TypeError',
      stack: 'at draw (avatar.js:15:3)\nat render (main.js:7:8)',
    };
    logger.log('client_telemetry', { ...data, report });
    logger.log('client_telemetry', { ...data, connectionId: 'second-socket', report: renderer });
    logger.log('client_telemetry', { ...data, playerId: 'second-player', report: fps });
    const out = summarizeTelemetry(dir, now);
    const tags = out.match(/José O'Neil 小明 #[0-9a-f]{10}/g) ?? [];
    expect(tags).toHaveLength(3);
    expect(tags[0]).not.toBe(tags[1]);
    expect(tags[1]).toBe(tags[2]);
    expect(out).not.toMatch(/private|second/);
    expect(out).toContain(
      '×2 · Раунд / error: TypeError\n    at draw (avatar.js:15:3)\n    at render (main.js:7:8)',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('group errors by all sanitized frames but display only three without URLs or terminal escapes', () => {
  const failure = (host: string, last: number) =>
    line({
      kind: 'error',
      source: 'worker',
      screen: 'round',
      count: 1,
      message: 'TypeError',
      stack: [
        `at draw (https://${host}/path/avatar.js?token=abcdef:1:2)`,
        '\u001b[31mpasted value',
        'at render (main.js:3:4)',
        'at frame (worker.js:5:6)',
        `at start (init.js:${last}:8)`,
      ].join('\n'),
    });
  const out = summary([failure('one.test', 7), failure('two.test', 7), failure('one.test', 9)]);
  expect(out).toContain('×2 · Раунд / worker: TypeError');
  expect(out).toContain('×1 · Раунд / worker: TypeError');
  expect(out.match(/at draw \(avatar\.js:1:2\)/g)).toHaveLength(2);
  expect(out).toContain('at frame (worker.js:5:6)');
  expect(out).not.toMatch(/init\.js|https|\.test|path|abcdef|token|31m|pasted/);
  expect(out).not.toContain('\u001b');
});
