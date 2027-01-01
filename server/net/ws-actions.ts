import { wire } from '../../shared/i18n/wire.ts';
import { isDynamicGoal } from '../../shared/match-goals.ts';
import { lockedReplay } from './ws-locked-pano.ts';
import { roundCamera } from '../engine/camera.ts';
import { quotaOptions } from '../rooms/runtime-quota.ts';
import type { ServerWebSocket } from 'bun';
import {
  MAX_PENDING_AUTH_CONNECTIONS,
  MAX_WS_CONNECTIONS,
  UNAUTH_TIMEOUT_MS,
  type AckResult,
  type ClientMessage,
  type ServerMessage,
} from '../../shared/protocol.ts';
import type { RoomShell } from '../engine/shell.ts';
import type { EngineEvent } from '../engine/types.ts';
import { buildQuotaSummaryForRoom, type QuotaManager } from '../storage/quota.ts';
import type { RateLimiter } from './rate-limit.ts';
import type { CoordCtx, WsClientData } from './ws.ts';

const FINAL_CARD_INTERVAL_MS = 500;
const FINAL_CARD_BURST = 4;

/** A short burst allows browsing several cards while bounding sustained serialization. */
export function admitFinalBotCard(
  data: Pick<WsClientData, 'finalCardBudgetAt'>,
  now = Date.now(),
): boolean {
  const next = Math.max(data.finalCardBudgetAt ?? now, now);
  if (next - now >= FINAL_CARD_INTERVAL_MS * FINAL_CARD_BURST) return false;
  data.finalCardBudgetAt = next + FINAL_CARD_INTERVAL_MS;
  return true;
}

export function syncQuotaToShell(shell: RoomShell, quotaManager: QuotaManager): void {
  const st = shell.getState();
  const quotaSummary = buildQuotaSummaryForRoom(quotaManager, quotaOptions(st));
  const quotaWarning = quotaManager.needsResetConfirm()
    ? (quotaManager.hasWriteError() ?? wire.en.unknownUsage)
    : undefined;
  shell.dispatch({ type: 'quota_updated', quotaSummary, quotaWarning });
}

export function recordMapsLoad(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  msg: Extract<ClientMessage, { type: 'pano_loaded' | 'map_loaded' }>,
  playerId: string,
): AckResult {
  const common = {
    shell: ctx.shell,
    quotaManager: ctx.quotaManager,
    fakeMode: ctx.fakeMode,
    playerId,
  };
  if (msg.type === 'pano_loaded') {
    return handlePanoLoadedMsg({ ...common, countedPanoKeys: ctx.countedPanoKeys, msg });
  }
  return handleMapLoadedMsg({
    ...common,
    connId: ws.data.connId,
    countedMapKindsByConnId: ctx.countedMapKindsByConnId,
    countedMapCountsByMatchPlayer: ctx.countedMapCountsByMatchPlayer,
    msg,
  });
}

/** Validate and rate-limit per-match panorama loads before forwarding pano_loaded to RoomShell. */
export function handlePanoLoadedMsg(deps: {
  shell: RoomShell;
  quotaManager: QuotaManager;
  fakeMode: boolean;
  countedPanoKeys: Set<string>;
  playerId: string;
  msg: Extract<ClientMessage, { type: 'pano_loaded' }>;
}): AckResult {
  const { shell, quotaManager, fakeMode, countedPanoKeys, playerId, msg } = deps;
  const st = shell.getState();
  const player = st.players[playerId];
  if (!player) return 'forbidden';
  if (st.phase !== 'ROUND_LOADING' && st.phase !== 'ROUND_ACTIVE') {
    return st.phase === 'LOBBY' || st.phase === 'FINAL' ? 'invalid' : 'round_over';
  }
  if (msg.roundNumber !== st.roundNumber) {
    return 'round_over';
  }
  // Spectators may be seated during automatic loading; account for their real load once.
  const mayPlay =
    !player.isSpectator ||
    (st.settings.map !== 'dejavu' &&
      st.phase === 'ROUND_LOADING' &&
      st.settings.pauseEveryRounds !== 1);
  const frame = st.loadingOrActive?.target?.nmpzFrame;
  // Locked replays already paid before SDK construction. Readiness is not another purchase.
  const hasPanorama = !roundCamera(st).nmpz || (!!frame && frame.tiles === undefined);
  const billable = msg.countedLoad && !fakeMode && hasPanorama && mayPlay && !lockedReplay(st);
  if (billable) {
    const matchKey = `${st.matchId}:${st.matchStartedAt ?? 'unstarted'}`;
    const panoKey = `${matchKey}:${msg.roundNumber}:${playerId}`;
    if (!countedPanoKeys.has(panoKey)) {
      countedPanoKeys.add(panoKey);
      quotaManager.recordPanoLoad(1);
      syncQuotaToShell(shell, quotaManager);
    }
  }
  // The panorama is ready even when recording the charge failed.
  const ack = shell.dispatch({ type: 'pano_loaded', playerId, roundNumber: msg.roundNumber });
  return billable && quotaManager.hasWriteError() ? 'invalid' : (ack ?? 'ok');
}

/** Validate phase, deduplicate tab map loads, and cap per-match quota impact per player. */
export function handleMapLoadedMsg(deps: {
  shell: RoomShell;
  quotaManager: QuotaManager;
  fakeMode: boolean;
  connId: string;
  countedMapKindsByConnId: Map<string, Set<string>>;
  countedMapCountsByMatchPlayer: Map<string, number>;
  playerId: string;
  msg: Extract<ClientMessage, { type: 'map_loaded' }>;
}): AckResult {
  const {
    shell,
    quotaManager,
    fakeMode,
    connId,
    countedMapKindsByConnId,
    countedMapCountsByMatchPlayer,
    playerId,
    msg,
  } = deps;
  const st = shell.getState();
  if (!st.players[playerId] || st.phase === 'LOBBY') {
    return 'invalid';
  }
  if (!fakeMode) {
    let connKinds = countedMapKindsByConnId.get(connId);
    if (!connKinds) {
      connKinds = new Set();
      countedMapKindsByConnId.set(connId, connKinds);
    }
    const matchKey = `${st.matchId}:${st.matchStartedAt ?? 'unstarted'}`;
    // Dynamic matches reserve only this round's two map loads per player.
    const dynamic = isDynamicGoal(st.settings);
    const mpKey = dynamic ? `${matchKey}:${st.roundNumber}:${playerId}` : `${matchKey}:${playerId}`;
    const used = countedMapCountsByMatchPlayer.get(mpKey) ?? 0;
    const cap = dynamic ? 2 : Math.max(2, st.settings.rounds * 2);
    if (!connKinds.has(msg.kind) && used < cap) {
      connKinds.add(msg.kind);
      countedMapCountsByMatchPlayer.set(mpKey, used + 1);
      quotaManager.recordMapLoad(1);
      syncQuotaToShell(shell, quotaManager);
    }
    if (quotaManager.hasWriteError()) return 'invalid';
  }
  return 'ok';
}

export { handleVisionCheckMsg, type VisionCheckActionDeps } from './ws-vision.ts';

function leaveResultsEvent(
  msg: Extract<ClientMessage, { type: 'next_round' | 'ready_next' }>,
  playerId: string,
): Extract<EngineEvent, { type: 'next_round' | 'ready_next' }> {
  const { type, roundNumber, force, matchId } = msg;
  return { type, playerId, roundNumber, force, matchId };
}

function leaveFinal(
  shell: RoomShell,
  playerId: string,
  msg: Extract<ClientMessage, { type: 'play_again' | 'ready_lobby' }>,
): AckResult {
  const state = shell.getState();
  if (msg.gen === undefined && !state.players[playerId]?.isHost) return 'invalid';
  const gen = msg.gen ?? state.previousFinal?.gen ?? state.gen;
  return shell.dispatch({ type: 'play_again', playerId, gen }) ?? 'ok';
}

function startMatchOverSocket(
  shell: RoomShell,
  playerId: string,
  { confirmedReaders, lobbyReady }: Extract<ClientMessage, { type: 'start_match' }>,
): AckResult {
  return (
    shell.dispatch({
      type: 'start_match',
      playerId,
      confirmedReaders,
      legacyLobby: lobbyReady ? undefined : true,
    }) ?? 'ok'
  );
}

/** Map authenticated gameplay/lobby client messages onto RoomShell events. */
export function dispatchEngineClientMessage(
  shell: RoomShell,
  playerId: string,
  msg: ClientMessage,
  onBotSaveFailed?: () => void,
): AckResult {
  switch (msg.type) {
    case 'reset_bot_wins':
    case 'add_bot':
    case 'copy_bot':
    case 'remove_bot':
    case 'update_bot':
    case 'apply_bot_preset':
      return shell.dispatch({ ...msg, playerId }, onBotSaveFailed) ?? 'invalid';
    case 'update_lobby':
      return shell.dispatch({ type: 'update_lobby', playerId, patch: msg.patch }) ?? 'ok';
    case 'release_guest_seat':
      return (
        shell.dispatch({ type: 'release_guest_seat', playerId, targetPlayerId: msg.playerId }) ??
        'ok'
      );
    case 'confirm_quota_reset':
      return shell.dispatch({ type: 'confirm_quota_reset', playerId }) ?? 'ok';
    case 'start_match':
      return startMatchOverSocket(shell, playerId, msg);
    case 'view_rendered':
    case 'add_ghost':
    case 'remove_ghost':
    case 'client_error':
    case 'lobby_ready':
    case 'lobby_unready':
    case 'retry_round':
      return shell.dispatch({ ...msg, playerId }) ?? 'ok';
    case 'set_pin':
    case 'submit_guess': {
      const { type, roundNumber, lat, lng } = msg;
      return shell.dispatch({ type, playerId, roundNumber, lat, lng }) ?? 'ok';
    }
    case 'next_round':
    case 'ready_next':
      return shell.dispatch(leaveResultsEvent(msg, playerId)) ?? 'ok';
    case 'end_match':
      return shell.dispatch({ type: 'end_match', playerId }) ?? 'ok';
    case 'play_again':
    case 'ready_lobby':
      return leaveFinal(shell, playerId, msg);
    default:
      return 'invalid';
  }
}

const MAX_PENDING_PER_IP = 4;
/** Sockets that passed hello but never joined; beyond this the oldest one is evicted. */
export const MAX_UNJOINED_AUTHENTICATED = 8;

function evictOldestUnjoined(sockets: Set<ServerWebSocket<WsClientData>>): void {
  const unjoined = [...sockets].filter((s) => s.data.authenticatedAt !== null && !s.data.playerId);
  if (unjoined.length < MAX_UNJOINED_AUTHENTICATED) return;
  const oldest = unjoined.sort(
    (a, b) => (a.data.authenticatedAt ?? 0) - (b.data.authenticatedAt ?? 0),
  )[0];
  oldest?.close(4001, 'join_timeout');
}

/** Enforce room WS connection limits, per-IP unauth cap, and idle pending eviction. */
export function checkUpgradeCapacity(
  sockets: Set<ServerWebSocket<WsClientData>>,
  pendingSince: Map<ServerWebSocket<WsClientData>, number>,
  rateLimiter: RateLimiter,
  ip: string,
): { ok: true } | { ok: false; status: number; message: string } {
  if (rateLimiter.isIpBlocked(ip)) {
    return { ok: false, status: 429, message: wire.en.tooManyFailures };
  }
  evictOldestUnjoined(sockets);
  if (sockets.size >= MAX_WS_CONNECTIONS) {
    return { ok: false, status: 503, message: wire.en.connectionLimit };
  }
  const now = Date.now();
  const pending = [...sockets].filter((s) => s.data.authenticatedAt === null);
  if (pending.length >= MAX_PENDING_AUTH_CONNECTIONS) {
    const idle = pending
      .map((s) => ({ s, age: now - (pendingSince.get(s) ?? now) }))
      .filter((x) => x.age >= 1_500)
      .sort((a, b) => b.age - a.age)[0];
    if (idle) {
      rateLimiter.recordAuthFailure(idle.s.data.ip);
      idle.s.close(4001, 'unauth_timeout');
    } else {
      return { ok: false, status: 429, message: wire.en.pendingLimit };
    }
  }
  const pendingIp = [...sockets].filter(
    (s) => s.data.authenticatedAt === null && s.data.ip === ip,
  ).length;
  if (pendingIp >= MAX_PENDING_PER_IP) {
    return { ok: false, status: 429, message: wire.en.pendingLimit };
  }
  return { ok: true };
}

/** Close unauthenticated sockets after `timeoutMs` (default UNAUTH_TIMEOUT_MS; tests pass less) and record auth failure. */
export function scheduleUnauthClose(
  ws: ServerWebSocket<WsClientData>,
  rateLimiter: RateLimiter,
  timeoutMs: number = UNAUTH_TIMEOUT_MS,
): ReturnType<typeof setTimeout> {
  return setTimeout(() => {
    if (!ws.data.authenticated) {
      rateLimiter.recordAuthFailure(ws.data.ip);
      try {
        ws.send(
          JSON.stringify({
            type: 'hello_error',
            serverNow: Date.now(),
            code: 'unauth_timeout',
            message: wire.en.authTimeout,
          } satisfies ServerMessage),
        );
      } catch {
        // Socket already closed.
      }
      ws.close(4001, 'unauth_timeout');
    }
  }, timeoutMs);
}
