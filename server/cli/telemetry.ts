import { createHash } from 'node:crypto';
import { closeSync, lstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { z } from 'zod';
import {
  telemetryMessageSchema,
  type TelemetryReport,
  type TelemetryScreen,
} from '../../shared/telemetry.ts';
import { cleanTelemetryStack, cleanTelemetryText } from '../../shared/telemetry-sanitize.ts';
import { resolveAppPaths } from '../paths.ts';

const entrySchema = z.object({
  ts: z.string().datetime(),
  event: z.enum(['client_error', 'client_telemetry']),
  data: z.object({
    playerId: z.string().min(1).max(256),
    connectionId: z.string().min(1).max(256),
    name: z.string().max(100),
    version: z.unknown(),
    report: z.unknown(),
    source: z.unknown(),
    code: z.unknown(),
  }),
});
const mapsSchema = z.object({
  source: z.enum(['map', 'maps_js', 'pano']),
  code: z.enum([
    'missing_key',
    'gm_authFailure',
    'guess_map_load',
    'results_map_load',
    'street_view_load',
    'UNKNOWN_ERROR',
    'ZERO_RESULTS',
    'REQUEST_DENIED',
    'OVER_QUERY_LIMIT',
    'INVALID_REQUEST',
    'unknown',
  ]),
});
const labels: Record<TelemetryScreen, string> = {
  lobby: 'Лобби',
  round: 'Раунд',
  results: 'Результаты',
  other: 'Другое',
};
const MAX_SESSIONS = 50;

type Fps = Extract<TelemetryReport, { kind: 'fps' }>;
interface Rates {
  frames: number;
  seconds: number;
  avatarFrames: number;
  avatarSeconds: number;
  latest: Fps;
}
interface Session {
  playerTag: string;
  name: string;
  time: string;
  version?: string;
  setup?: string;
  renderer?: string;
  rates: Map<TelemetryScreen, Rates>;
  errors: Map<string, number>;
}

function terminal(value: string): string {
  return stripVTControlCharacters(value).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ');
}
function text(value: string, max = 80): string {
  return cleanTelemetryText(terminal(value), max);
}
function error(session: Session, message: string, count: number, stack = ''): void {
  // Group by the entire sanitized stack, even when only the first frames are displayed.
  const frames = cleanTelemetryStack(stack);
  const label = frames ? `${message}\n${frames}` : message;
  const key = session.errors.size >= 12 && !session.errors.has(label) ? 'Другие ошибки' : label;
  session.errors.set(key, (session.errors.get(key) ?? 0) + count);
}
function sample(session: Session, r: Fps): void {
  const rates = session.rates.get(r.screen) ?? {
    frames: 0,
    seconds: 0,
    avatarFrames: 0,
    avatarSeconds: 0,
    latest: r,
  };
  rates.latest = r;
  rates.frames += r.pageFps * r.seconds;
  rates.seconds += r.seconds;
  if (r.avatarFps !== null) {
    rates.avatarFrames += r.avatarFps * r.seconds;
    rates.avatarSeconds += r.seconds;
  }
  session.rates.set(r.screen, rates);
}
function yes(value: boolean): string {
  return value ? 'да' : 'нет';
}
function record(session: Session, r: TelemetryReport): void {
  switch (r.kind) {
    case 'setup':
      session.setup = [
        text(r.browser),
        text(r.os),
        `экран ${r.screenWidth}×${r.screenHeight}`,
        `DPR ${r.dpr}`,
        `окно ${r.width}×${r.height}`,
        `${r.refreshHz ?? '—'} Гц`,
        `логических ядер: ${r.cores ?? '—'}`,
        `WebGL2: ${yes(r.webgl2)}`,
        `OffscreenCanvas: ${yes(r.offscreen)}`,
        `меньше движения: ${yes(r.reducedMotion)}`,
      ].join(', ');
      break;
    case 'renderer':
      session.renderer = `${r.renderer === 'software' ? 'CPU (software)' : 'WebGL'}; причина: ${r.reason ?? '—'}; GPU: ${r.gpu ? text(r.gpu, 160) : '—'}; воркеров: ${r.workers}`;
      break;
    case 'fps':
      sample(session, r);
      break;
    case 'error':
      error(
        session,
        `${labels[r.screen]} / ${r.source}: ${text(r.message, 200)}`,
        r.count,
        r.stack,
      );
      break;
  }
}

interface Entry {
  key: string;
  playerId: string;
  name: string;
  ts: string;
  payload: z.infer<typeof mapsSchema> | z.infer<typeof telemetryMessageSchema>;
}

function parseEntry(line: string): Entry | undefined {
  if (!line.includes('client_')) return;
  const parsed = entrySchema.safeParse(JSON.parse(line));
  if (!parsed.success) return;
  const { event, ts, data } = parsed.data;
  const payload =
    event === 'client_error'
      ? mapsSchema.safeParse(data)
      : telemetryMessageSchema.safeParse({
          type: 'telemetry',
          version: data.version,
          report: data.report,
        });
  if (!payload.success) return;
  const { playerId, connectionId, name } = data;
  return {
    key: JSON.stringify([playerId, connectionId]),
    playerId,
    name,
    ts,
    payload: payload.data,
  };
}

function consume(sessions: Map<string, Session>, entry: Entry): void {
  const { key, playerId, name, ts, payload } = entry;
  const session: Session = sessions.get(key) ?? {
    playerTag: createHash('sha256').update(playerId).digest('hex').slice(0, 10),
    name: '',
    time: '',
    rates: new Map(),
    errors: new Map(),
  };
  if ('report' in payload) {
    session.version = text(payload.version);
    record(session, payload.report);
  } else {
    error(session, `Google Maps / ${payload.source}: ${payload.code}`, 1);
  }
  session.name = terminal(name);
  session.time = ts;
  sessions.delete(key);
  sessions.set(key, session);
}

// A corrupt line can be much larger than a whole day's normal traffic.
function readLines(fd: number, consumeLine: (line: string) => void): void {
  const chunk = Buffer.alloc(65536);
  const line = Buffer.alloc(16384);
  let used = 0;
  for (;;) {
    const size = readSync(fd, chunk, 0, chunk.length, null);
    if (!size) break;
    for (let i = 0; i < size; i++) {
      const byte = chunk.readUInt8(i);
      if (byte === 10) {
        if (used <= line.length) consumeLine(line.toString('utf8', 0, used));
        used = 0;
      } else if (used <= line.length) {
        line[used++] = byte;
      }
    }
  }
  if (used && used <= line.length) consumeLine(line.toString('utf8', 0, used));
}

function average(frames: number, seconds: number): string {
  return seconds ? (frames / seconds).toFixed(1) : '—';
}
function format(s: Session): string {
  const lines = [
    `${s.name} #${s.playerTag} · ${s.time} · версия ${s.version ?? '—'}`,
    `  Система: ${s.setup ?? '—'}`,
    `  Аватары: ${s.renderer ?? '—'}`,
  ];
  for (const [screen, r] of s.rates) {
    const last = r.latest;
    lines.push(
      `  ${labels[screen]} · средний FPS: страница ${average(r.frames, r.seconds)}, самый медленный аватар ${average(r.avatarFrames, r.avatarSeconds)}; последний замер: аватаров ${last.avatars}, холст ${last.canvasWidth}×${last.canvasHeight}`,
    );
  }
  for (const [label, count] of s.errors) {
    const compact = label.split('\n', 4).map(terminal).join('\n    ');
    lines.push(`  Ошибка ×${count} · ${compact}`);
  }
  return lines.join('\n');
}

function scan(directory: string, now: number, visit: (entry: Entry) => void): boolean {
  let complete = true;
  for (let day = 13; day >= 0; day--) {
    const date = new Date(now - day * 86400000).toISOString().slice(0, 10);
    const file = join(directory, `${date}.jsonl`);
    try {
      if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) continue;
      const fd = openSync(file, 'r');
      try {
        readLines(fd, (line) => {
          try {
            const entry = parseEntry(line);
            if (entry) visit(entry);
          } catch {
            /* Skip a truncated or malformed record. */
          }
        });
      } finally {
        closeSync(fd);
      }
    } catch {
      complete = false;
    }
  }
  return complete;
}

export function summarizeTelemetry(directory: string, now = Date.now()): string {
  // Select by last activity before aggregating: a quiet connection can return
  // after 50 others, without repeating its setup or renderer reports.
  const recent = new Set<string>();
  const selected = scan(directory, now, ({ key }) => {
    recent.delete(key);
    recent.add(key);
    if (recent.size > MAX_SESSIONS) {
      const oldest = recent.values().next();
      if (!oldest.done) recent.delete(oldest.value);
    }
  });
  const sessions = new Map<string, Session>();
  const aggregated = scan(directory, now, (entry) => {
    if (recent.has(entry.key)) consume(sessions, entry);
  });
  const body = [...sessions.values()].reverse().map(format).join('\n\n');
  return [
    selected && aggregated ? '' : 'Часть журналов прочитать не удалось.',
    `Последние подключения (до ${MAX_SESSIONS} за 14 дней, UTC)`,
    body || 'Нет данных.',
  ]
    .filter(Boolean)
    .join('\n');
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args[0] === '--') args.shift();
  if (!args.length) console.log(summarizeTelemetry(resolveAppPaths().logsDir));
  else if (args.length === 2 && args[0] === '--logs-dir' && args[1])
    console.log(summarizeTelemetry(args[1]));
  else {
    console.log('Использование: bun run telemetry [--logs-dir <каталог журналов>]');
    if (args[0] !== '--help') process.exitCode = 1;
  }
}
