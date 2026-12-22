import type { GamePhase } from '$shared/protocol';
import {
  telemetryMessageSchema,
  type TelemetryReport,
  type TelemetryScreen,
} from '$shared/telemetry';
import { cleanTelemetryText } from '$shared/telemetry-sanitize';
import { avatarSnapshot, readRenderer, subscribeOrbitTelemetry } from './orbit/telemetry';
import { ErrorBucket, RefreshSample, ScreenFrames } from './telemetry-samples';

const preference = 'geoaissr.telemetry';
const observers = new Set<() => void>();
let override: boolean | undefined;

function attempt<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

export function telemetryEnabled(): boolean {
  return (
    override ??
    attempt(() => {
      const value = localStorage.getItem(preference);
      return value === null || value === 'on';
    }, false)
  );
}

export function setTelemetryEnabled(value: boolean): void {
  override = attempt<boolean | undefined>(() => {
    localStorage.setItem(preference, value ? 'on' : 'off');
    return undefined;
  }, value);
  for (const refresh of observers) refresh();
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

function osLabel(agent: string): string {
  if (/iPhone|iPad|iPod/.test(agent)) return 'iOS';
  return /Android|Windows|Mac OS X|CrOS|Linux/.exec(agent)?.[0] ?? 'Unknown';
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

function screenOf(phase: GamePhase): TelemetryScreen {
  if (phase === 'LOBBY') return 'lobby';
  if (phase === 'ROUND_LOADING' || phase === 'ROUND_ACTIVE') return 'round';
  return 'results';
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
        this.pause();
        this.flush(performance.now());
      } else if (!this.active) {
        this.reset(performance.now());
        if (this.refresh) this.refresh = new RefreshSample();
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
    if (this.refresh) {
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

export class ConnectionTelemetry {
  private collector?: Collector;
  private screen?: TelemetryScreen;
  private setupSent = false;

  constructor(private readonly send: Sender) {}

  state(view: { viewerId: string; phase: GamePhase }): void {
    if (view.viewerId === '__unjoined__') {
      this.leave();
      return;
    }
    if (!this.screen) {
      observers.add(this.refresh);
      attempt(() => {
        window.addEventListener('storage', this.storage);
      }, undefined);
    }
    const next = screenOf(view.phase);
    if (next === this.screen) return;
    this.screen = next;
    this.refresh();
  }

  disconnect(): void {
    this.leave();
    this.setupSent = false;
  }

  private leave(): void {
    this.screen = undefined;
    observers.delete(this.refresh);
    attempt(() => {
      window.removeEventListener('storage', this.storage);
    }, undefined);
    this.stop();
  }

  private stop(): void {
    const collector = this.collector;
    this.collector = undefined;
    attempt(() => collector?.stop(), undefined);
  }

  private readonly storage = (event: StorageEvent): void => {
    if (event.key !== preference && event.key !== null) return;
    override = undefined;
    this.refresh();
  };

  private readonly refresh = (): void => {
    try {
      if (!this.screen || !telemetryEnabled()) this.stop();
      else if (this.collector) this.collector.change(this.screen);
      else {
        const current: Collector = new Collector(
          this.screen,
          this.setupSent,
          (report): boolean =>
            this.collector === current && attempt(() => this.transmit(report), false),
        );
        this.collector = current;
        current.start();
      }
    } catch {
      this.stop();
    }
  };

  private transmit(report: TelemetryReport): boolean {
    const version = cleanTelemetryText(import.meta.env.APP_VERSION, 40);
    const parsed = telemetryMessageSchema.safeParse({ type: 'telemetry', version, report });
    if (!parsed.success || !this.send(parsed.data)) return false;
    if (report.kind === 'setup') this.setupSent = true;
    return true;
  }
}
