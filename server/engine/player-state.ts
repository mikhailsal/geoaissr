import type { GuessConfidence } from '../../shared/detective-tools.ts';
import type { LatLng } from '../../shared/score.ts';
import type { FrameSize } from '../../shared/nmpz.ts';
import type { AvatarAppearance } from '../../shared/avatar.ts';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';

export interface PlayerState {
  viewport?: FrameSize;
  avatar?: AvatarAppearance;
  profileId?: string;
  id: string;
  secret: string;
  name: string;
  color: BotSlotConfig['color'];
  /** Playing color preserved when the host ends a round before scoring. */
  finalColor?: BotSlotConfig['color'];
  isHost: boolean;
  connected: boolean;
  /** Epoch ms of the latest disconnect; only lobby guests are eligible for expiry. */
  disconnectedAt?: number;
  /** Keep earned results, but do not reserve a seat when the lobby reopens. */
  leftRoom?: boolean;
  /** Participant ID in the previous match, whose final screen this seat still sees. */
  finalViewerId?: string;
  isSpectator: boolean;
  mapsError?: string;
  /** Current camera request only; false identifies a map-only diagnostic. */
  panoramaFailed?: boolean;
  panoLoaded: boolean;
  totalScore: number;
  answeredRounds: number;
  totalDistanceKm: number;
}

export interface HumanGuessState {
  exposure?: { profileId: string; exposedAtMs: number };
  clockShortened?: boolean;
  pin: LatLng | null;
  /** Server time at which the currently selected coordinates last changed. */
  pinSince?: number;
  trail?: LatLng[];
  confirmed: boolean;
  confirmedAt: number | null;
}
export interface BotGuessData {
  lat: number;
  lng: number;
  /** Mirrors `summary`; kept so older result views keep reading it. */
  explanation: string;
  /** First-person summary from `final_guess`; absent on checkpoints. */
  summary?: string;
  quip?: string;
  /** Detective `final_guess` only: how sure the brain is and the clue that decided. */
  confidence?: GuessConfidence;
  clue?: string;
}
