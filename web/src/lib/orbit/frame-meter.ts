export interface FrameReading {
  /** Frames per second of the slowest moving figure, or null while no figure moves. */
  figures: number | null;
  /** Frames per second of the page itself. */
  page: number;
  /** The figures have stayed well below the rate they could run at for several samples. */
  slow: boolean;
}

/** Figures are drawn at most this often, whatever the display. */
const FIGURE_RATE = 60;
/** Below this share of the reachable rate a figure counts as slow. */
const SLOW_SHARE = 0.75;
/** One slow sample is a look being built or a tab waking up; this many in a row is a problem. */
const SLOW_SAMPLES = 3;

/**
 * Counts the frames each figure and the page show between two samples. The page's best rate
 * stands for the display: a figure on a 30 Hz screen is not slow at 30 frames per second.
 */
export class FrameMeter {
  private readonly shown = new Map<number, number>();
  private pageFrames = 0;
  private display = 0;
  private slowRun = 0;

  constructor(private since: number) {}

  figure(id: number): void {
    this.shown.set(id, (this.shown.get(id) ?? 0) + 1);
  }

  page(): void {
    this.pageFrames++;
  }

  /** Closes the window opened by the previous sample. `moving` lists the figures that animate. */
  sample(now: number, moving: readonly number[]): FrameReading {
    const seconds = Math.max(0.001, (now - this.since) / 1000);
    const page = Math.round(this.pageFrames / seconds);
    this.display = Math.max(this.display, page);
    const rates = moving.map((id) => (this.shown.get(id) ?? 0) / seconds);
    const figures = rates.length ? Math.round(Math.min(...rates)) : null;
    const reachable = Math.min(FIGURE_RATE, this.display);
    this.slowRun = figures !== null && figures < reachable * SLOW_SHARE ? this.slowRun + 1 : 0;
    this.shown.clear();
    this.pageFrames = 0;
    this.since = now;
    return { figures, page, slow: this.slowRun >= SLOW_SAMPLES };
  }
}
