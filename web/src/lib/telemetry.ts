import { TelemetrySession } from './telemetry-session';
import {
  telemetryMessageSchema,
  type TelemetryReport,
  type TelemetryScreen,
} from '../../../shared/telemetry';
import { cleanTelemetryText } from '../../../shared/telemetry-sanitize';
import { avatarSnapshot, readRenderer, subscribeOrbitTelemetry } from './orbit/telemetry';
import { ErrorBucket, osLabel, RefreshSample, ScreenFrames } from './telemetry-samples';

function attempt<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

function browserLabel(agent: string): string {
  const match =
    /\b(Edg|OPR|Firefox|FxiOS)\/(\d{1,4}(?:\.\d{1,4})?)/.exec(agent) ??
    /\b(Chrome|CriOS|Version)\/(\d{1,4}(?:\.\d{1,4})?)/.exec(agent);
  if (!match?.[1] || !match[2]) return 'Unknown';
  const labels: Record<string, string> = {
    Edg: 'Edge',
    OPR: 'Opera',
    FxiOS: 'Firefox',
    CriOS: 'Chrome',
    Version: 'Safari',
  };
  return `${labels[match[1]] ?? match[1]} ${match[2]}`;
}

function webgl2(): boolean {
  const info = readRenderer();
  if (info?.renderer === 'webgl') return true;
  if (info?.reason === 'no_webgl2') return false;
  if (info?.reason === 'software_gpu' || info?.reason === 'performance_caveat') return true;
  const context = document.createElement('canvas').getContext('webgl2');
  if (!context) return false;
  attempt(() => context.getExtension('WEBGL_lose_context')?.loseContext(), undefined);
  return true;
}

function setup(refreshHz: number | null): TelemetryReport {
  const agent = attempt(() => navigator.userAgent, '');
  return {
    kind: 'setup',
    browser: cleanTelemetryText(browserLabel(agent), 80),
    os: cleanTelemetryText(osLabel(agent), 80),
    screenWidth: attempt(() => screen.width, 0),
    screenHeight: attempt(() => screen.height, 0),
    dpr: window.devicePixelRatio || 1,
    width: window.innerWidth,
    height: window.innerHeight,
    refreshHz,
    cores: attempt(() => navigator.hardwareConcurrency || null, null),
    webgl2: attempt(webgl2, false),
    offscreen: typeof OffscreenCanvas !== 'undefined',
    reducedMotion: attempt(
      () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      false,
    ),
  };
}

type Sender = (payload: Record<string, unknown>) => boolean;
type Source = Extract<TelemetryReport, { kind: 'error' }>['source'];

class Collector {
  private readonly frames = new ScreenFrames();
  private readonly errors = new ErrorBucket();
  private refresh: RefreshSample | null;
  private raf: number | undefined;
  private interval: number | undefined;
  private unsubscribe?: () => void;
  private since = 0;
  private active = false;
  private mounted = false;
  private waitingForAvatar = true;
  private renderer = '';

  constructor(
    private screen: TelemetryScreen,
    setupSent: boolean,
    private readonly send: (report: TelemetryReport) => boolean,
  ) {
    this.refresh = setupSent ? null : new RefreshSample();
  }

  start(): void {
    window.addEventListener('error', this.onError);
    window.addEventListener('unhandledrejection', this.rejection);
    document.addEventListener('visibilitychange', this.visibility);
    this.unsubscribe = subscribeOrbitTelemetry({
      frame: (id) => {
        if (!this.active) return;
        if (this.waitingForAvatar) {
          // The worker can take much longer to start than the first page RAF.
          this.frames.sample(performance.now(), avatarSnapshot());
          this.waitingForAvatar = false;
        }
        this.frames.figure(id);
      },
      error: this.record,
    });
    this.interval = window.setInterval(() => attempt(this.tick, undefined), 1000);
    this.visibility();
  }

  stop(): void {
    this.pause();
    window.clearInterval(this.interval);
    window.removeEventListener('error', this.onError);
    window.removeEventListener('unhandledrejection', this.rejection);
    document.removeEventListener('visibilitychange', this.visibility);
    this.unsubscribe?.();
  }

  change(next: TelemetryScreen): void {
    if (this.screen === next) return;
    if (this.active) {
      const now = performance.now();
      this.flush(now);
      this.reset(now);
    }
    this.screen = next;
  }

  private readonly record = (source: Source, error: unknown): void => {
    attempt(() => {
      this.errors.add(performance.now(), this.screen, source, error);
    }, undefined);
  };
  private readonly onError = (event: ErrorEvent): void => {
    attempt(() => {
      this.record('error', event.error ?? event.message);
    }, undefined);
  };
  private readonly rejection = (event: PromiseRejectionEvent): void => {
    attempt(() => {
      this.record('rejection', event.reason);
    }, undefined);
  };

  private readonly page = (now: number): void => {
    if (!this.active) return;
    attempt(() => {
      // State arrives before Svelte mounts the incoming screen's canvases.
      if (!this.mounted) {
        const visible = avatarSnapshot();
        this.frames.sample(performance.now(), visible);
        this.waitingForAvatar = visible.ids.length === 0;
        this.mounted = true;
      }
      this.frames.page();
      this.refresh?.page(now);
      this.raf = requestAnimationFrame(this.page);
    }, undefined);
  };

  private reset(now: number): void {
    this.mounted = false;
    this.waitingForAvatar = true;
    this.since = now;
    this.frames.start(now, { ids: [], width: 0, height: 0 });
  }

  private pause(): void {
    this.active = false;
    if (this.raf !== undefined) cancelAnimationFrame(this.raf);
    this.raf = undefined;
  }

  private readonly visibility = (): void => {
    attempt(() => {
      if (document.hidden) {
        if (!this.active) return;
        const now = performance.now();
        this.refresh?.pause(now);
        this.pause();
        this.flush(now);
      } else if (!this.active) {
        const now = performance.now();
        this.reset(now);
        this.refresh?.resume(now);
        this.raf = requestAnimationFrame(this.page);
        this.active = true;
      }
    }, undefined);
  };

  private flush(now: number): void {
    this.frames.sample(now, avatarSnapshot());
    const report = this.frames.report(now, this.screen);
    if (report) this.send(report);
  }

  private reportRenderer(): void {
    const info = readRenderer();
    if (!info) return;
    const signature = JSON.stringify(info);
    if (signature === this.renderer) return;
    const gpu = info.gpu ? cleanTelemetryText(info.gpu, 160) : null;
    if (this.send({ kind: 'renderer', ...info, gpu })) this.renderer = signature;
  }

  private readonly tick = (): void => {
    for (const report of this.errors.drain(performance.now())) this.send(report);
    if (!this.active || document.hidden) return;
    if (this.refresh?.ready(performance.now())) {
      const hz = this.refresh.hz();
      this.refresh = null;
      attempt(() => this.send(setup(hz)), false);
    }
    attempt(() => {
      this.reportRenderer();
    }, undefined);
    const now = performance.now();
    if (now - this.since >= 30_000) {
      this.flush(now);
      this.reset(now);
    } else this.frames.sample(now, avatarSnapshot());
  };
}

export class ConnectionTelemetry extends TelemetrySession {
  constructor(send: Sender) {
    super(
      (screen, setupSent, transmit) => new Collector(screen, setupSent, transmit),
      (report) => {
        const version = cleanTelemetryText(import.meta.env.APP_VERSION, 40);
        const parsed = telemetryMessageSchema.safeParse({ type: 'telemetry', version, report });
        return parsed.success && send(parsed.data);
      },
    );
  }
}
