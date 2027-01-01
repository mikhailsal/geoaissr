import type { AvatarAppearance } from './avatar.ts';
import type { PARTICIPANT_COLOR_IDS } from './colors.ts';

export interface PlayerView {
  avatar?: AvatarAppearance;
  wins6h: number;
  id: string;
  name: string;
  color: (typeof PARTICIPANT_COLOR_IDS)[number];
  /** Original profile choice when a temporary playing color resolves a collision. */
  preferredColor?: (typeof PARTICIPANT_COLOR_IDS)[number];
  isHost: boolean;
  connected: boolean;
  /** This lobby seat still has the previous match open. */
  viewingFinal?: true;
  isSpectator: boolean;
  mapsError?: string;
  panoLoaded: boolean;
  hasPin: boolean;
  confirmed: boolean;
  totalScore: number;
  answeredRounds: number;
  totalDistanceKm: number;
}
