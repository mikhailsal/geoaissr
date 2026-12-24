import type { Opening } from '../../shared/dejavu.ts';
import type { DejavuMatch, Revisit } from './dejavu-match.ts';
import type { PrivateOpening, PrivateUnexposed, ViewRendered } from '../../shared/opening-view.ts';
import type { CameraMode } from '../../shared/camera.ts';
import type { TileAccess } from '../images/street-view-tiles.ts';
import type {
  BotTurnThumbView,
  ClientViewState,
  ConfirmedReaders,
  HarnessCatalogEntry,
  LobbySettingsPatch,
  QuotaSummaryView,
  RoundResultEntryView,
  TunnelStatusView,
} from '../../shared/protocol.ts';
import type { PinPointFeedback } from '../../shared/guess-trail.ts';
import type { AvatarAppearance } from '../../shared/avatar.ts';
import type { RoundCompletion } from '../../shared/round-timing.ts';
import type { LatLng } from '../../shared/score.ts';
import type { BotAccounting } from '../../shared/bot-results.ts';
import type {
  CurrentGuess,
  FindingState,
  JournalStep,
  JournalStepPatch,
  Shift,
} from '../../shared/bot-journal.ts';
import type { GuessConfidence } from '../../shared/detective-tools.ts';
import type { MapId } from '../../shared/maps.ts';
import type { FrameSize, NmpzFrameView } from '../../shared/nmpz.ts';
import type { PlayStyle } from '../../shared/play-style.ts';
import type { ReplayFrame } from '../../shared/replay-frame.ts';
import type {
  BotRoundTelemetry,
  BotSlotConfig,
  MatchRecord,
  RegionId,
  SettingsFile,
} from '../../shared/storage-schemas.ts';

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
export interface RoundTarget {
  opening?: Opening;
  nmpzFrame?: NmpzFrameView & { jpeg: Buffer; replay?: ReplayFrame; tiles?: TileAccess | null };
  panoId: string;
  lat: number;
  lng: number;
  countryId: string;
  countryNameRu: string;
  map: MapId;
  region: RegionId;
  fakeSceneIndex: number;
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
export interface BotRoundState extends BotAccounting {
  guessFinalized?: boolean;
  /** The style this bot really plays in this round, after the fallback rules. */
  playStyle?: PlayStyle;
  /** Detective on agy: the brain's file guard left no record (see `bot_isolation_unconfirmed`). */
  isolationUnconfirmed?: true;
  slotId: string;
  name: string;
  color: BotSlotConfig['color'];
  harness: BotSlotConfig['harness'];
  model: string;
  moveLimit: number;
  turnsUsed: number;
  status: 'thinking' | 'done' | 'aborted';
  abortReason?: string;
  terminationReason: string;
  diagnosticsTail?: string;
  firstGuessAt: number | null;
  lastGuessAt: number | null;
  guess: BotGuessData | null;
  thumbs: BotTurnThumbView[];
  /** Step-by-step journal, built from thumbs, checkpoints and `bot_finding` events. */
  journal?: JournalStep[];
  startedAt: number | null;
  finishedAt: number | null;
}
export interface ActiveRoundState {
  roundNumber: number;
  startedLoadingAt: number;
  startImagesReady: boolean;
  startImagesReadyAt: number | null;
  countdownStartsAt: number | null;
  prepError?: string;
  target: RoundTarget | null;
  roundStartedAt: number | null;
  blinkEndsAt?: number;
  roundDeadlineAt: number | null;
  endsAt: number | null;
  endMatchAfterScoring?: boolean;
  allHumansConfirmedAt: number | null;
  humanGuesses: Record<string, HumanGuessState>;
  bots: Record<string, BotRoundState>;
}

export interface RoundResultsState {
  completion: RoundCompletion;
  autoAdvance?: boolean;
  pausedForInactivity?: boolean;
  awaitingPlayers?: boolean;
  /** Humans who pressed «Готов» on this results screen. */
  readyIds: string[];
  roundNumber: number;
  target: RoundTarget;
  entries: RoundResultEntryView[];
  humanVsAi: {
    visible: boolean;
    humansRound: number;
    aiRound: number;
    humansTotal: number;
    aiTotal: number;
  };
}

export interface RoundArchiveRecord {
  privateOpening?: PrivateOpening;
  privateUnexposed?: PrivateUnexposed;
  gen?: number;
  roundNumber: number;
  target: RoundTarget;
  humanWaitMs: number | null;
  entriesByParticipant: Record<string, RoundResultEntryView>;
  /** Private by seat, never part of the public round result entries. */
  humanGuessTrails?: Record<string, LatLng[]>;
  humanPinFeedback?: Record<string, PinPointFeedback>;
  botTelemetry: BotRoundTelemetry[];
  humansMeanScore: number;
  aiMeanScore: number;
}

export interface RoomState {
  dejavuCount?: number;
  dejavu?: DejavuMatch;
  stopReason?: string;
  /** Seats locked at launch, including bots. Later arrivals only play for points. */
  damageIds?: string[];
  /** Explicit leaves only. A leave on results follows that round's attacks. */
  damageForfeits?: Record<string, { roundNumber: number; after?: boolean }>;
  cameraSchedule?: readonly CameraMode[];
  lobbyReadyIds?: string[];
  wins6h: { byProfileId: Record<string, number>; byBotId: Record<string, number> };
  matchId: string;
  gen: number;
  matchStartedAt: string | null;
  phase: ClientViewState['phase'];
  fakeMode: boolean;
  settings: SettingsFile;
  settingsNotice?: string;
  quotaWarning?: string;
  matchWriteError?: string;
  winsWarning?: string;
  quotaSummary: QuotaSummaryView;
  tunnel: TunnelStatusView;
  availableHarnesses: HarnessCatalogEntry[];
  players: Record<string, PlayerState>;
  playerOrder: string[];
  usedCountryIds: string[];
  roundNumber: number;
  loadingOrActive: ActiveRoundState | null;
  results: RoundResultsState | null;
  /** Retained while at least one player still views the previous match from the lobby. */
  previousFinal?: FinalMatchState;
  playedRounds: RoundArchiveRecord[];
  humanVsAiTotal: { humans: number; ai: number };
  /** Test seam: overrides the shared round intro and countdown lengths (default: shared constants). */
  timing?: { roundIntroMs: number; countdownMs: number };
}

export type FinalMatchState = Pick<
  RoomState,
  | 'gen'
  | 'settings'
  | 'cameraSchedule'
  | 'stopReason'
  | 'damageIds'
  | 'damageForfeits'
  | 'players'
  | 'playerOrder'
  | 'roundNumber'
  | 'playedRounds'
  | 'humanVsAiTotal'
>;

export type EngineEvent =
  | {
      type: 'player_join';
      viewport?: FrameSize;
      avatar?: AvatarAppearance;
      profileId?: string;
      playerId: string;
      secret: string;
      name: string;
      color: BotSlotConfig['color'];
      isHost: boolean;
    }
  | {
      type: 'player_reconnect';
      viewport?: FrameSize;
      playerId: string;
      isHost: boolean;
      profileId?: string;
      avatar?: AvatarAppearance;
    }
  | {
      type: 'player_reclaim_nick';
      profileId?: string;
      playerId: string;
      oldPlayerId: string;
      newSecret: string;
      isHost?: boolean;
    }
  | { type: 'player_disconnect'; playerId: string; explicitLeave?: boolean }
  | { type: 'expire_disconnected_guest'; playerId: string }
  | { type: 'release_guest_seat'; playerId: string; targetPlayerId: string }
  | {
      type: 'update_profile';
      playerId: string;
      nick: string;
      color: BotSlotConfig['color'];
      avatar?: AvatarAppearance;
      profileId?: string;
      persisted?: boolean;
    }
  | { type: 'reset_bot_wins'; playerId: string; botId: string }
  | {
      type: 'client_error';
      playerId: string;
      source: 'maps_js' | 'pano' | 'map';
      code: string;
      message: string;
    }
  | {
      type: 'update_lobby';
      playerId: string;
      patch: LobbySettingsPatch;
    }
  | { type: 'add_bot'; playerId: string }
  | { type: 'copy_bot'; playerId: string; botId: string }
  | { type: 'remove_bot'; playerId: string; botId: string }
  | { type: 'update_bot'; playerId: string; botId: string; patch: Record<string, unknown> }
  | {
      type: 'apply_bot_preset';
      playerId: string;
      botId: string;
      preset: 'novice' | 'amateur' | 'master';
    }
  | {
      type: 'update_bot_vision_check';
      botId: string;
      check: NonNullable<BotSlotConfig['lastVisionCheck']>;
    }
  | { type: 'confirm_quota_reset'; playerId: string }
  | { type: 'quota_updated'; quotaSummary: QuotaSummaryView; quotaWarning?: string }
  | { type: 'tunnel_updated'; tunnel: TunnelStatusView }
  | { type: 'player_viewport'; playerId: string; viewport: FrameSize }
  | { type: 'lobby_ready'; playerId: string; gen: number }
  | {
      type: 'start_match';
      playerId: string;
      confirmedReaders?: ConfirmedReaders;
      legacyLobby?: true;
    }
  | {
      type: 'round_prepared';
      matchId: string;
      gen: number;
      roundNumber: number;
      target: RoundTarget;
    }
  | { type: 'revisit_unavailable'; matchId: string; gen: number; roundNumber: number }
  | { type: 'round_prep_failed'; matchId: string; gen: number; roundNumber: number; reason: string }
  | { type: 'retry_round'; playerId: string; gen: number }
  | (ViewRendered & { playerId: string })
  | { type: 'pano_loaded'; playerId: string; roundNumber: number }
  | { type: 'pano_load_timeout'; matchId: string; gen: number }
  | { type: 'countdown_done'; matchId: string; gen: number }
  | { type: 'set_pin'; playerId: string; roundNumber: number; lat: number; lng: number }
  | { type: 'submit_guess'; playerId: string; roundNumber: number; lat: number; lng: number }
  | {
      type: 'bot_turns_updated';
      matchId: string;
      gen: number;
      roundNumber: number;
      botId: string;
      turnsUsed: number;
    }
  | {
      type: 'bot_thumb_added';
      matchId: string;
      gen: number;
      roundNumber: number;
      botId: string;
      thumb: BotTurnThumbView;
    }
  | {
      /** Attaches a finding (or its absence) to the step with index `turn`. */
      type: 'bot_finding';
      matchId: string;
      gen: number;
      roundNumber: number;
      botId: string;
      turn: number;
      finding?: string;
      findingState: Extract<FindingState, 'recorded' | 'missing'>;
      pointMissing?: true;
      shifts?: Shift[];
      currentGuess?: CurrentGuess;
    }
  | {
      /** Detective: opens the journal step `turn` or sets fields on it. */
      type: 'bot_step_patched';
      matchId: string;
      gen: number;
      roundNumber: number;
      botId: string;
      turn: number;
      patch: JournalStepPatch;
    }
  | {
      type: 'bot_guess_recorded';
      matchId: string;
      gen: number;
      roundNumber: number;
      botId: string;
      guess: BotGuessData;
      finalized?: boolean;
    }
  | {
      type: 'bot_accounting';
      matchId: string;
      gen: number;
      roundNumber: number;
      botId: string;
      accounting: BotAccounting;
    }
  | {
      /**
       * Detective on agy: the brain called the game's tools, but its file guard left no record, so
       * nothing proves the brain could not open the eyes' frames.
       */
      type: 'bot_isolation_unconfirmed';
      matchId: string;
      gen: number;
      roundNumber: number;
      botId: string;
    }
  | {
      type: 'bot_finished';
      matchId: string;
      gen: number;
      roundNumber: number;
      botId: string;
      aborted: boolean;
      reason: string;
      diagnosticsTail?: string;
    }
  | {
      type: 'deadline_tick';
      matchId: string;
      gen: number;
      kind: 'round' | 'wait' | 'bot_budget' | 'results';
      botId?: string;
    }
  | {
      type: 'next_round' | 'ready_next';
      playerId: string;
      roundNumber: number;
      force?: boolean;
      matchId?: string;
    }
  | { type: 'end_match'; playerId: string }
  | { type: 'play_again'; playerId: string; gen: number }
  | { type: 'bot_wins_reset_result'; botId: string; at: string; ok: boolean }
  | { type: 'match_write_result'; ok: true; record: MatchRecord }
  | { type: 'match_write_result'; ok: false; finalGen: number; error: string };

export type { Revisit };
export class RevisitUnavailable extends Error {}

export interface PrepareRoundRequest {
  revisit?: Revisit;
  matchId: string;
  gen: number;
  roundNumber: number;
  map: MapId;
  region: RegionId;
  excludeCountryIds: string[];
  withBots: boolean;
  nmpzSize?: FrameSize;
  nmpzDisplaySize?: FrameSize;
  nmpzViewers?: string[];
  manualRetry?: boolean;
}

export type EngineEffect =
  | { type: 'save_settings'; settings: SettingsFile }
  | { type: 'persist_bot_wins_reset'; botId: string; at: string }
  | { type: 'confirm_quota_reset' }
  | ({ type: 'prepare_round' } & PrepareRoundRequest)
  | { type: 'schedule_pano_timeout'; matchId: string; gen: number; atMs: number }
  | { type: 'schedule_guest_seat_expiry'; playerId: string; atMs: number }
  | { type: 'cancel_guest_seat_expiry'; playerId: string }
  | { type: 'schedule_countdown'; matchId: string; gen: number; atMs: number }
  | {
      type: 'start_bot_processes';
      matchId: string;
      gen: number;
      roundNumber: number;
      bots: BotSlotConfig[];
      moveEnabled: boolean;
    }
  | { type: 'release_bot_observe'; matchId: string; gen: number; roundNumber: number }
  /** The engine moved the round end earlier (all humans confirmed); bots see the new deadline. */
  | {
      type: 'set_bot_round_deadline';
      matchId: string;
      gen: number;
      roundNumber: number;
      atMs: number;
    }
  | {
      type: 'schedule_deadline';
      matchId: string;
      gen: number;
      kind: 'round' | 'wait' | 'bot_budget';
      atMs: number;
      botId?: string;
    }
  | { type: 'schedule_results_advance'; matchId: string; gen: number }
  | { type: 'stop_bot_process'; matchId: string; gen: number; botId: string; reason: string }
  | { type: 'stop_all_bots'; reason: string }
  | { type: 'clear_round_images' }
  | { type: 'clear_thumbs' }
  | { type: 'append_match_record'; match: RoomState; endedAt: number }
  | {
      type: 'log_round_end';
      roundNumber: number;
      totalRounds: number;
      target: Omit<RoundTarget, 'nmpzFrame'>;
      answeredNames: string[];
      abortedBots: Array<{ name: string; reason: string }>;
    };

export interface ReduceOutput {
  state: RoomState;
  effects: EngineEffect[];
  ack?: 'ok' | 'round_over' | 'already_confirmed' | 'not_in_round' | 'invalid' | 'forbidden';
}

export { createInitialRoomState } from './initial.ts';
