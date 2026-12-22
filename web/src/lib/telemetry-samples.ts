import type { TelemetryReport, TelemetryScreen } from '$shared/telemetry';
import { cleanTelemetryStack, cleanTelemetryText } from '../../../shared/telemetry-sanitize';

type Snapshot = { ids: number[]; visibleCount?: number; width: number; height: number };
type Failure = Extract<TelemetryReport, { kind: 'error' }>;
const MAX_AVATARS = 128;
const MIN_SAMPLE_MS = 500;

/** Count only pictures actually presented by a page frame. Accumulate by id, not
 * by the winner of each sub-sample: the slowest avatar may change every second. */
export class ScreenFrames {
  private readonly drawn = new Set<number>();
  private readonly counts = new Map<number, number>();
  private readonly totals = new Map<number, { frames: number; ms: number }>();
  private pages = 0;
  private since = 0;
  private last = 0;
  private visible: Snapshot = { ids: [], width: 0, height: 0 };

  start(now: number, visible: Snapshot): void {
    this.since = now;
    this.pages = 0;
    this.totals.clear();
    this.resetSlice(now, visible);
  }

  private resetSlice(now: number, visible: Snapshot): void {
    this.last = now;
    this.visible = visible;
    this.drawn.clear();
    this.counts.clear();
    for (const id of visible.ids.slice(0, MAX_AVATARS)) this.counts.set(id, 0);
  }

  figure(id: number): void {
    if (this.counts.has(id)) this.drawn.add(id);
  }

  page(): void {
    this.pages++;
    for (const id of this.drawn) this.counts.set(id, (this.counts.get(id) ?? 0) + 1);
    this.drawn.clear();
  }

  /** Only attribute time to figures visible at both ends of a short slice. */
  sample(now: number, visible: Snapshot): void {
    const ms = now - this.last;
    if (ms >= MIN_SAMPLE_MS) {
      for (const [id, frames] of this.counts) {
        if (!visible.ids.includes(id)) continue;
        const total = this.totals.get(id);
        if (total) {
          total.frames += frames;
          total.ms += ms;
        } else if (this.totals.size < MAX_AVATARS) this.totals.set(id, { frames, ms });
      }
    }
    this.resetSlice(now, visible);
  }

  report(now: number, screen: TelemetryScreen): TelemetryReport | null {
    const elapsed = now - this.since;
    if (elapsed < MIN_SAMPLE_MS || elapsed > 60_000) return null;
    let slowest = Infinity;
    for (const { frames, ms } of this.totals.values()) {
      slowest = Math.min(slowest, (frames * 1000) / ms);
    }
    return {
      kind: 'fps',
      screen,
      pageFps: Math.round((this.pages * 1000) / elapsed),
      avatarFps: Number.isFinite(slowest) ? Math.round(slowest) : null,
      avatars: this.visible.visibleCount ?? this.visible.ids.length,
      canvasWidth: this.visible.width,
      canvasHeight: this.visible.height,
      seconds: Math.round(elapsed / 100) / 10,
    };
  }
}

/** An estimate of the browser's refresh cadence, not the monitor's advertised rate. */
export class RefreshSample {
  private previous: number | null = null;
  private readonly deltas: number[] = [];

  page(now: number): void {
    if (this.previous !== null && now > this.previous && this.deltas.length < 40) {
      this.deltas.push(now - this.previous);
    }
    this.previous = now;
  }

  hz(): number | null {
    if (this.deltas.length < 5) return null;
    const sorted = this.deltas.sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    if (!median || median < 1 || median > 1000) return null;
    return Math.round(1000 / median);
  }
}

const diagnoses = [
  'Cannot read properties of undefined',
  'Cannot read properties of null',
  'Cannot set properties of undefined',
  'Cannot set properties of null',
  'Maximum call stack size exceeded',
  'Failed to fetch',
  'NetworkError',
  'ResizeObserver loop',
  'Script error',
  'Invalid array length',
  'Out of memory',
  'Avatar worker message',
  'WebGL context lost',
  'Failed to execute',
  'Uncaught TypeError',
  'Uncaught ReferenceError',
  'Unexpected end of JSON input',
];

// Exception text can contain an entire response, a player's name or a private
// chat line. Forward known diagnoses only, never arbitrary rejection values.
function diagnostic(error: unknown, source: Failure['source']): string {
  if (source === 'context_lost') return 'WebGL context lost';
  if (source === 'fallback') return 'Avatar rendering fallback to main thread';
  const name =
    error instanceof TypeError
      ? 'TypeError'
      : error instanceof RangeError
        ? 'RangeError'
        : error instanceof SyntaxError
          ? 'SyntaxError'
          : error instanceof ReferenceError
            ? 'ReferenceError'
            : error instanceof Error
              ? 'Error'
              : 'Unknown error';
  const message: unknown =
    error instanceof Error ? error.message : source === 'error' ? error : null;
  if (typeof message === 'string' && message.startsWith("can't access property"))
    return `${name}: Cannot access property`;
  const detail =
    typeof message === 'string' && diagnoses.find((prefix) => message.startsWith(prefix));
  return detail ? `${name}: ${detail}` : name;
}

interface ErrorEntry {
  report: Failure;
  first: boolean;
  nextDelta: number;
  expires: number;
}

export class ErrorBucket {
  private readonly entries = new Map<string, ErrorEntry>();
  private readonly received = new Map<Failure['source'], number>();
  private lastEvent = 0;

  add(now: number, screen: TelemetryScreen, source: Failure['source'], error: unknown): void {
    this.lastEvent = now;
    // Bound stack cleanup independently so a worker storm cannot hide context loss.
    const received = this.received.get(source) ?? 0;
    if (received >= 100) return;
    this.received.set(source, received + 1);
    const message = cleanTelemetryText(diagnostic(error, source), 200);
    const raw: unknown = error instanceof Error ? error.stack : null;
    const stack = typeof raw === 'string' ? cleanTelemetryStack(raw.slice(0, 4096)) : '';
    const key = JSON.stringify([screen, source, message, stack]);
    if (this.entries.size >= 10) this.expire(now);
    const entry = this.entries.get(key);
    if (entry) entry.report.count = Math.min(10_000, entry.report.count + 1);
    else if (this.entries.size < 10) {
      this.entries.set(key, {
        report: { kind: 'error', screen, source, message, stack, count: 1 },
        first: true,
        nextDelta: 0,
        expires: now + 60_000,
      });
    }
  }

  private expire(now: number): void {
    for (const [key, entry] of this.entries) {
      if (!entry.report.count && now >= entry.expires) this.entries.delete(key);
    }
  }

  drain(now = this.lastEvent): Failure[] {
    this.received.clear();
    this.expire(now);
    const reports: Failure[] = [];
    let sentDelta = false;
    for (const entry of this.entries.values()) {
      if (!entry.report.count) continue;
      if (entry.first) entry.nextDelta = now + 30_000;
      else {
        // Stagger updates across ticks; never replay missed windows after a pause.
        if (sentDelta || now < entry.nextDelta) continue;
        sentDelta = true;
        entry.nextDelta = now + 60_000;
        entry.expires = entry.nextDelta;
      }
      reports.push({ ...entry.report });
      entry.first = false;
      entry.report.count = 0;
    }
    return reports;
  }
}
