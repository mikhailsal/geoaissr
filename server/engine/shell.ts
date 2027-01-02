import { engine } from '../../shared/i18n/engine.ts';
import {
  resolvePlayStyle,
  styleFallbacks,
  type PlayStyleFallback,
} from '../../shared/play-style.ts';
import type { AckResult, ClientViewState, QuotaSummaryView } from '../../shared/protocol.ts';
import { RESULTS_PREVIEW_MS } from '../../shared/round-pacing.ts';
import {
  createTimerRegistry,
  clearTimer,
  clearAllTimers,
  cancelGuestSeatExpiry,
  runScheduleEffect,
  type TimerRegistry,
} from './shell-timers.ts';
import type { BotSlotConfig, MatchRecord, SettingsFile } from '../../shared/storage-schemas.ts';
import {
  applyShellEvent,
  historyPending,
  historyView,
  trackMatchWrite,
  watchHistory,
} from './shell-history.ts';
import { refreshDejavuCount } from './dejavu-match.ts';
import { startsBlink } from './camera.ts';
import { createSettingsWrites } from './settings-writes.ts';
import { buildMatchRecord } from './results.ts';
import { createWinsClock } from './wins.ts';
import { RevisitUnavailable } from './types.ts';
import type {
  EngineEffect,
  EngineEvent,
  PrepareRoundRequest,
  RoomState,
  RoundTarget,
} from './types.ts';
import { projectSnapshot } from './view.ts';
export interface ShellDeps {
  now?: () => number;
  /** Test seam: how long a round stays open after its shown end (default LATE_PIN_GRACE_MS). */
  latePinGraceMs?: number;
  collectRoundPins?: (gen: number) => Promise<boolean> | undefined;
  matchRecords?: MatchRecord[];
  onStateChange?: (state: RoomState, version: number) => void;
  onAsyncError?: (context: string, err: unknown) => void;
  saveSettings: (settings: SettingsFile, strict?: boolean) => undefined;
  commitBots?: (event: EngineEvent, bots: BotSlotConfig[]) => void;
  saveSettingsForReset?: (settings: SettingsFile) => Promise<void>;
  confirmQuotaReset: () => Promise<QuotaSummaryView>;
  recalculateQuotaSummary?: (state: RoomState) => QuotaSummaryView;
  prepareRound: (opts: PrepareRoundRequest) => Promise<RoundTarget>;
  startBotProcesses: (opts: {
    matchId: string;
    gen: number;
    roundNumber: number;
    target: RoundTarget;
    bots: BotSlotConfig[];
    replyLanguage: SettingsFile['replyLanguage'];
    moveEnabled: boolean;
    /** Slots set to Detective that play Intuit this round, with the reason; for the log. */
    styleFallbacks?: Record<string, PlayStyleFallback>;
  }) => void;
  releaseBotObserve: (matchId: string, gen: number, round: number, blinkEndsAt?: number) => void;
  /** Optional: tells running bots that the round now ends at `atMs` (epoch ms). */
  setBotRoundDeadline?: (matchId: string, gen: number, roundNumber: number, atMs: number) => void;
  stopBotProcess: (matchId: string, gen: number, botId: string, reason: string) => void;
  stopAllBots: (reason: string) => void;
  clearRoundImages: () => void;
  clearThumbs: () => void;
  appendMatchRecord: (record: MatchRecord) => Promise<void>;
  logRoundEnd: (info: {
    roundNumber: number;
    totalRounds: number;
    target: Omit<RoundTarget, 'nmpzFrame'>;
    answeredNames: string[];
    abortedBots: Array<{ name: string; reason: string }>;
  }) => void;
}

export interface RoomShell {
  getState: () => RoomState;
  getMatchRecords: () => readonly MatchRecord[];
  getVersion: () => number;
  getView: (viewerId: string) => ClientViewState;
  dispatch: (event: EngineEvent, onBotSaveFailed?: () => void) => AckResult | undefined;
  saveBotAppearance: (
    event: Extract<EngineEvent, { type: 'update_bot' }>,
    onBotSaveFailed?: () => void,
  ) => Promise<AckResult>;
  flushMatchWrites: () => Promise<void>;
  dispose: () => void;
}
interface EffectContext {
  deps: ShellDeps;
  timers: TimerRegistry;
  nowFn: () => number;
  isDisposed: () => boolean;
  dispatch: (event: EngineEvent) => AckResult | undefined;
  settingsWrites: ReturnType<typeof createSettingsWrites>;
  matchWrites: Promise<void>;
}
function runAsyncEffect(ctx: EffectContext, effect: EngineEffect, state: RoomState): void {
  if (effect.type === 'save_settings') {
    ctx.settingsWrites.save();
    return;
  }
  if (effect.type === 'persist_bot_wins_reset') {
    ctx.settingsWrites.reset(effect.botId, effect.at);
    return;
  }
  if (effect.type === 'confirm_quota_reset') {
    void ctx.deps
      .confirmQuotaReset()
      .then((quotaSummary) => {
        if (!ctx.isDisposed()) ctx.dispatch({ type: 'quota_updated', quotaSummary });
      })
      .catch((err: unknown) => {
        ctx.deps.onAsyncError?.('confirm_quota_reset', err);
        if (!ctx.isDisposed() && ctx.deps.recalculateQuotaSummary) {
          ctx.dispatch({
            type: 'quota_updated',
            quotaSummary: ctx.deps.recalculateQuotaSummary(state),
            quotaWarning: engine.en.quotaWriteFailed,
          });
        }
      });
    return;
  }
  if (effect.type === 'prepare_round' || effect.type === 'verify_revisit') {
    const { type, ...request } = effect;
    const { matchId, gen, roundNumber } = request;
    const identity = { matchId, gen, roundNumber };
    void ctx.deps
      .prepareRound(request)
      .then((target) => {
        if (ctx.isDisposed()) return;
        if (type === 'verify_revisit') ctx.dispatch({ type: 'revisit_checked', ...identity });
        else ctx.dispatch({ type: 'round_prepared', ...identity, target });
      })
      .catch((err: unknown) => {
        if (ctx.isDisposed()) return;
        if (request.revisit && err instanceof RevisitUnavailable) {
          ctx.dispatch({ type: 'revisit_unavailable', ...identity });
          return;
        }
        if (type === 'verify_revisit') {
          ctx.dispatch({ type: 'revisit_checked', ...identity });
          return;
        }
        const reason = err instanceof Error ? err.message : String(err);
        ctx.dispatch({ type: 'round_prep_failed', ...identity, reason });
      });
    return;
  }
  if (effect.type === 'append_match_record') {
    const release = trackMatchWrite(effect.match);
    ctx.matchWrites = ctx.matchWrites
      .then(async () => {
        await new Promise<void>((resolve) => setImmediate(resolve)); // Let the final state go out.
        const record = buildMatchRecord(effect.match, effect.endedAt);
        await ctx.deps.appendMatchRecord(record);
        if (!ctx.isDisposed()) ctx.dispatch({ type: 'match_write_result', ok: true, record });
      })
      .catch((err: unknown) => {
        ctx.deps.onAsyncError?.('append_match_record', err);
        if (ctx.isDisposed()) return;
        const finalGen = effect.match.gen + 1;
        const error = err instanceof Error ? err.message : String(err);
        ctx.dispatch({ type: 'match_write_result', ok: false, finalGen, error });
      })
      .finally(release);
  }
}

function startBotProcesses(
  deps: ShellDeps,
  effect: Extract<EngineEffect, { type: 'start_bot_processes' }>,
  state: RoomState,
): void {
  const target = state.loadingOrActive?.target;
  if (!target) return;
  const { roundDurationSec } = state.settings;
  deps.startBotProcesses({
    matchId: effect.matchId,
    gen: effect.gen,
    roundNumber: effect.roundNumber,
    target,
    bots: effect.bots.map((bot) => ({
      ...bot,
      moveLimit: target.nmpzFrame ? 0 : bot.moveLimit,
      budgetSec: Math.min(bot.budgetSec, roundDurationSec),
      // The runner launches the style the engine resolved, never the raw setting.
      playStyle: resolvePlayStyle(bot, roundDurationSec).style,
    })),
    replyLanguage: effect.replyLanguage,
    moveEnabled: effect.moveEnabled,
    styleFallbacks: styleFallbacks(effect.bots, roundDurationSec),
  });
}

function runSyncEffect(ctx: EffectContext, effect: EngineEffect, currentState: RoomState): void {
  switch (effect.type) {
    case 'cancel_guest_seat_expiry':
      cancelGuestSeatExpiry(ctx.timers, effect.playerId);
      return;
    case 'schedule_guest_seat_expiry':
    case 'schedule_ghost':
    case 'schedule_pano_timeout':
    case 'schedule_countdown':
    case 'schedule_deadline':
      runScheduleEffect(ctx, effect);
      return;
    case 'schedule_results_advance': {
      const { matchId, gen } = effect;
      ctx.timers.deadline = clearTimer(ctx.timers.deadline);
      // setTimeout waits for elapsed time; this preview has no wall-clock deadline.
      ctx.timers.deadline = setTimeout(() => {
        ctx.dispatch({ type: 'deadline_tick', matchId, gen, kind: 'results' });
      }, RESULTS_PREVIEW_MS);
      return;
    }
    case 'start_bot_processes':
      startBotProcesses(ctx.deps, effect, currentState);
      return;
    case 'release_bot_observe':
      ctx.deps.releaseBotObserve(
        effect.matchId,
        effect.gen,
        effect.roundNumber,
        currentState.loadingOrActive?.blinkEndsAt,
      );
      return;
    case 'set_bot_round_deadline':
      ctx.deps.setBotRoundDeadline?.(effect.matchId, effect.gen, effect.roundNumber, effect.atMs);
      return;
    case 'stop_bot_process': {
      const t = ctx.timers.botBudgets.get(effect.botId);
      if (t) {
        clearTimeout(t);
        ctx.timers.botBudgets.delete(effect.botId);
      }
      ctx.deps.stopBotProcess(effect.matchId, effect.gen, effect.botId, effect.reason);
      return;
    }
    case 'stop_all_bots':
      ctx.timers.ghost = clearTimer(ctx.timers.ghost);
      ctx.timers.deadline = clearTimer(ctx.timers.deadline);
      for (const t of ctx.timers.botBudgets.values()) clearTimeout(t);
      ctx.timers.botBudgets.clear();
      ctx.deps.stopAllBots(effect.reason);
      return;
    case 'clear_round_images':
      ctx.deps.clearRoundImages();
      return;
    case 'clear_thumbs':
      ctx.deps.clearThumbs();
      return;
    case 'log_round_end':
      ctx.deps.logRoundEnd({
        roundNumber: effect.roundNumber,
        totalRounds: effect.totalRounds,
        target: effect.target,
        answeredNames: effect.answeredNames,
        abortedBots: effect.abortedBots,
      });
      return;
    default:
      runAsyncEffect(ctx, effect, currentState);
  }
}
function settingsQueue(
  deps: ShellDeps,
  getState: () => RoomState,
  dispatch: (event: EngineEvent) => AckResult | undefined,
  isDisposed: () => boolean,
) {
  return createSettingsWrites({
    getState,
    save: deps.saveSettings,
    saveReset:
      deps.saveSettingsForReset ??
      ((settings) => {
        deps.saveSettings(settings, true);
      }),
    dispatch,
    onError: deps.onAsyncError,
    isDisposed,
  });
}

function sameExcept<T extends object>(before: T, after: T, ...except: (keyof T)[]) {
  const keys = Object.keys({ ...before, ...after }) as (keyof T)[];
  return keys.every((key) => except.includes(key) || before[key] === after[key]);
}

// A late timer may be drained by an otherwise rejected command. Compare only
// when the cursor moved: public updates sharing that dispatch must still go out.
function privateClockAdvance(before: RoomState, after: RoomState) {
  const prev = before.loadingOrActive;
  const next = after.loadingOrActive;
  return (
    prev &&
    next &&
    prev.ghostIndex !== next.ghostIndex &&
    sameExcept(prev, next, 'ghostIndex', 'roundDeadlineAt') &&
    sameExcept(before, after, 'loadingOrActive')
  );
}

function publishEffects(
  ctx: EffectContext,
  { prevState, nextState, out, historyChanged }: ReturnType<typeof applyShellEvent>,
  event: EngineEvent,
  durable: boolean,
  notify: () => void,
) {
  // Never signal a private confirmation via a version bump. A delayed cut can
  // also be discovered while processing an otherwise private exposure report.
  const privateUpdate =
    event.type === 'player_viewport' ||
    event.type === 'view_rendered' ||
    event.type === 'ghost_tick' ||
    privateClockAdvance(prevState, nextState);
  const changed =
    nextState !== prevState &&
    (!privateUpdate || prevState.loadingOrActive?.endsAt !== nextState.loadingOrActive?.endsAt);
  if (changed && prevState.gen !== nextState.gen) clearAllTimers(ctx.timers);
  const published = startsBlink(prevState, nextState);
  if (published) notify();
  for (const effect of out.effects) {
    if (!durable || effect.type !== 'save_settings') runSyncEffect(ctx, effect, nextState);
  }
  if (!published && (changed || historyChanged)) notify();
}

function projectRoomView(state: RoomState, viewerId: string, now: number): ClientViewState {
  const view = projectSnapshot(state, viewerId, now);
  // Pending history must not restore lobby details hidden from this viewer.
  return state.ghostMode && !view.ghostMode ? view : historyView(state, view);
}

function createEffects(
  deps: ShellDeps,
  nowFn: () => number,
  getState: () => RoomState,
  dispatch: RoomShell['dispatch'],
  isDisposed: () => boolean,
): EffectContext {
  return {
    settingsWrites: settingsQueue(deps, getState, dispatch, isDisposed),
    matchWrites: Promise.resolve(),
    deps,
    timers: createTimerRegistry(),
    nowFn,
    isDisposed,
    dispatch,
  };
}

function blockedByHistory(state: RoomState, event: EngineEvent): AckResult | undefined {
  if (event.type === 'add_ghost' && state.ghostMode && historyPending(state)) return 'invalid';
  if (event.type === 'start_match' && historyPending(state)) {
    return state.players[event.playerId]?.isHost ? 'invalid' : 'forbidden';
  }
  return undefined;
}

function persistChanges(
  deps: ShellDeps,
  event: EngineEvent,
  { prevState, nextState, out }: ReturnType<typeof applyShellEvent>,
  durable: boolean,
): 'saved' | 'failed' | 'deferred' {
  if (deps.commitBots && prevState.settings.bots !== nextState.settings.bots) {
    try {
      deps.commitBots(event, nextState.settings.bots);
      return 'saved';
    } catch {
      return 'failed';
    }
  }
  if (!durable || out.ack !== 'ok') return 'deferred';
  deps.saveSettings(nextState.settings, true);
  return 'saved';
}

export function createRoomShell(
  initialState: RoomState,
  { matchRecords, ...deps }: ShellDeps,
): RoomShell {
  const nowFn = deps.now ?? (() => Date.now());
  const records = [...(matchRecords ?? [])];
  let state =
    initialState.settings.map === 'dejavu'
      ? refreshDejavuCount(initialState, records, nowFn())
      : initialState;
  let version = 1;
  const notify = deps.onStateChange ?? (() => {});
  let disposed = false;
  // The wins clock prunes its input. Statistics keep the full match archive.
  const history = { records, winRecords: [...records] };
  const winsClock = createWinsClock(
    history.winRecords,
    nowFn,
    () => Object.fromEntries(state.settings.bots.map((b) => [b.id, b.winResetAt])),
    (wins6h, broadcast) => {
      state = { ...state, wins6h };
      if (broadcast) notify(state, ++version);
    },
  );
  winsClock.refresh();
  const getState = () => state;
  const broadcast = () => {
    notify(state, ++version);
  };
  const unwatch = watchHistory(getState, broadcast, deps.onAsyncError);
  const ctx = createEffects(deps, nowFn, getState, dispatch, () => disposed);

  function dispatch(
    event: EngineEvent,
    onBotSaveFailed?: () => void,
    durable = false,
  ): AckResult | undefined {
    if (disposed) return undefined;
    const blocked = blockedByHistory(state, event);
    if (blocked) return blocked;
    const reduced = applyShellEvent(state, event, deps, nowFn(), history);
    const { nextState, out, historyChanged } = reduced;
    const persistence = persistChanges(deps, event, reduced, durable);
    if (persistence === 'failed') {
      onBotSaveFailed?.();
      return 'invalid';
    }
    state = nextState;
    if (historyChanged) winsClock.refresh();
    publishEffects(ctx, reduced, event, persistence === 'saved', broadcast);
    return out.ack;
  }

  return {
    getState,
    getMatchRecords: () => records,
    getVersion: () => version,
    getView: (viewerId) => projectRoomView(state, viewerId, nowFn()),
    dispatch,
    saveBotAppearance: (event, onFailure) =>
      ctx.settingsWrites
        .enqueue(() => dispatch(event, onFailure, true) ?? 'invalid')
        .catch(() => 'invalid'),
    flushMatchWrites: async () => {
      await ctx.matchWrites;
      if (disposed) await ctx.settingsWrites.enqueue(() => undefined);
    },
    dispose: () => {
      disposed = true;
      unwatch();
      winsClock.dispose();
      clearAllTimers(ctx.timers);
      deps.stopAllBots('room_disposed');
    },
  };
}
