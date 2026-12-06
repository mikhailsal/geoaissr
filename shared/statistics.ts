import type { ParticipantColorId } from './colors.ts';
import type { MapId } from './maps.ts';
import type { RegionId } from './region-ids.ts';
import type { ArchivedAnswer } from './storage-schemas.ts';

export interface StatisticsPlayer {
  id: string;
  name: string;
  isAi: boolean;
  color: ParticipantColorId;
  games: number;
}

export interface StatisticsMetrics {
  rounds: number;
  averageScore: number | null;
  averageDistanceKm: number | null;
  countryHits: number;
  countryAttempts: number;
}

export interface CountryStatistics extends StatisticsMetrics {
  country: string;
}

export interface ModeStatistics extends StatisticsMetrics {
  map: MapId;
  region: RegionId;
  moveEnabled: boolean;
  games: number;
}

export interface StatisticsMatch {
  id: string;
  endedAt: string;
  map: MapId;
  region: RegionId;
  moveEnabled: boolean;
  plannedRounds: number;
  playedRounds: number;
  score: number;
  rank: number;
  participants: Pick<StatisticsPlayer, 'id' | 'name' | 'isAi' | 'color'>[];
}

export interface StatisticsOverview {
  players: StatisticsPlayer[];
  selectedPlayer: StatisticsPlayer;
  metrics: StatisticsMetrics;
  countries: CountryStatistics[];
  modes: ModeStatistics[];
  matches: StatisticsMatch[];
  nextOffset: number | null;
}

export interface StatisticsRound {
  roundNumber: number;
  targetLat: number;
  targetLng: number;
  countryNameRu: string;
  answers: ArchivedAnswer[];
  hasArchivedAnswers: boolean;
  missingScoreIds?: string[];
}

export interface StatisticsMatchDetail extends StatisticsMatch {
  rounds: StatisticsRound[];
}
