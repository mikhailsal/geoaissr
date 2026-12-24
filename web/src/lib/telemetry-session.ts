import type { GamePhase } from '$shared/protocol';
import type { TelemetryReport, TelemetryScreen } from '$shared/telemetry';

interface Collector {
  start(): void;
  change(screen: TelemetryScreen): void;
  stop(): void;
}

function screenOf(phase: GamePhase): TelemetryScreen {
  if (phase === 'LOBBY') return 'lobby';
  if (phase === 'ROUND_LOADING' || phase === 'ROUND_ACTIVE') return 'round';
  return 'results';
}

export class TelemetrySession {
  private collector?: Collector;
  private viewer?: string;
  private setupSent = false;

  constructor(
    private readonly create: (
      screen: TelemetryScreen,
      setupSent: boolean,
      send: (report: TelemetryReport) => boolean,
    ) => Collector,
    private readonly send: (report: TelemetryReport) => boolean,
  ) {}

  // Only admitted room state starts collection. Never carry samples across identities.
  state(view: { viewerId: string; phase: GamePhase }): void {
    if (this.viewer !== view.viewerId) this.disconnect();
    if (view.viewerId === '__unjoined__') return;
    this.viewer = view.viewerId;
    const screen = screenOf(view.phase);
    try {
      if (this.collector) this.collector.change(screen);
      else {
        const current: Collector = this.create(
          screen,
          this.setupSent,
          (report): boolean => this.collector === current && this.transmit(report),
        );
        this.collector = current;
        current.start();
      }
    } catch {
      this.stop();
    }
  }

  disconnect(): void {
    this.stop();
    this.viewer = undefined;
    this.setupSent = false;
  }

  private stop(): void {
    const collector = this.collector;
    this.collector = undefined;
    try {
      collector?.stop();
    } catch {
      // A failed cleanup must not block a new session.
    }
  }

  private transmit(report: TelemetryReport): boolean {
    try {
      if (!this.send(report)) return false;
      if (report.kind === 'setup') this.setupSent = true;
      return true;
    } catch {
      return false;
    }
  }
}
