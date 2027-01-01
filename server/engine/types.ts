import type { HumanGuessState, BotGuessData, PlayerState } from './player-state.ts';
export type { HumanGuessState, BotGuessData, PlayerState };
import type { GhostSeat } from '../../shared/ghost.ts';
import type { GhostConsent, GhostLobby } from './ghost-lobby.ts';
import type { GhostDraw } from './ghost-pool.ts';
import type { GhostPlan } from './ghost-schedule.ts';
import type { RoundTarget } from './round-target.ts';
export type { RoundTarget } from './round-target.ts';
import type { DejavuFilters } from '../../shared/dejavu.ts';
import type { DejavuMatch, Revisit } from './dejavu-match.ts';
import type { PrivateOpening, PrivateUnexposed, ViewRendered } from '../../shared/opening-view.ts';
import type { CameraMode } from '../../shared/camera.ts';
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
import type { MapId } from '../../shared/maps.ts';
import type { FrameSize } from '../../shared/nmpz.ts';
import type { PlayStyle } from '../../shared/play-style.ts';
import type {
  BotRoundTelemetry,
  BotSlotConfig,
  MatchRecord,
  RegionId,
  SettingsFile,
} from '../../shared/storage-schemas.ts';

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
  ghostPushAt?: number;
  ghostIndex?: number;
  roundNumber: number;
  startedLoadingAt: number;
  startImagesReady: boolean;
  startImagesReadyAt: number | null;
  revisitCheck?: 'pending' | 'elapsed' | 'done';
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
  /** Humans who pressed “Ready” on this results screen. */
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
  ghostMode?: true;
  /** Launch profiles only; retained finals must not need the private replay pool. */
  ghostViewerProfiles?: readonly string[];
  ghosts?: GhostSeat[];
  ghostBindings?: GhostConsent[];
  ghostLobby?: GhostLobby;
  ghostDraw?: GhostDraw;
  ghostPlan?: GhostPlan;
  dejavuCount?: number;
  dejavuUnfilteredCount?: number;
  dejavuFilters?: DejavuFilters;
  dejavuLockedOnly?: boolean;
  dejavu?: DejavuMatch;
  stopReason?: string;
  /** Seats locked at launch, including bots. Later arrivals only play for points. */
  damageIds?: string[];
  /** Explicit leaves only. A leave on results follows that round's attacks. */
  damageForfeits?: Record<string, { roundNumber: number; after?: boolean }>;
  cameraSchedule?: readonly CameraMode[];
  lobbyReadyIds?: string[];
  lobbyCancelledIds?: string[];
  /** Cancellation reminders stay muted even when the guest outlives their seat. */
  lobbyCancelledProfiles?: string[];
  lobbyCancellation?: number;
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
  | 'ghostMode'
  | 'ghostViewerProfiles'
  | 'ghosts'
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

interface GhostTimer {
  matchId: string;
  gen: number;
  roundNumber: number;
  index: number;
}
export type EngineEvent =
  | (GhostTimer & { type: 'ghost_tick' })
  | { type: 'add_ghost'; playerId: string; token: string }
  | { type: 'remove_ghost'; playerId: string; ghostId: string }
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
      gen?: number;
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
  | { type: 'lobby_ready' | 'lobby_unready'; playerId: string; gen: number }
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
  | { type: 'revisit_checked'; matchId: string; gen: number; roundNumber: number }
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
  | (GhostTimer & { type: 'schedule_ghost'; atMs: number })
  | { type: 'save_settings'; settings: SettingsFile }
  | { type: 'persist_bot_wins_reset'; botId: string; at: string }
  | { type: 'confirm_quota_reset' }
  | ({ type: 'prepare_round' } & PrepareRoundRequest)
  | ({ type: 'verify_revisit' } & PrepareRoundRequest)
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
      replyLanguage: SettingsFile['replyLanguage'];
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
