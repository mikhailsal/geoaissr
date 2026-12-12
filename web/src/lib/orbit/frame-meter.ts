export interface FrameReading {
  /** Frames per second of the slowest figure that moved for the whole sample, or null without one. */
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
/** The display's rate is the page's best of this many samples: the window may move to another one. */
const DISPLAY_SAMPLES = 10;
/** No display is expected to run below this rate; a slower page is slow itself. */
const SLOWEST_DISPLAY = 30;

/**
 * Counts the frames each figure and the page show between two samples. The page's best recent
 * rate stands for the display: a figure on a 30 Hz screen is not slow at 30 frames per second.
 */
export class FrameMeter {
  private readonly shown = new Map<number, number>();
  /** The figures redrawn since the last page frame. The page shows only their last picture. */
  private readonly redrawn = new Set<number>();
  private readonly pageRates: number[] = [];
  private pageFrames = 0;
  private slowRun = 0;

  /** `steady` holds the figures that have moved in every page frame since the window opened. */
  constructor(
    private since: number,
    private steady: readonly number[],
  ) {}

  figure(id: number): void {
    this.redrawn.add(id);
  }

  /** A page frame. `moving` lists the figures that animate in it. */
  page(moving: readonly number[]): void {
    this.pageFrames++;
    this.keep(moving);
    for (const id of this.redrawn) this.shown.set(id, (this.shown.get(id) ?? 0) + 1);
    this.redrawn.clear();
  }

  /**
   * A figure that appeared or left during the window says nothing about its rate, and a tab in
   * the background has no moving figures at all.
   */
  private keep(moving: readonly number[]): void {
    this.steady = this.steady.filter((id) => moving.includes(id));
  }

  /** Closes the window opened by the previous sample. `moving` lists the figures that animate. */
  sample(now: number, moving: readonly number[]): FrameReading {
    const seconds = Math.max(0.001, (now - this.since) / 1000);
    const page = Math.round(this.pageFrames / seconds);
    if (this.pageFrames && this.pageRates.push(page) > DISPLAY_SAMPLES) this.pageRates.shift();
    this.keep(moving);
    const rates = this.steady.map((id) => (this.shown.get(id) ?? 0) / seconds);
    const figures = rates.length ? Math.round(Math.min(...rates)) : null;
    const reachable = Math.min(FIGURE_RATE, Math.max(SLOWEST_DISPLAY, ...this.pageRates));
    const low = figures !== null && figures < reachable * SLOW_SHARE;
    this.slowRun = low ? this.slowRun + 1 : 0;
    this.shown.clear();
    this.steady = moving;
    this.pageFrames = 0;
    this.since = now;
    return { figures, page, slow: this.slowRun >= SLOW_SAMPLES };
  }
}
