import { SvelteMap } from 'svelte/reactivity';
import type { FinalRoundEntryView } from '$shared/final-results';
import type { RoundResultEntryView } from '$shared/protocol';
import type { LoadArchivedFrame } from './statistics';

export type CardEntry = Omit<RoundResultEntryView, 'totalScore' | 'rank' | 'wins6h' | 'thumbs'> &
  Partial<Pick<RoundResultEntryView, 'wins6h' | 'thumbs'>>;

export type ReaderBot =
  | { kind: 'ready'; entry: CardEntry; recovered?: boolean }
  | { kind: 'live'; entry: FinalRoundEntryView }
  | {
      kind: 'legacy';
      entry: Pick<
        CardEntry,
        | 'id'
        | 'name'
        | 'color'
        | 'roundScore'
        | 'distanceKm'
        | 'lat'
        | 'lng'
        | 'usedDraft'
        | 'explanation'
      >;
    };

export interface ReaderProps {
  roundNumber: number;
  country?: string;
  bots: readonly ReaderBot[];
  initialId: string;
  opener: HTMLElement | null;
  fallback: () => HTMLElement | null;
  onClose: () => void;
  loadBotCard?: (roundNumber: number, botId: string) => Promise<RoundResultEntryView | null>;
  loadArchivedFrame?: LoadArchivedFrame;
}

// Mirror the final-card burst in server/net/ws-actions.ts. Spend whole slots so that
// requests sent in separate milliseconds can still arrive in one server tick.
const BURST = 4;
const INTERVAL_MS = 500;

const browserClock = {
  now: () => performance.now(),
  after(ms: number, run: () => void) {
    const timer = globalThis.setTimeout(run, ms);
    return () => {
      globalThis.clearTimeout(timer);
    };
  },
};

export class JournalBudget {
  #next = 0;

  constructor(readonly clock = browserClock) {}

  /** Zero spends a slot now. A positive delay reserves nothing for a tab we may leave. */
  take(): number {
    const now = this.clock.now();
    const wait = this.#next - now - (BURST - 1) * INTERVAL_MS;
    if (wait > 0) return Math.ceil(wait);
    this.#next = Math.max(now, this.#next) + INTERVAL_MS;
    return 0;
  }
}

// Reopening the reader clears its cache, not the socket's request budget.
export const liveJournalBudget = new JournalBudget();

/** One cache per opening and round. A completion can only populate its own tab. */
export class JournalDetails {
  readonly #cards = new SvelteMap<string, CardEntry | null | undefined>();

  #waiting?: { id: string; cancel: () => void };

  constructor(private readonly budget = new JournalBudget()) {}

  cancelWait(): void {
    this.#waiting?.cancel();
    this.#waiting = undefined;
  }

  #wait(id: string, delay: number, retry: boolean): Promise<boolean> {
    return new Promise((resolve) => {
      const stop = this.budget.clock.after(delay, () => {
        this.#waiting = undefined;
        resolve(true);
      });
      this.#waiting = {
        id,
        cancel: () => {
          stop();
          if (retry) this.#cards.set(id, null);
          else this.#cards.delete(id);
          resolve(false);
        },
      };
    });
  }

  async request(
    bot: ReaderBot,
    round: number,
    load: ReaderProps['loadBotCard'],
    retry = false,
  ): Promise<void> {
    const id = bot.entry.id;
    if (bot.kind === 'live' && this.#waiting?.id === id) return;
    this.cancelWait();
    if (bot.kind !== 'live') return;
    const cached = this.#cards.has(id);
    if (cached && !(retry && this.#cards.get(id) === null)) return;
    this.#cards.set(id, undefined);
    let delay = this.budget.take();
    while (delay > 0) {
      if (!(await this.#wait(id, delay, cached))) return;
      delay = this.budget.take();
    }
    try {
      const card = await load?.(round, id);
      this.#cards.set(id, card?.id === id ? card : null);
    } catch {
      this.#cards.set(id, null);
    }
  }

  /** undefined: pending; null: failed. Keep live accounting fresher than the saved detail. */
  read(bot: ReaderBot): CardEntry | null | undefined {
    if (bot.kind === 'ready') return bot.entry;
    if (bot.kind === 'legacy') return { ...bot.entry, isAi: true };
    const details = this.#cards.get(bot.entry.id);
    return details && { ...details, ...bot.entry };
  }
}
