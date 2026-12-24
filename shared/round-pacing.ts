import type { FinalRoundEntryView } from './final-results.ts';
import type { StatisticsRound } from './statistics.ts';

export const RESULTS_PREVIEW_MS = 5000;

export function blockSizeAtResults(pauseEveryRounds: number, roundNumber: number): number {
  return pauseEveryRounds > 1 && roundNumber % pauseEveryRounds === 0 ? pauseEveryRounds : 0;
}

export function autoAdvancesAtResults(pauseEveryRounds: number, roundNumber: number): boolean {
  return pauseEveryRounds !== 1 && !blockSizeAtResults(pauseEveryRounds, roundNumber);
}

export interface RoundBlockView {
  rounds: Array<
    Omit<StatisticsRound, 'answers' | 'hasArchivedAnswers'> & { entries: FinalRoundEntryView[] }
  >;
  standings?: Array<{
    id: string;
    name: string;
    isGhost?: true;
    blockRank: number;
    blockScore: number;
    overallRank: number;
    previousRank?: number;
  }>;
}
