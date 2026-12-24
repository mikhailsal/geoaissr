import { handlePing, acceptDiagnostics, type PendingDiagnostics } from './ws-entry.ts';
import { newBotDefaults } from '../engine/lobby.ts';
import { startDisplacesJoin } from '../rooms/activity.ts';
import {
  sendJson,
  enterAccountRoom,
  handleHelloMsg,
  handleJoinMsg,
  handleProfileLogin,
  profileError,
  handleProfileEdit,
} from './ws-auth.ts';
import type { ServerWebSocket } from 'bun';
import type { ServerLogger } from '../log.ts';
import { createTelemetryRecorder } from './ws-telemetry.ts';
import type { FrameSize } from '../../shared/nmpz.ts';
import { pruneAvatarTurns, relayAvatarGesture } from './avatar-gestures.ts';
import { LockedMounts } from './ws-locked-pano.ts';
import { handleAudioPreferences } from './ws-audio.ts';
import { createRoundPinCollection } from './round-pins.ts';
import {
  MAX_WS_MESSAGE_BYTES,
  clientMessageSchema,
  type AckResult,
  type ClientMessage,
} from '../../shared/protocol.ts';
import type { BotRunner } from '../bots/runner.ts';
import type { RoomShell } from '../engine/shell.ts';
import { type RoomState } from '../engine/types.ts';
import { projectFinalBotCard } from '../engine/view.ts';
import type { ProfileStore } from '../storage/profiles.ts';
import type { QuotaManager } from '../storage/quota.ts';
import type { RateLimiter } from './rate-limit.ts';
import {
  admitFinalBotCard,
  checkUpgradeCapacity,
  dispatchEngineClientMessage,
  recordMapsLoad,
  handleVisionCheckMsg,
  scheduleUnauthClose,
  syncQuotaToShell,
} from './ws-actions.ts';

type DurableAction =
  'update_profile' | 'update_audio_preferences' | 'bot_appearance' | `locked:${string}`;
type AckRecord = {
  seq: number;
  result: AckResult;
  commandType?: DurableAction;
  message?: string;
  retryAfterMs?: number;
};
type AuthenticatedAction = Exclude<
  ClientMessage,
  {
    type:
      | 'telemetry'
      | 'ping'
      | 'join'
      | 'hello'
      | 'profile_login'
      | 'accept_diagnostics'
      | 'get_final_bot_card';
  }
>;

export interface WsClientData {
  connId: string;
  accountRoom?: { profileId: string; roomId: string; sessionId: string };
  lastGestureAt?: number;
  viewport?: FrameSize;
  spinBudgetAt?: number;
  turnBudgetAt?: number;
  finalCardBudgetAt?: number;
  ip: string;
  authenticated: boolean;
  role: 'host' | 'guest' | null;
  playerId: string | null;
  profileId?: string | null;
  authTimer: ReturnType<typeof setTimeout> | null;
  /** Verified credentials; authenticated stays false until accepted entry. */
  authenticatedAt: number | null;
  pendingAction?: Promise<void>;
  pendingActionCount?: number;
  pendingProfileEnrollment?: boolean;
  browserId?: string;
  pendingDiagnostics?: PendingDiagnostics;
  lastSeqByPlayer: Map<string, AckRecord>;
  countedPanoRounds: Set<number>;
}

export interface WsRoomCoordinator {
  canAcceptUpgrade: (ip: string) => { ok: true } | { ok: false; status: number; message: string };
  openSocket: (ws: ServerWebSocket<WsClientData>) => void;
  closeSocket: (ws: ServerWebSocket<WsClientData>) => void;
  handleRawMessage: (ws: ServerWebSocket<WsClientData>, raw: string | Buffer) => void;
  collectRoundPins: (gen: number) => Promise<boolean> | undefined;
  broadcastState: (audience?: 'host') => void;
  closeAll: () => void;
}

export interface CoordCtx {
  record?: ReturnType<typeof createTelemetryRecorder>;
  profiles: ProfileStore;
  shell: RoomShell;
  hostToken: string;
  guestToken: string;
  browserMapsKey: string | null;
  fakeMode: boolean;
  quotaManager: QuotaManager;
  botRunner?: BotRunner;
  rateLimiter: RateLimiter;
  sockets: Set<ServerWebSocket<WsClientData>>;
  avatarTurns: Map<string, number>;
  inflightVisionChecks: Set<string>;
  lockedMounts?: LockedMounts;
  countedPanoKeys: Set<string>;
  countedMapKindsByConnId: Map<string, Set<string>>;
  countedMapCountsByMatchPlayer: Map<string, number>;
  accountMembers?: ReadonlyMap<string, number>;
  pendingJoinRoles: Map<ServerWebSocket<WsClientData>, 'host' | 'guest' | null>;
  versionRef: { value: number };
  broadcastState: () => void;
  onRoundPinsSent?: (socket: ServerWebSocket<WsClientData>, gen: number) => void;
}

/** Keep acknowledgements from delayed work from moving the replay watermark backwards. */
function acknowledgeAction(
  ws: ServerWebSocket<WsClientData>,
  playerId: string,
  seq: number,
  result: AckResult,
  commandType?: DurableAction,
  message?: string,
  retryAfterMs?: number,
): void {
  const previous = ws.data.lastSeqByPlayer.get(playerId);
  if (!previous || seq >= previous.seq)
    ws.data.lastSeqByPlayer.set(playerId, { seq, result, commandType, message, retryAfterMs });
  sendJson(ws, { type: 'ack', serverNow: Date.now(), seq, result, message, retryAfterMs });
}

function replayAction(
  ws: ServerWebSocket<WsClientData>,
  playerId: string,
  seq: number,
  durableType: DurableAction | undefined,
): boolean {
  const prev = ws.data.lastSeqByPlayer.get(playerId);
  if (!prev || seq > prev.seq) return false;
  const result =
    durableType && (prev.seq !== seq || prev.commandType !== durableType) ? 'invalid' : prev.result;
  sendJson(ws, {
    type: 'ack',
    serverNow: Date.now(),
    seq,
    result,
    message: result === prev.result ? prev.message : undefined,
    retryAfterMs: result === prev.result ? prev.retryAfterMs : undefined,
  });
  return true;
}

function durableActionType(msg: AuthenticatedAction): DurableAction | undefined {
  if (msg.type === 'reserve_locked_pano') return `locked:${msg.mountId}`;
  if (msg.type === 'update_profile' || msg.type === 'update_audio_preferences') return msg.type;
  return msg.type === 'update_bot' && msg.patch.avatar !== undefined ? 'bot_appearance' : undefined;
}

function handleAuthenticatedAction(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  msg: AuthenticatedAction,
  playerId: string,
): void | Promise<void> {
  const state = ctx.shell.getState();
  const reservesSeat =
    msg.type === 'add_ghost' ||
    (state.ghostMode &&
      ((msg.type === 'add_bot' && newBotDefaults(state).enabled) ||
        (msg.type === 'update_bot' &&
          msg.patch.enabled &&
          !state.settings.bots.find((b) => b.id === msg.botId)?.enabled)));
  if (msg.type === 'start_match' || reservesSeat) {
    const pending = [...ctx.pendingJoinRoles.keys()].filter((s) => ctx.sockets.has(s)).length;
    if (
      (msg.type === 'add_ghost' || state.players[playerId]?.isHost) &&
      startDisplacesJoin(state, pending, ctx.accountMembers, !!reservesSeat)
    ) {
      const reason = 'В комнату входит игрок. Дождитесь входа и отключите лишних ИИ.';
      acknowledgeAction(ws, playerId, msg.seq, 'invalid', undefined, reason);
      return;
    }
  }
  if (ws.data.accountRoom && msg.type === 'confirm_quota_reset') {
    acknowledgeAction(ws, playerId, msg.seq, 'forbidden');
    return;
  }
  if (msg.type === 'round_pins_sent') {
    ctx.onRoundPinsSent?.(ws, msg.gen);
    acknowledgeAction(ws, playerId, msg.seq, 'ok');
    return;
  }
  if (msg.type === 'update_bot' && msg.patch.avatar !== undefined) {
    return ctx.shell.saveBotAppearance({ ...msg, playerId }).then((result) => {
      acknowledgeAction(ws, playerId, msg.seq, result, 'bot_appearance');
    });
  }

  if (msg.type === 'check_bot_vision') {
    handleVisionCheckMsg({
      shell: ctx.shell,
      botRunner: ctx.botRunner,
      inflightVisionChecks: ctx.inflightVisionChecks,
      playerId,
      msg,
      sendAck: (result) => {
        acknowledgeAction(ws, playerId, msg.seq, result);
      },
      onVisionResult: (resultMsg) => {
        for (const s of ctx.sockets) {
          if (s.data.authenticated && s.data.role === 'host') sendJson(s, resultMsg);
        }
      },
    });
    return;
  }

  if (msg.type === 'reserve_locked_pano') {
    const mounts = (ctx.lockedMounts ??= new LockedMounts());
    const result = mounts.reserve(ctx, playerId, msg);
    if (!ctx.fakeMode && (result === 'ok' || ctx.quotaManager.hasWriteError()))
      syncQuotaToShell(ctx.shell, ctx.quotaManager);
    acknowledgeAction(ws, playerId, msg.seq, result, durableActionType(msg));
    return;
  }
  if (msg.type === 'pano_loaded' || msg.type === 'map_loaded') {
    acknowledgeAction(ws, playerId, msg.seq, recordMapsLoad(ctx, ws, msg, playerId));
    return;
  }

  if (msg.type === 'update_profile' || msg.type === 'update_audio_preferences') {
    return msg.type === 'update_profile'
      ? handleProfileEdit(ctx, ws, msg, playerId)
      : handleAudioPreferences(ctx, ws, msg, playerId);
  }

  if (msg.type === 'client_error') ctx.record?.(ctx, ws, { maps: msg });
  const mappedResult =
    msg.type === 'avatar_gesture' || msg.type === 'avatar_spin' || msg.type === 'avatar_turn'
      ? relayAvatarGesture(ctx, ws, playerId, msg)
      : dispatchEngineClientMessage(ctx.shell, playerId, msg);
  acknowledgeAction(ws, playerId, msg.seq, mappedResult);
}

// Keep durable acknowledgements and later gameplay actions in receive order on each socket.
function dispatchOrderedAction(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  msg: AuthenticatedAction,
  playerId: string,
): void {
  const durableType = durableActionType(msg);
  if (replayAction(ws, playerId, msg.seq, durableType)) return;
  if ((ws.data.pendingActionCount ?? 0) >= 16) {
    ws.close(1008, 'too_many_pending_actions');
    return;
  }
  const profileId = ws.data.profileId;
  const profileWrite = msg.type === 'update_profile' || msg.type === 'update_audio_preferences';
  const limited = profileWrite && profileId && !ctx.profiles.admitWrite(profileId);
  const retryAfterMs = limited ? ctx.profiles.writeRetryAfterMs(profileId) : undefined;
  const run = () => {
    if (!ws.data.authenticated || ws.data.playerId !== playerId || !ctx.sockets.has(ws)) return;
    if (replayAction(ws, playerId, msg.seq, durableType)) return;
    if (limited) {
      acknowledgeAction(
        ws,
        playerId,
        msg.seq,
        'rate_limited',
        durableType,
        'Слишком много изменений. Повторите через пару секунд.',
        retryAfterMs,
      );
      return;
    }
    return handleAuthenticatedAction(ctx, ws, msg, playerId);
  };
  const prior = ws.data.pendingAction;
  const pending = prior ? prior.then(run) : run();
  if (!pending) return;
  ws.data.pendingAction = pending;
  ws.data.pendingActionCount = (ws.data.pendingActionCount ?? 0) + 1;
  const clear = () => {
    if (ws.data.pendingAction === pending) delete ws.data.pendingAction;
    ws.data.pendingActionCount = (ws.data.pendingActionCount ?? 1) - 1;
  };
  void pending.then(clear, clear);
}

function routeRawWsMessage(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  raw: string | Buffer,
): void {
  const byteLen = typeof raw === 'string' ? Buffer.byteLength(raw, 'utf8') : raw.byteLength;
  if (byteLen > MAX_WS_MESSAGE_BYTES) {
    ws.close(1009, 'message_too_large');
    return;
  }
  const text = typeof raw === 'string' ? raw : raw.toString('utf8');
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(text);
  } catch {
    return;
  }
  const type =
    typeof parsedJson === 'object' && parsedJson !== null && 'type' in parsedJson
      ? parsedJson.type
      : undefined;
  // Apply the per-player budget before schema validation, outside the game action queue.
  if (type === 'telemetry') {
    if (ws.data.authenticated) ctx.record?.(ctx, ws, { telemetry: parsedJson });
    return;
  }
  const parsed = clientMessageSchema.safeParse(parsedJson);
  if (!parsed.success) {
    if (type === 'profile_login') {
      if (ws.data.authenticated) ws.close(4004, 'already_authenticated');
      else {
        ctx.rateLimiter.recordAuthFailure(ws.data.ip);
        profileError(ws, 'invalid_profile_token');
      }
    }
    return;
  }

  routeClientMessage(ctx, ws, parsed.data);
}

function routeClientMessage(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  msg: ClientMessage,
): void {
  if (
    ws.data.accountRoom &&
    (msg.type === 'hello' ||
      msg.type === 'profile_login' ||
      msg.type === 'join' ||
      msg.type === 'accept_diagnostics')
  ) {
    ws.close(4004, 'account_room');
    return;
  }
  if (msg.type === 'profile_login') {
    handleProfileLogin(ctx, ws, msg);
    return;
  }
  if (msg.type === 'hello') {
    handleHelloMsg(ctx, ws, msg);
    return;
  }
  if (!ws.data.authenticated && !ws.data.browserId) {
    ws.close(4001, 'unauthorized');
    return;
  }
  if (msg.type === 'ping') {
    handlePing(ctx, ws, msg);
    return;
  }
  if (msg.type === 'accept_diagnostics') {
    void acceptDiagnostics(ctx, ws, msg.challenge);
    return;
  }
  if (msg.type === 'join') {
    void handleJoinMsg(ctx, ws, msg);
    return;
  }
  if (!ws.data.authenticated) return;
  const { playerId } = ws.data;
  if (!playerId || msg.type === 'telemetry') return;
  if (msg.type === 'get_final_bot_card') {
    const { seq, gen, roundNumber, botId } = msg;
    const entry = admitFinalBotCard(ws.data)
      ? projectFinalBotCard(ctx.shell.getState(), playerId, gen, roundNumber, botId)
      : null;
    sendJson(ws, { type: 'final_bot_card', seq, entry });
    return;
  }
  dispatchOrderedAction(ctx, ws, msg, playerId);
}

interface WsRoomCoordinatorOptions {
  logger?: ServerLogger;
  accountRoomOwnerId?: string;
  accountMembers?: ReadonlyMap<string, number>;
  shell: RoomShell;
  profiles: ProfileStore;
  hostToken: string;
  guestToken: string;
  browserMapsKey: string | null;
  fakeMode: boolean;
  quotaManager: QuotaManager;
  rateLimiter: RateLimiter;
  botRunner?: BotRunner;
  unauthTimeoutMs?: number;
}

function openRoomSocket(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  opts: WsRoomCoordinatorOptions,
  pendingSince: Map<ServerWebSocket<WsClientData>, number>,
): void {
  ctx.sockets.add(ws);
  if (opts.accountRoomOwnerId) {
    enterAccountRoom(ctx, ws, opts.accountRoomOwnerId);
    return;
  }
  pendingSince.set(ws, Date.now());
  ws.data.authTimer = scheduleUnauthClose(ws, opts.rateLimiter, opts.unauthTimeoutMs);
}

export function createWsRoomCoordinator(opts: WsRoomCoordinatorOptions): WsRoomCoordinator {
  const sockets = new Set<ServerWebSocket<WsClientData>>();
  const pendingSince = new Map<ServerWebSocket<WsClientData>, number>();
  const inflightVisionChecks = new Set<string>();
  const countedMapKindsByConnId = new Map<string, Set<string>>();
  const countedMapCountsByMatchPlayer = new Map<string, number>();
  const pendingJoinRoles = new Map<ServerWebSocket<WsClientData>, 'host' | 'guest' | null>();
  const versionRef = { value: 1 };
  const avatarTurns = new Map<string, number>();
  const roundPins = createRoundPinCollection(opts.shell, sockets);

  const broadcastState = (audience?: 'host'): void => {
    const state = opts.shell.getState();
    pruneAvatarTurns(avatarTurns, state);
    versionRef.value += 1;
    const now = Date.now();
    for (const s of sockets) {
      if (!s.data.authenticated || s.data.pendingProfileEnrollment) continue;
      if (audience === 'host' && (!s.data.playerId || !state.players[s.data.playerId]?.isHost))
        continue;
      sendJson(s, {
        type: 'state',
        serverNow: now,
        version: versionRef.value,
        view: opts.shell.getView(s.data.playerId ?? '__unjoined__'),
      });
    }
  };

  const ctx: CoordCtx = {
    ...opts,
    record: opts.logger && createTelemetryRecorder(opts.logger),
    profiles: opts.profiles,
    sockets,
    avatarTurns,
    inflightVisionChecks,
    countedPanoKeys: new Set<string>(),
    countedMapKindsByConnId,
    countedMapCountsByMatchPlayer,
    pendingJoinRoles,
    versionRef,
    broadcastState,
    onRoundPinsSent(socket, gen) {
      roundPins.received(socket, gen);
    },
  };

  return {
    canAcceptUpgrade: (ip) => checkUpgradeCapacity(sockets, pendingSince, opts.rateLimiter, ip),
    openSocket(ws) {
      openRoomSocket(ctx, ws, opts, pendingSince);
    },
    closeSocket(ws) {
      if (ws.data.authTimer) clearTimeout(ws.data.authTimer);
      sockets.delete(ws);
      roundPins.received(ws);
      pendingSince.delete(ws);
      countedMapKindsByConnId.delete(ws.data.connId);
      if (ws.data.playerId)
        opts.shell.dispatch({ type: 'player_disconnect', playerId: ws.data.playerId });
    },
    handleRawMessage: (ws, raw) => {
      routeRawWsMessage(ctx, ws, raw);
    },
    broadcastState,
    collectRoundPins(gen) {
      return roundPins.collect(gen);
    },
    closeAll() {
      roundPins.cancel();
      for (const s of sockets) {
        if (s.data.authTimer) clearTimeout(s.data.authTimer);
        s.close(1001, 'server_shutdown');
      }
      sockets.clear();
      countedMapKindsByConnId.clear();
    },
  };
}

export type { RoomState };
