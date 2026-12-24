import { SvelteMap } from 'svelte/reactivity';
import type { ReaderProps } from './journal-reader';

type Opening = Pick<ReaderProps, 'roundNumber' | 'initialId' | 'opener' | 'fallback'> & {
  source: 'matrix' | 'replay';
};

// Inspecting a cell never changes the round or the highlighted answer behind the reader.
export class ReplayInspection {
  selectedId = $state<string | null>(null);
  opening = $state.raw<Opening | null>(null);

  constructor(readonly titleId: string) {}

  answerId(id: string): string {
    return `${this.titleId}-answer-${id}`;
  }

  inspectCell = (opener: HTMLButtonElement, roundNumber: number, id: string): void => {
    this.opening = this.open('matrix', roundNumber, id, opener);
  };

  selectEntry(
    roundNumber: number,
    entry: { id: string; isAi: boolean },
    opener: HTMLButtonElement | null,
  ): void {
    this.selectedId = entry.id;
    this.opening = entry.isAi ? this.open('replay', roundNumber, entry.id, opener) : null;
  }

  private open(
    source: Opening['source'],
    roundNumber: number,
    initialId: string,
    opener: HTMLElement | null,
  ): Opening {
    const answerId = this.answerId(initialId);
    return {
      source,
      roundNumber,
      initialId,
      opener,
      fallback: () => document.getElementById(answerId),
    };
  }

  close = (): void => {
    if (this.opening?.source === 'replay') this.selectedId = null;
    this.opening = null;
  };

  changeRound(): void {
    this.selectedId = null;
    this.opening = null;
  }

  // Follow the visible row order of the table the user opened, excluding absentees.
  bots<T extends { id: string; isAi: boolean }>(
    entries: readonly T[],
    matrix: readonly { id: string }[],
    replay: readonly { id: string }[],
  ): T[] {
    const rows = this.opening?.source === 'matrix' ? matrix : replay;
    const order = new SvelteMap(rows.map(({ id }, index) => [id, index]));
    return entries
      .filter((entry) => entry.isAi)
      .sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity));
  }
}
