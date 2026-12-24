import type { BotAccounting } from './bot-results.ts';
import type { RoundResultEntryView } from './protocol.ts';
import type { PinPointFeedback } from './guess-trail.ts';
import type { LatLng } from './score.ts';

export interface FinalEntryView {
  id: string;
  name: string;
  color: RoundResultEntryView['color'];
  isAi: boolean;
  isGhost?: true;
  rank: number;
  totalScore: number;
  answeredRounds: number;
  wins6h: number;
  perRound: {
    roundNumber: number;
    played: boolean;
    score: number | null;
    distanceKm: number | null;
  }[];
}

export type FinalRoundEntryView = Pick<
  RoundResultEntryView,
  | 'id'
  | 'name'
  | 'color'
  | 'isAi'
  | 'isGhost'
  | 'ghost'
  | 'rank'
  | 'lat'
  | 'lng'
  | 'previous'
  | 'distanceKm'
  | 'roundScore'
  | 'correctCountry'
  | 'countryBonusPoints'
  | 'wins6h'
> &
  BotAccounting & { guessTrail?: LatLng[]; pinFeedback?: PinPointFeedback };

export interface FinalBotCardMessage {
  type: 'final_bot_card';
  seq: number;
  entry: RoundResultEntryView | null;
}
