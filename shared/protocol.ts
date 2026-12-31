import type { GhostView, GhostAnswer } from './ghost.ts';
export type { GhostSeat, GhostChoice, GhostAnswer } from './ghost.ts';
import {
  mapLoadedMessageSchema,
  clientErrorMessageSchema as clientErrorBaseSchema,
} from './client-map-messages.ts';
export { mapLoadedMessageSchema };
import type { QuotaSummaryView } from './quota-view.ts';
export type { QuotaMetricView, QuotaSummaryView } from './quota-view.ts';
import type { Opening, Previous } from './dejavu.ts';
import type { CameraSelection as CameraOptions } from './camera.ts';
import type { RoundBlockView } from './round-pacing.ts';
import { z } from 'zod';
import { panoLoadedMessageSchema, viewRenderedMessageSchema } from './opening-view.ts';
export { panoLoadedMessageSchema, viewRenderedMessageSchema };
import { telemetryMessageSchema } from './telemetry.ts';
import { updateAudioPreferencesMessageSchema } from './audio-preferences.ts';
import type { AvatarGesture, AvatarAppearance } from './avatar.ts';
import {
  type DiagnosticsResponse,
  type ProfileLoginError,
  acceptDiagnosticsMessageSchema,
  helloMessageSchema,
  joinMessageSchema,
  profileLoginMessageSchema,
  updateProfileMessageSchema,
  releaseGuestSeatMessageSchema,
  avatarGestureMessageSchema,
  avatarSpinMessageSchema,
  avatarTurnMessageSchema,
} from './profile-messages.ts';
import {
  addBotMessageSchema,
  applyBotPresetMessageSchema,
  checkBotVisionMessageSchema,
  copyBotMessageSchema,
  removeBotMessageSchema,
  resetBotWinsMessageSchema,
  updateBotMessageSchema,
} from './bot-messages.ts';
import { DIFFICULTY_PRESETS } from './bot-tools.ts';
import {
  getFinalBotCardMessageSchema,
  leaveFinalMessageSchema,
  legacyReadyLobbyMessageSchema,
  lobbyReadyMessageSchema,
  nextRoundMessageSchema,
  startMatchMessageSchema,
} from './ready-messages.ts';
import type { PARTICIPANT_COLOR_IDS } from './colors.ts';
import type { PlayStyle } from './play-style.ts';
import type { BotAccounting, BotReasoning, BotTurnThumbView } from './bot-results.ts';
import type { BotJournal } from './bot-journal.ts';
export type { BotTurnThumbView } from './bot-results.ts';
import {
  type MatchGoalSettings,
  type MatchGoalResult,
  type StoredProfile,
  HARNESS_IDS,
  type CountryBonusSettings,
  type RoundGrowthSettings,
  botSlotConfigSchema,
  type BotSlotConfig,
  type RegionId,
} from './storage-schemas.ts';
import { nmpzViewportSchema, type NmpzFrameView } from './nmpz.ts';
import type { HarnessCatalogEntry } from './harness-catalog.ts';
export type { ApiModelInfo, HarnessCatalogEntry } from './harness-catalog.ts';
import type { MapId } from './maps.ts';
import {
  updateLobbyMessageSchema,
  addGhostMessageSchema,
  removeGhostMessageSchema,
} from './lobby-messages.ts';
export * from './lobby-messages.ts';
import type { RoundCompletion } from './round-timing.ts';
import type { PinPointFeedback } from './guess-trail.ts';
import type { StatisticsRound } from './statistics.ts';
import type { FinalBotCardMessage, FinalEntryView, FinalRoundEntryView } from './final-results.ts';
export type { FinalEntryView } from './final-results.ts';
export { DIFFICULTY_PRESETS, HARNESS_IDS, botSlotConfigSchema };
export {
  helloMessageSchema,
  joinMessageSchema,
  profileLoginMessageSchema,
  updateProfileMessageSchema,
  releaseGuestSeatMessageSchema,
};
export { MAX_NICK_LEN } from './profile-messages.ts';
export * from './bot-messages.ts';
export { ROUND_INTRO_MS, COUNTDOWN_MS, PANO_LOAD_TIMEOUT_MS } from './round-timing.ts';
export const MAX_WS_MESSAGE_BYTES = 16 * 1024;

export * from './participant-limits.ts';
export const MAX_WS_CONNECTIONS = 32;
export const MAX_PENDING_AUTH_CONNECTIONS = 8;
export const UNAUTH_TIMEOUT_MS = 5_000;
/** Lobby seats held for a briefly disconnected guest are never retained indefinitely. */
export const DISCONNECTED_GUEST_GRACE_MS = 10 * 60 * 1_000;

export type { ConfirmedReaders } from './ready-messages.ts';

export type GamePhase = 'LOBBY' | 'ROUND_LOADING' | 'ROUND_ACTIVE' | 'ROUND_RESULTS' | 'FINAL';
export type AckResult =
  | 'ok'
  | 'round_over'
  | 'already_confirmed'
  | 'not_in_round'
  | 'invalid'
  | 'forbidden'
  | 'rate_limited';

export const pingMessageSchema = z.object({
  type: z.literal('ping'),
  clientNow: z.number().finite(),
  viewport: nmpzViewportSchema.optional(),
});

export const simpleSeqMessageSchema = z.object({
  type: z.enum(['confirm_quota_reset', 'end_match']),
  seq: z.number().int().nonnegative(),
});

export const clientErrorMessageSchema = clientErrorBaseSchema.extend({
  gen: z.number().int().nonnegative().optional(),
});

export const setPinMessageSchema = z.object({
  type: z.literal('set_pin'),
  seq: z.number().int().nonnegative(),
  roundNumber: z.number().int().positive(),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite(),
});

export const submitGuessMessageSchema = z.object({
  type: z.literal('submit_guess'),
  seq: z.number().int().nonnegative(),
  roundNumber: z.number().int().positive(),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite(),
});

export const retryRoundMessageSchema = z.object({
  type: z.literal('retry_round'),
  seq: z.number().int().nonnegative(),
  gen: z.number().int().nonnegative(),
});

const roundPinsSentMessageSchema = z.object({
  type: z.literal('round_pins_sent'),
  seq: z.number().int().nonnegative(),
  gen: z.number().int().nonnegative(),
});

export const clientMessageSchema = z.discriminatedUnion('type', [
  helloMessageSchema,
  acceptDiagnosticsMessageSchema,
  profileLoginMessageSchema,
  joinMessageSchema,
  updateProfileMessageSchema,
  avatarGestureMessageSchema,
  avatarSpinMessageSchema,
  avatarTurnMessageSchema,
  releaseGuestSeatMessageSchema,
  updateAudioPreferencesMessageSchema,
  resetBotWinsMessageSchema,
  pingMessageSchema,
  updateLobbyMessageSchema,
  addGhostMessageSchema,
  removeGhostMessageSchema,
  addBotMessageSchema,
  copyBotMessageSchema,
  removeBotMessageSchema,
  updateBotMessageSchema,
  applyBotPresetMessageSchema,
  checkBotVisionMessageSchema,
  simpleSeqMessageSchema,
  startMatchMessageSchema,
  lobbyReadyMessageSchema,
  panoLoadedMessageSchema,
  z.object({
    type: z.literal('reserve_locked_pano'),
    seq: z.number().int().nonnegative(),
    matchId: z.string().min(1).max(64),
    gen: z.number().int().nonnegative(),
    roundNumber: z.number().int().positive(),
    viewerId: z.string().min(1).max(128),
    mountId: z.string().regex(/^[0-9a-f]{32}$/),
  }),
  viewRenderedMessageSchema,
  mapLoadedMessageSchema,
  clientErrorMessageSchema,
  telemetryMessageSchema,
  setPinMessageSchema,
  submitGuessMessageSchema,
  nextRoundMessageSchema,
  leaveFinalMessageSchema,
  legacyReadyLobbyMessageSchema,
  getFinalBotCardMessageSchema,
  retryRoundMessageSchema,
  roundPinsSentMessageSchema,
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

export interface LobbySummary extends MatchGoalSettings {
  humans: string[];
  aiCount: number;
  disconnected: string[];
  phase: GamePhase;
  roundNumber: number;
  totalRounds: number;
  usedColors: (typeof PARTICIPANT_COLOR_IDS)[number][];
}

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

export interface BotRoundProgressView {
  wins6h: number;
  id: string;
  name: string;
  color: (typeof PARTICIPANT_COLOR_IDS)[number];
  turnsUsed: number;
  moveLimit: number;
  status: 'thinking' | 'done' | 'aborted';
  /**
   * The bot's final answer is in while its process is still closing. The answer is what starts a
   * round push, so the sound and the «ответил» tag follow it and not the process exit.
   */
  answered?: true;
  abortReason?: string;
  /** The style the bot really plays this round; absent means Intuit. */
  playStyle?: PlayStyle;
}

export interface RoundResultEntryView extends BotReasoning, BotAccounting {
  previous?: Previous;
  journal?: BotJournal;
  usedDraft?: boolean;
  wins6h: number;
  id: string;
  name: string;
  color: (typeof PARTICIPANT_COLOR_IDS)[number];
  isGhost?: true;
  ghost?: GhostAnswer;
  isAi: boolean;
  rank: number;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
  roundScore: number;
  /** Country verdict for the final pin, independent of whether it earned bonus points. */
  correctCountry?: boolean;
  countryBonusPoints?: number;
  /** Points the round's growth added (`roundGrowth*` settings); absent when it added none. */
  growthPoints?: number;
  totalScore: number;
  explanation?: string;
  quip?: string;
  turnsUsed?: number;
  elapsedMs?: number;
  terminationReason?: string;
  diagnosticsTail?: string;
  thumbs: BotTurnThumbView[];
}

export interface TunnelStatusView {
  mode: 'tunnel' | 'local' | 'public_url';
  status: 'checking' | 'ready' | 'error' | 'local';
  inviteUrl: string | null;
  errorReason?: string;
  changedSinceStart: boolean;
}

export type BotSlotLobbyView = BotSlotConfig & {
  wins6h: number;
  /** Saved choice when the playing color is a temporary substitute. */
  preferredColor?: BotSlotConfig['color'];
};

type RoundCameraView = { nmpzFrame?: NmpzFrameView; panoId?: string; fakeSceneIndex?: number };
export type DamageSeat = Omit<NonNullable<MatchGoalResult['damage']>[number], 'rank' | 'score'>;
type ScoringRules = CountryBonusSettings & RoundGrowthSettings & MatchGoalSettings;
export interface ClientViewState extends CameraOptions, ScoringRules, GhostView {
  dejavuCount?: number;
  goalReached?: boolean;
  damage?: DamageSeat[];
  matchId: string;
  gen: number;
  phase: GamePhase;
  viewerId: string;
  viewerIsHost: boolean;
  viewerIsSpectator: boolean;
  viewerSpectatesUntilMatchEnd?: boolean;
  hostConnected: boolean;
  fakeMode: boolean;
  roundNumber: number;
  totalRounds: number;
  roundDurationSec: number;
  moveEnabled: boolean;
  nmpz?: boolean;
  blinkSeconds?: number;
  map: MapId;
  region: RegionId;
  aiWaitWindowSec: number;
  showMatchStandings: boolean;
  pauseEveryRounds: number;
  lobbyReadyIds?: string[];
  lobbyCancellation?: number;
  /** This viewer deliberately cancelled and has not confirmed again. */
  lobbyCancelled?: true;
  pushEnabled: boolean;
  pushSeconds: number;
  allowBotPush: boolean;
  startBlockedReasons: string[];
  settingsNotice?: string;
  quotaWarning?: string;
  matchWriteError?: string;
  winsWarning?: string;
  tunnel: TunnelStatusView;
  quota: QuotaSummaryView;
  players: PlayerView[];
  bots: BotSlotLobbyView[];
  availableHarnesses: HarnessCatalogEntry[];
  loading?: RoundCameraView & {
    opening?: Opening;
    waitingFor: string[];
    /** Server timestamp at which round loading began. */
    startedLoadingAt: number;
    /** Server timestamp at which the countdown begins, which can be in the future. */
    countdownStartsAt: number | null;
    countdownSeconds: number | null;
    prepError?: string;
  };
  active?: RoundCameraView & {
    opening?: Opening;
    blinkEndsAt?: number;
    ghostPushAt?: number;
    endsAt: number;
    allHumansConfirmed: boolean;
    myPin: { lat: number; lng: number } | null;
    myConfirmed: boolean;
    confirmedCount: number;
    playingHumanCount: number;
    botProgress: BotRoundProgressView[];
  };
  results?: {
    completion?: RoundCompletion;
    myPinFeedback?: PinPointFeedback;
    autoAdvance?: boolean;
    pausedForInactivity?: boolean;
    awaitingPlayers?: boolean;
    block?: RoundBlockView;
    /** Humans who pressed «Готов» on this results screen. */
    readyIds?: string[];
    targetLat: number;
    targetLng: number;
    countryNameRu: string;
    entries: RoundResultEntryView[];
    matchStandings?: {
      isGhost?: true;
      id: string;
      name: string;
      rank: number;
      totalScore: number;
      contestScore?: number;
    }[];
    humanVsAi: {
      visible: boolean;
      humansRound: number;
      aiRound: number;
      humansTotal: number;
      aiTotal: number;
    };
  };
  final?: MatchGoalResult & {
    playedRounds: number;
    plannedRounds: number;
    rounds: Array<
      Omit<StatisticsRound, 'answers' | 'hasArchivedAnswers'> & { entries: FinalRoundEntryView[] }
    >;
    standings: FinalEntryView[];
    humanVsAi: { visible: boolean; humansTotal: number; aiTotal: number };
  };
}

export interface ProfileLoginOk {
  type: 'profile_login_ok';
  serverNow: number;
  profile: StoredProfile;
  playerId: string;
  playerSecret: string;
  resumedSeat: boolean;
  browserMapsKey: string | null;
  fakeMode: boolean;
  lobbySummary: LobbySummary;
}
export type { ProfileLoginError } from './profile-messages.ts';
export type ServerMessage =
  | DiagnosticsResponse
  | ProfileLoginOk
  | ProfileLoginError
  | { type: 'round_closing'; gen: number }
  | { type: 'avatar_turn'; serverNow: number; participantId: string; yaw: number }
  | { type: 'avatar_gesture'; serverNow: number; participantId: string; gesture: AvatarGesture }
  | {
      type: 'hello_ok';
      profile?: StoredProfile;
      serverNow: number;
      role: 'host' | 'guest';
      browserMapsKey: string | null;
      fakeMode: boolean;
      restoredPlayerId?: string;
      restoredProfileId?: string;
      lobbySummary: LobbySummary | null;
    }
  | {
      type: 'hello_error';
      serverNow: number;
      code:
        | 'update_required'
        | 'invalid_token'
        | 'room_full'
        | 'replaced_by_new_tab'
        | 'unauth_timeout';
      message: string;
    }
  | {
      type: 'join_ok';
      profile: StoredProfile;
      serverNow: number;
      playerId: string;
      playerSecret: string;
    }
  | {
      type: 'join_error';
      serverNow: number;
      seq: number;
      code:
        | 'nick_taken'
        | 'color_taken'
        | 'room_full'
        | 'diagnostics_required'
        | 'bad_nick'
        | 'profile_token_required'
        | 'profile_store_unavailable';
      message: string;
      lobbySummary: LobbySummary | null;
    }
  | {
      type: 'pong';
      serverNow: number;
      clientNow: number;
    }
  | {
      type: 'ack';
      serverNow: number;
      seq: number;
      result: AckResult;
      message?: string;
      retryAfterMs?: number;
    }
  | {
      type: 'vision_check_result';
      serverNow: number;
      botId: string;
      passed: boolean;
      elapsedMs: number;
      message: string;
    }
  | {
      type: 'state';
      /** Present on the initiating connection's readiness update only. */
      lobbySeq?: number;
      serverNow: number;
      version: number;
      view: ClientViewState;
    }
  | FinalBotCardMessage;
