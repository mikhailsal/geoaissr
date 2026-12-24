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
        'id' | 'name' | 'color' | 'roundScore' | 'distanceKm' | 'lat' | 'usedDraft' | 'explanation'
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

/** One cache per opening and round. A completion can only populate its own tab. */
export class JournalDetails {
  readonly #cards = new SvelteMap<string, CardEntry | null | undefined>();

  async request(
    bot: ReaderBot,
    round: number,
    load: ReaderProps['loadBotCard'],
    retry = false,
  ): Promise<void> {
    if (bot.kind !== 'live') return;
    const id = bot.entry.id;
    if (this.#cards.has(id) && !(retry && this.#cards.get(id) === null)) return;
    this.#cards.set(id, undefined);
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
    if (bot.kind === 'legacy') return { ...bot.entry, isAi: true, lng: null };
    const details = this.#cards.get(bot.entry.id);
    return details && { ...details, ...bot.entry };
  }
}
