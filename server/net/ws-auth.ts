import {
  allowEntry,
  finishAuthentication,
  STORE_UNAVAILABLE,
  ownerProfile,
  replaceTab,
  requestDiagnostics,
  sendJson,
  verifiedEntry,
} from './ws-entry.ts';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { ServerWebSocket } from 'bun';
import { MAX_NICK_LEN, type ClientMessage, type ServerMessage } from '../../shared/protocol.ts';
import type { StoredProfile } from '../../shared/storage-schemas.ts';
import { roomHumanCapacity } from '../rooms/activity.ts';
import type { RoomState } from '../engine/types.ts';
import { computeLobbySummary, occupiedSeats } from '../engine/seats.ts';
import type { CoordCtx, WsClientData } from './ws.ts';

function safeTokenMatch(presented: string, expected: string): boolean {
  const a = Buffer.from(presented, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.byteLength !== b.byteLength) return false;
  return timingSafeEqual(a, b);
}

export { sendJson, STORE_UNAVAILABLE, handleProfileEdit } from './ws-entry.ts';
function closePreviousTabForPlayer(
  ctx: CoordCtx,
  playerId: string,
  current: ServerWebSocket<WsClientData>,
): void {
  for (const s of ctx.sockets) {
    if (s !== current && s.data.playerId === playerId) replaceTab(s);
  }
}

function sendState(ctx: CoordCtx, ws: ServerWebSocket<WsClientData>): void {
  if (!ws.data.authenticated || !ws.data.playerId) return;
  sendJson(ws, {
    type: 'state',
    serverNow: Date.now(),
    version: ++ctx.versionRef.value,
    view: ctx.shell.getView(ws.data.playerId),
  });
  if (ctx.shell.getState().phase === 'LOBBY') {
    for (const [participantId, yaw] of ctx.avatarTurns)
      sendJson(ws, { type: 'avatar_turn', serverNow: Date.now(), participantId, yaw });
  }
}
function sendHelloOk(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  role: StoredProfile['role'],
  profile: StoredProfile | undefined,
  restoredId: string | undefined,
): void {
  sendJson(ws, {
    type: 'hello_ok',
    serverNow: Date.now(),
    role,
    profile: profile && ownerProfile(profile),
    browserMapsKey: ctx.browserMapsKey,
    fakeMode: ctx.fakeMode,
    restoredPlayerId: restoredId,
    restoredProfileId: profile?.profileId,
    lobbySummary: restoredId ? computeLobbySummary(ctx.shell.getState()) : null,
  });
  if (restoredId) sendState(ctx, ws);
}
export function profileError(
  ws: ServerWebSocket<WsClientData>,
  code: Extract<ServerMessage, { type: 'profile_login_error' }>['code'],
): void {
  sendJson(ws, {
    type: 'profile_login_error',
    serverNow: Date.now(),
    code,
    message: {
      profile_store_unavailable: STORE_UNAVAILABLE,
      room_full: 'Комната заполнена. Попробуйте войти позже.',
      host_required:
        'Для входа хоста нужен код профиля хоста или личная ссылка из терминала сервера.',
      invalid_profile_token: 'Неверный код профиля.',
    }[code],
  });
  ws.close(4003, code);
}
function rejectRoleMismatch(
  ws: ServerWebSocket<WsClientData>,
  expected: 'host' | undefined,
  role: StoredProfile['role'],
): boolean {
  if (!expected || expected === role) return false;
  profileError(ws, 'host_required');
  return true;
}
function checkNewJoinEligibility(
  state: RoomState,
  role: 'host' | 'guest' | null,
  pendingRoles: Iterable<'host' | 'guest' | null> = [],
): boolean {
  const reservations = [...pendingRoles];
  const seats = occupiedSeats(state);
  const hasHost = seats.some((p) => p.isHost) || reservations.includes('host');
  const reservedHost = role !== 'host' && !hasHost ? 1 : 0;
  return seats.length + reservations.length + reservedHost < roomHumanCapacity(state);
}
export function handleProfileLogin(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  msg: Extract<ClientMessage, { type: 'profile_login' }>,
): void {
  if (!allowEntry(ws, msg)) return;
  if (!ctx.profiles.isAvailable()) {
    profileError(ws, 'profile_store_unavailable');
    return;
  }
  const profile = ctx.profiles.getByToken(msg.profileToken);
  if (!profile) {
    ctx.rateLimiter.recordAuthFailure(ws.data.ip);
    if (ctx.rateLimiter.isBlocked(ws.data.ip)) {
      ws.close(1008, '');
      return;
    }
    profileError(ws, 'invalid_profile_token');
    return;
  }
  if (rejectRoleMismatch(ws, msg.expectedRole, profile.role)) return;
  verifiedEntry(ctx, ws, msg.browserId);
  if (profile.diagnosticsAccepted) seatProfile(ctx, ws, profile);
  else
    requestDiagnostics(
      ws,
      profile.nick,
      { profileId: profile.profileId },
      (current) =>
        ctx.profiles.acceptDiagnostics(
          profile.profileId,
          () =>
            current() && ctx.profiles.getByToken(msg.profileToken)?.profileId === profile.profileId,
        ),
      (saved) => {
        seatProfile(ctx, ws, saved);
      },
    );
}

/** Room mode trusts only the identity pinned at the HTTP upgrade, never a client message. */
export function enterAccountRoom(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  owner: string,
): void {
  const stored = ctx.profiles.getById(ws.data.accountRoom?.profileId ?? '');
  if (!stored?.diagnosticsAccepted) {
    profileError(ws, 'profile_store_unavailable');
    return;
  }
  seatProfile(ctx, ws, {
    ...stored,
    role: stored.profileId === owner ? 'host' : 'guest',
    profileToken: '',
  });
}

function seatProfile(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  profile: StoredProfile,
): void {
  const state = ctx.shell.getState();
  const seats = Object.values(state.players).filter((p) => p.profileId === profile.profileId);
  if (seats.length > 1 || (seats[0]?.isHost && profile.role !== 'host')) {
    profileError(ws, 'profile_store_unavailable');
    return;
  }
  const seat = seats[0];
  if (
    (!seat || seat.leftRoom) &&
    !checkNewJoinEligibility(state, profile.role, ctx.pendingJoinRoles.values())
  ) {
    profileError(ws, 'room_full');
    return;
  }
  const playerId = seat?.id ?? randomBytes(8).toString('hex');
  const playerSecret = seat?.secret ?? randomBytes(16).toString('hex');
  ws.data.playerId = playerId;
  closePreviousTabForPlayer(ctx, playerId, ws);
  if (seat)
    ctx.shell.dispatch({
      type: 'player_reconnect',
      viewport: ws.data.viewport,
      avatar: profile.avatar,
      playerId,
      isHost: profile.role === 'host',
      profileId: profile.profileId,
    });
  else
    ctx.shell.dispatch({
      type: 'player_join',
      viewport: ws.data.viewport,
      playerId,
      secret: playerSecret,
      profileId: profile.profileId,
      name: profile.nick,
      color: profile.color,
      avatar: profile.avatar,
      isHost: profile.role === 'host',
    });
  finishAuthentication(ws, profile);
  if (ws.data.accountRoom) {
    sendHelloOk(ctx, ws, profile.role, profile, playerId);
    return;
  }
  sendJson(ws, {
    type: 'profile_login_ok',
    serverNow: Date.now(),
    profile: ownerProfile(profile),
    playerId,
    playerSecret,
    resumedSeat: Boolean(seat),
    browserMapsKey: ctx.browserMapsKey,
    fakeMode: ctx.fakeMode,
    lobbySummary: computeLobbySummary(ctx.shell.getState()),
  });
  sendState(ctx, ws);
}
function validInvitation(ctx: CoordCtx, ws: ServerWebSocket<WsClientData>, token: string): boolean {
  if (safeTokenMatch(token, ctx.hostToken) || safeTokenMatch(token, ctx.guestToken)) return true;
  ctx.rateLimiter.recordAuthFailure(ws.data.ip);
  if (ctx.rateLimiter.isBlocked(ws.data.ip)) {
    ws.close(1008, '');
    return false;
  }
  sendJson(ws, {
    type: 'hello_error',
    serverNow: Date.now(),
    code: 'invalid_token',
    message: 'Недействительная ссылка приглашения.',
  });
  ws.close(4003, 'invalid_token');
  return false;
}
function canRestoreSeat(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  existing: { id: string; secret: string },
  role: StoredProfile['role'],
): boolean {
  const state = ctx.shell.getState();
  const currentSeat = state.players[existing.id];
  if (!currentSeat || !safeTokenMatch(currentSeat.secret, existing.secret)) {
    profileError(ws, 'profile_store_unavailable');
    return false;
  }
  if (
    currentSeat.leftRoom &&
    !checkNewJoinEligibility(state, role, ctx.pendingJoinRoles.values())
  ) {
    profileError(ws, 'room_full');
    return false;
  }
  return true;
}

type Seat = RoomState['players'][string];

function sameSeat(ctx: CoordCtx, seat: Seat): boolean {
  const latest = ctx.shell.getState().players[seat.id];
  return latest?.secret === seat.secret && latest.profileId === seat.profileId;
}

function restoreSeat(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  existing: Seat,
  profile: StoredProfile,
): void {
  if (!sameSeat(ctx, existing)) {
    profileError(ws, 'profile_store_unavailable');
    return;
  }
  if (!canRestoreSeat(ctx, ws, existing, profile.role)) return;
  ws.data.playerId = existing.id;
  closePreviousTabForPlayer(ctx, existing.id, ws);
  ctx.shell.dispatch({
    type: 'player_reconnect',
    viewport: ws.data.viewport,
    avatar: profile.avatar,
    playerId: existing.id,
    isHost: profile.role === 'host',
    profileId: profile.profileId,
  });
  finishAuthentication(ws, profile);
  sendHelloOk(ctx, ws, profile.role, profile, existing.id);
}

export function handleHelloMsg(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  msg: Extract<ClientMessage, { type: 'hello' }>,
): void {
  if (!allowEntry(ws, msg) || !validInvitation(ctx, ws, msg.token)) return;
  const role = safeTokenMatch(msg.token, ctx.hostToken) ? 'host' : 'guest';
  const players = ctx.shell.getState().players;
  const existing = msg.playerId ? players[msg.playerId] : undefined;
  if (!existing || !msg.playerSecret || !safeTokenMatch(msg.playerSecret, existing.secret)) {
    if (rejectRoleMismatch(ws, msg.expectedRole, role)) return;
    verifiedEntry(ctx, ws, msg.browserId);
    ws.data.role = role;
    sendHelloOk(ctx, ws, role, undefined, undefined);
    return;
  }
  const profileId = existing.profileId ?? msg.profileId;
  const profile = profileId ? ctx.profiles.getById(profileId) : undefined;
  if (!ctx.profiles.isAvailable() || (!existing.profileId && profile)) {
    profileError(ws, 'profile_store_unavailable');
    return;
  }
  if (rejectRoleMismatch(ws, msg.expectedRole, profile?.role ?? role)) return;
  if (
    (existing.isHost && (profile?.role ?? role) !== 'host') ||
    (profileId &&
      Object.values(players).some((p) => p.id !== existing.id && p.profileId === profileId))
  ) {
    profileError(ws, 'profile_store_unavailable');
    return;
  }
  verifiedEntry(ctx, ws, msg.browserId);
  const resume = (saved: StoredProfile) => {
    restoreSeat(ctx, ws, existing, saved);
  };
  if (profile?.diagnosticsAccepted) {
    resume(profile);
    return;
  }
  requestDiagnostics(
    ws,
    profile?.nick ?? existing.name,
    { profileId: profile?.profileId, playerId: existing.id },
    (current) => {
      const canCommit = () => current() && sameSeat(ctx, existing);
      if (profile) return ctx.profiles.acceptDiagnostics(profile.profileId, canCommit);
      return ctx.profiles.create(
        {
          profileId,
          nick: existing.name,
          color: existing.color,
          avatar: existing.avatar,
          role,
          diagnosticsAccepted: true,
        },
        canCommit,
      );
    },
    resume,
  );
}
function finishGuestEnrollment(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  profile: StoredProfile,
): void {
  // A durable write can finish after the socket closes. Only a live player may join the room.
  if (ws.readyState !== 1 || !ctx.sockets.has(ws) || !ws.data.browserId || ws.data.playerId) return;
  const playerId = randomBytes(8).toString('hex');
  const secret = randomBytes(16).toString('hex');
  ws.data.playerId = playerId;
  ws.data.profileId = profile.profileId;
  ctx.shell.dispatch({
    type: 'player_join',
    viewport: ws.data.viewport,
    playerId,
    secret,
    name: profile.nick,
    profileId: profile.profileId,
    color: profile.color,
    avatar: profile.avatar,
    isHost: profile.role === 'host',
  });
  finishAuthentication(ws, profile);
  sendJson(ws, {
    type: 'join_ok',
    serverNow: Date.now(),
    playerId,
    playerSecret: secret,
    profile: ownerProfile(profile),
  });
  sendState(ctx, ws);
}

function joinError(
  ws: ServerWebSocket<WsClientData>,
  msg: Extract<ClientMessage, { type: 'join' }>,
) {
  return (code: Extract<ServerMessage, { type: 'join_error' }>['code'], message: string): void => {
    sendJson(ws, {
      type: 'join_error',
      serverNow: Date.now(),
      seq: msg.seq,
      code,
      message,
      lobbySummary: null,
    });
  };
}

export async function handleJoinMsg(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  msg: Extract<ClientMessage, { type: 'join' }>,
): Promise<void> {
  if (
    !ws.data.browserId ||
    !ws.data.role ||
    ws.data.playerId ||
    ws.data.pendingProfileEnrollment ||
    ws.data.pendingDiagnostics
  )
    return;
  const sendJoinErr = joinError(ws, msg);
  if (!msg.diagnosticsAccepted) {
    sendJoinErr('diagnostics_required', 'Для входа подтвердите отправку диагностики.');
    return;
  }
  if (!ctx.profiles.isAvailable()) {
    sendJoinErr('profile_store_unavailable', STORE_UNAVAILABLE);
    return;
  }
  if (msg.profileId && ctx.profiles.getById(msg.profileId)) {
    sendJoinErr(
      'profile_token_required',
      'Этот профиль уже зарегистрирован. Войдите по коду профиля на главной странице.',
    );
    return;
  }
  const nick = msg.nick.trim();
  if (!nick || nick.length > MAX_NICK_LEN) {
    sendJoinErr('bad_nick', 'Имя должно быть от 1 до 20 символов.');
    return;
  }
  if (!checkNewJoinEligibility(ctx.shell.getState(), ws.data.role, ctx.pendingJoinRoles.values())) {
    sendJoinErr('room_full', 'Комната заполнена. Попробуйте войти позже.');
    return;
  }
  let profile: StoredProfile;
  ws.data.pendingProfileEnrollment = true;
  ctx.pendingJoinRoles.set(ws, ws.data.role);
  try {
    profile = await ctx.profiles.create(
      {
        profileId: msg.profileId,
        nick,
        color: msg.color,
        avatar: msg.avatar,
        role: ws.data.role,
        diagnosticsAccepted: true,
      },
      () =>
        ctx.sockets.has(ws) &&
        ws.readyState === 1 &&
        !!ws.data.browserId &&
        ws.data.pendingProfileEnrollment === true,
    );
  } catch {
    sendJoinErr('profile_store_unavailable', STORE_UNAVAILABLE);
    return;
  } finally {
    ctx.pendingJoinRoles.delete(ws);
    delete ws.data.pendingProfileEnrollment;
  }
  finishGuestEnrollment(ctx, ws, profile);
}
