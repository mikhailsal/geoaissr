import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { ServerWebSocket } from 'bun';
import { MAX_NICK_LEN, type ClientMessage, type ServerMessage } from '../../shared/protocol.ts';
import type { StoredProfile } from '../../shared/storage-schemas.ts';
import { roomHumanCapacity } from '../rooms/activity.ts';
import type { RoomState } from '../engine/types.ts';
import { computeLobbySummary, occupiedSeats } from '../engine/seats.ts';
import { handleProfileAction } from '../engine/profile.ts';
import type { CoordCtx, WsClientData } from './ws.ts';

function safeTokenMatch(presented: string, expected: string): boolean {
  const a = Buffer.from(presented, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.byteLength !== b.byteLength) return false;
  return timingSafeEqual(a, b);
}

export function sendJson(ws: ServerWebSocket<WsClientData>, msg: ServerMessage): void {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    // Socket closed mid-send.
  }
}

function closePreviousTabForPlayer(
  ctx: CoordCtx,
  playerId: string,
  current: ServerWebSocket<WsClientData>,
): void {
  for (const s of ctx.sockets) {
    if (s !== current && s.data.playerId === playerId) {
      sendJson(s, {
        type: 'hello_error',
        serverNow: Date.now(),
        code: 'replaced_by_new_tab',
        message: 'Открыта новая вкладка с вашим профилем.',
      });
      s.data.playerId = null;
      s.data.authenticated = false;
      s.data.profileId = null;
      s.data.role = null;
      s.close(4002, 'replaced_by_new_tab');
    }
  }
}

export const STORE_UNAVAILABLE = 'Профили временно недоступны. Попробуйте позже.';
function finishAuthentication(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  profile?: StoredProfile,
): void {
  if (ws.data.authTimer) clearTimeout(ws.data.authTimer);
  ws.data.authTimer = null;
  ws.data.authenticated = true;
  ws.data.authenticatedAt = Date.now();
  if (profile) {
    ws.data.profileId = profile.profileId;
    ws.data.role = profile.role;
  }
}
function sendState(ctx: CoordCtx, ws: ServerWebSocket<WsClientData>): void {
  sendJson(ws, {
    type: 'state',
    serverNow: Date.now(),
    version: ++ctx.versionRef.value,
    view: ctx.shell.getView(ws.data.playerId ?? '__unjoined__'),
  });
  if (ws.data.playerId && ctx.shell.getState().phase === 'LOBBY') {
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
    profile,
    browserMapsKey: ctx.browserMapsKey,
    fakeMode: ctx.fakeMode,
    restoredPlayerId: restoredId,
    restoredProfileId: profile?.profileId,
    lobbySummary: computeLobbySummary(ctx.shell.getState()),
  });
  sendState(ctx, ws);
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
  if (ws.data.authenticated || ws.data.pendingProfileEnrollment) {
    ws.close(4004, 'already_authenticated');
    return;
  }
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
  seatProfile(ctx, ws, profile);
}

/** Room mode trusts only the identity pinned at the HTTP upgrade, never a client message. */
export function enterAccountRoom(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  owner: string,
): void {
  const stored = ctx.profiles.getById(ws.data.accountRoom?.profileId ?? '');
  if (!stored) {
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
  finishAuthentication(ctx, ws, profile);
  if (ws.data.accountRoom) {
    sendHelloOk(ctx, ws, profile.role, profile, playerId);
    return;
  }
  sendJson(ws, {
    type: 'profile_login_ok',
    serverNow: Date.now(),
    profile,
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

export async function handleHelloMsg(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  msg: Extract<ClientMessage, { type: 'hello' }>,
): Promise<void> {
  if (ws.data.authenticated || ws.data.pendingProfileEnrollment) {
    ws.close(4004, 'already_authenticated');
    return;
  }
  const isHostTok = safeTokenMatch(msg.token, ctx.hostToken);
  if (!validInvitation(ctx, ws, msg.token)) return;
  ws.data.role = isHostTok ? 'host' : 'guest';
  const existing = msg.playerId ? ctx.shell.getState().players[msg.playerId] : undefined;
  let profile: StoredProfile | undefined;
  let restoredId: string | undefined;
  if (existing && msg.playerSecret && safeTokenMatch(msg.playerSecret, existing.secret)) {
    if (!ctx.profiles.isAvailable()) {
      profileError(ws, 'profile_store_unavailable');
      return;
    }
    const authoritativeId = existing.profileId ?? msg.profileId;
    if (!existing.profileId && msg.profileId && ctx.profiles.getById(msg.profileId)) {
      profileError(ws, 'profile_store_unavailable');
      return;
    }
    profile = authoritativeId ? ctx.profiles.getById(authoritativeId) : undefined;
    if (rejectRoleMismatch(ws, msg.expectedRole, profile?.role ?? ws.data.role)) return;
    if (existing.isHost && (profile?.role ?? ws.data.role) !== 'host') {
      profileError(ws, 'profile_store_unavailable');
      return;
    }
    if (
      authoritativeId &&
      Object.values(ctx.shell.getState().players).filter((p) => p.profileId === authoritativeId)
        .length > 1
    ) {
      profileError(ws, 'profile_store_unavailable');
      return;
    }
    if (!profile) {
      ws.data.pendingProfileEnrollment = true;
      try {
        profile = await ctx.profiles.create({
          profileId: authoritativeId,
          nick: existing.name,
          color: existing.color,
          avatar: existing.avatar,
          role: ws.data.role,
        });
      } catch {
        profileError(ws, 'profile_store_unavailable');
        return;
      } finally {
        delete ws.data.pendingProfileEnrollment;
      }
    }
    if (!ctx.sockets.has(ws)) return;
    if (!canRestoreSeat(ctx, ws, existing, profile.role)) return;
    restoredId = existing.id;
    ws.data.playerId = existing.id;
    ws.data.role = profile.role;
    closePreviousTabForPlayer(ctx, existing.id, ws);
    ctx.shell.dispatch({
      type: 'player_reconnect',
      viewport: ws.data.viewport,
      avatar: profile.avatar,
      playerId: existing.id,
      isHost: profile.role === 'host',
      profileId: profile.profileId,
    });
  } else if (rejectRoleMismatch(ws, msg.expectedRole, ws.data.role)) return;
  finishAuthentication(ctx, ws, profile);
  sendHelloOk(ctx, ws, ws.data.role, profile, restoredId);
}
function finishGuestEnrollment(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  profile: StoredProfile,
): void {
  // A durable write can finish after the socket closes. Only a live player may join the room.
  if (!ctx.sockets.has(ws) || !ws.data.authenticated || ws.data.playerId) return;
  const playerId = randomBytes(8).toString('hex');
  const secret = randomBytes(16).toString('hex');
  ws.data.playerId = playerId;
  ws.data.profileId = profile.profileId;
  ws.data.authenticated = false;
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
  ws.data.authenticated = true;
  sendJson(ws, { type: 'join_ok', serverNow: Date.now(), playerId, playerSecret: secret, profile });
  sendState(ctx, ws);
}

export async function handleJoinMsg(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  msg: Extract<ClientMessage, { type: 'join' }>,
): Promise<void> {
  if (ws.data.playerId || ws.data.pendingProfileEnrollment) return;
  const state = ctx.shell.getState();
  const sendJoinErr = (
    code: Extract<ServerMessage, { type: 'join_error' }>['code'],
    message: string,
  ): void => {
    sendJson(ws, {
      type: 'join_error',
      serverNow: Date.now(),
      seq: msg.seq,
      code,
      message,
      lobbySummary: computeLobbySummary(state),
    });
  };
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
  if (!checkNewJoinEligibility(state, ws.data.role, ctx.pendingJoinRoles.values())) {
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
        role: ws.data.role ?? 'guest',
      },
      () =>
        ctx.sockets.has(ws) && ws.data.authenticated && ws.data.pendingProfileEnrollment === true,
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

export async function handleProfileEdit(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  msg: Extract<ClientMessage, { type: 'update_profile' }>,
  playerId: string,
): Promise<void> {
  const profileId = ws.data.profileId ?? undefined;
  const event = {
    type: 'update_profile' as const,
    playerId,
    nick: msg.nick,
    color: msg.color,
    avatar: msg.avatar,
    profileId,
  };
  let result = handleProfileAction(ctx.shell.getState(), event, Date.now()).ack ?? 'ok';
  let message: string | undefined;
  if (result === 'ok') {
    try {
      if (!profileId) throw new Error('Unavailable');
      await ctx.profiles.edit(profileId, msg.nick.trim(), msg.color, msg.avatar, true);
      ctx.shell.dispatch({ ...event, persisted: true });
      result = 'ok';
    } catch {
      result = 'invalid';
      message = STORE_UNAVAILABLE;
    }
  }
  const previous = ws.data.lastSeqByPlayer.get(playerId);
  if (!previous || msg.seq >= previous.seq)
    ws.data.lastSeqByPlayer.set(playerId, { seq: msg.seq, result, commandType: msg.type });
  sendJson(ws, { type: 'ack', serverNow: Date.now(), seq: msg.seq, result, message });
}
