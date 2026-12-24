import type { AvatarAppearance } from './avatar.ts';
import {
  selectedCameraModes,
  type CameraMode,
  type CameraSelection,
  type PlayedCamera,
} from './camera.ts';
import type { ParticipantColorId } from './colors.ts';
import type { PinPointFeedback } from './guess-trail.ts';
import type { MapId } from './maps.ts';
import type { RegionId } from './region-ids.ts';
import type { LatLng } from './score.ts';
import type {
  ArchivedAnswer,
  CountryBonusSettings,
  MatchGoalResult,
  RoundGrowthSettings,
  StoredProfile,
} from './storage-schemas.ts';

export const statisticsViewerHeader = 'x-statistics-viewer';

// JSON escapes lone surrogates before URI encoding makes legacy IDs header-safe.
export function encodeStatisticsViewer(profileId: string): string {
  return encodeURIComponent(JSON.stringify(profileId));
}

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
  medianDistanceKm: number | null;
  mixups: { country: string; count: number }[];
}

export interface RoundComparison {
  rounds: number;
  ahead: number;
  behind: number;
  myAverage: number;
  theirAverage: number;
}

export interface OpponentComparison extends RoundComparison {
  /** all, people, bots, or the opaque id from the shared player directory. */
  opponentId: string;
  countries: (RoundComparison & { country: string })[];
}

export interface StatisticsMode extends CameraSelection {
  ghostMode?: true;
  map: MapId;
  region: RegionId;
  moveEnabled: boolean;
  nmpz?: true;
  blinkSeconds?: number;
}

/** Archives without a selection describe one mode through the original flags. */
export function statisticsCameraModes(mode: StatisticsMode): CameraMode[] {
  return selectedCameraModes({ ...mode, blink: mode.blinkSeconds !== undefined });
}

export function statisticsModeKey(mode: StatisticsMode): string {
  const cameras = statisticsCameraModes(mode);
  const prefix = `${mode.ghostMode ? 'ghost:' : ''}${mode.map}:${mode.region}:`;
  // Keep the original single-mode keys. Blink movement is independent of moveEnabled.
  const duration = mode.blinkSeconds ?? 'unknown';
  const blink = mode.blinkNmpz
    ? `nmpz:${duration}`
    : mode.blinkMoveEnabled === false
      ? `stationary:${duration}`
      : String(duration);
  if (cameras.length === 1) {
    const camera = cameras[0];
    if (camera === 'blink') return prefix + blink;
    if (camera === 'nmpz') return prefix + camera;
    return prefix + String(camera === 'moving');
  }
  const order = mode.cameraShuffle ? 'shuffle' : 'cycle';
  const settings = cameras.includes('blink') ? `:${blink}` : '';
  return `${prefix}${order}:${cameras.join(',')}${settings}`;
}

export interface ModeStatistics extends StatisticsMetrics, StatisticsMode {
  games: number;
}

export interface StatisticsMatch extends StatisticsMode, MatchGoalResult {
  /** Overview only. Same scoring and sample rules as the full statistics. */
  metrics?: StatisticsMetrics;
  /** The viewer's seat in this match, even when filtering by another player. */
  viewer?: { id: string; rank: number };
  id: string;
  endedAt: string;
  plannedRounds: number;
  playedRounds: number;
  /** The match's round growth; absent when its rounds did not grow. */
  roundGrowth?: RoundGrowthSettings;
  /** Classic total including growth, even after elimination in damage mode. */
  score: number;
  rank: number;
  participants: (Pick<StatisticsPlayer, 'id' | 'name' | 'isAi' | 'color'> & { isGhost?: true })[];
}

export interface PinStatistics {
  rounds: number;
  pointRounds: number;
  averageDistanceChangeKm: number | null;
  averagePointsChange: number | null;
  pointsImproved: number;
}

export interface PinHighlight {
  matchId: string;
  roundNumber: number;
  country: string;
  pointsChange: number;
}

export interface PinComparison {
  /** JSON cannot carry bigint. Preserve exact totals as decimal strings. */
  totalChange: string;
  firstWins: number;
  ties: number;
  best?: PinHighlight;
  worst?: PinHighlight;
}

export interface AnswerAccuracy {
  answered: number;
  distances: number;
  medianDistanceKm: number | null;
  scored: number;
  averageBaseScore: number | null;
}

export interface WinTableRow {
  /** The viewer, independent of the selected player. */
  isSelf?: true;
  name: string;
  isAi: boolean;
  wins: number;
  games: number;
}

export type StatisticsFilter = NonNullable<StoredProfile['statisticsFilter']>;
export type StatisticsUpdate =
  { filter: StatisticsFilter } | { matchId: string; excluded: boolean };

export interface StatisticsOverview {
  /** Viewer only. Older servers and compatibility snapshots omit these fields. */
  filter?: StatisticsFilter;
  hasHistory?: boolean;
  /** All exclusions, independent of filter, selected player and page. */
  excludedMatches?: StatisticsMatch[];
  /** All completed competitive matches shared with the viewer, independent of selection and page. */
  winTable?: WinTableRow[];
  /** Alternate standings. WithOthers requires a human participant besides the viewer. */
  winBreakdown?: {
    characters: WinTableRow[];
    charactersWithOthers: WinTableRow[];
    modelsWithOthers: WinTableRow[];
  };
  players: StatisticsPlayer[];
  selectedPlayer: StatisticsPlayer;
  /** Current lobby appearance. Historical match records do not contain wardrobe snapshots. */
  selectedAvatar?: AvatarAppearance;
  metrics: StatisticsMetrics;
  incompleteHistory?: boolean;
  accuracy: AnswerAccuracy;
  pinChanges?: PinStatistics;
  pinComparison?: PinComparison;
  comparisons?: OpponentComparison[];
  /** Some counted rounds grew (`roundGrowth*` settings); the scores above leave that growth out. */
  roundGrowthExcluded: boolean;
  countries: CountryStatistics[];
  modes: ModeStatistics[];
  matches: StatisticsMatch[];
  nextOffset: number | null;
}

export type StatisticsAnswer = Omit<ArchivedAnswer, 'privateGuessTrail' | 'privatePinFeedback'> & {
  pinFeedback?: PinPointFeedback;
  guessTrail?: LatLng[];
};

export interface StatisticsRound {
  roundNumber: number;
  camera?: PlayedCamera;
  targetLat: number;
  targetLng: number;
  countryNameRu: string;
  answers: StatisticsAnswer[];
  hasArchivedAnswers: boolean;
  missingScoreIds?: string[];
}

export interface StatisticsMatchDetail extends StatisticsMatch {
  /** Missing in archives from before the country scoring rule was recorded. */
  countryBonus?: CountryBonusSettings;
  participants: (StatisticsMatch['participants'][number] & {
    rank: number;
    totalScore: number;
    answeredRounds: number;
    totalDistanceKm: number;
  })[];
  humanVsAi: { visible: boolean; humansTotal: number; aiTotal: number };
  winnerAvatar?: AvatarAppearance;
  rounds: StatisticsRound[];
}
