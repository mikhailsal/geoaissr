import { handleProfileAction } from '../engine/profile.ts';
import { randomUUID } from 'node:crypto';
import type { ServerWebSocket } from 'bun';
import type { ClientMessage, ServerMessage } from '../../shared/protocol.ts';
import type { StoredProfile } from '../../shared/storage-schemas.ts';
import type { CoordCtx, WsClientData } from './ws.ts';

type Socket = ServerWebSocket<WsClientData>;
type Entry = Extract<ClientMessage, { type: 'hello' | 'profile_login' }>;
export interface PendingDiagnostics {
  challenge: string;
  identity: { profileId?: string; playerId?: string };
  save: (current: () => boolean) => Promise<StoredProfile>;
  resume: (profile: StoredProfile) => void;
}

export function sendJson(ws: Socket, msg: ServerMessage): void {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    // Socket closed mid-send.
  }
}

/** Only the owner's existing client-facing fields, never registry metadata. */
export function ownerProfile(profile: StoredProfile): StoredProfile {
  const { profileId, profileToken, role, nick, color, avatar, audioPreferences } = profile;
  return { profileId, profileToken, role, nick, color, avatar, audioPreferences };
}

export function allowEntry(ws: Socket, msg: Entry): msg is Entry & { browserId: string } {
  if (ws.data.authenticatedAt !== null || ws.data.authenticated) {
    ws.close(4004, 'already_authenticated');
    return false;
  }
  if (msg.diagnosticsVersion === 1 && msg.browserId) return true;
  sendJson(ws, {
    type: 'hello_error',
    serverNow: Date.now(),
    code: 'update_required',
    message: 'Обновите страницу, чтобы войти в игру.',
  });
  ws.close(4003, 'update_required');
  return false;
}

export function replaceTab(ws: Socket): void {
  delete ws.data.browserId;
  delete ws.data.pendingDiagnostics;
  sendJson(ws, {
    type: 'hello_error',
    serverNow: Date.now(),
    code: 'replaced_by_new_tab',
    message: 'Открыта новая вкладка с вашим профилем.',
  });
  ws.data.playerId = null;
  ws.data.authenticated = false;
  ws.data.profileId = null;
  ws.data.role = null;
  ws.close(4002, 'replaced_by_new_tab');
}

/** Browser ID only invalidates prior attempts. It never authorizes a profile. */
export function verifiedEntry(ctx: CoordCtx, ws: Socket, browserId: string): void {
  if (ws.data.authTimer) clearTimeout(ws.data.authTimer);
  ws.data.authTimer = null;
  ws.data.authenticatedAt = Date.now();
  ws.data.browserId = browserId;
  for (const peer of ctx.sockets) {
    if (peer !== ws && !peer.data.playerId && peer.data.browserId === browserId) replaceTab(peer);
  }
}

export function requestDiagnostics(
  ws: Socket,
  nick: string,
  identity: PendingDiagnostics['identity'],
  save: PendingDiagnostics['save'],
  resume: PendingDiagnostics['resume'],
): void {
  const challenge = randomUUID();
  ws.data.pendingDiagnostics = { challenge, identity, save, resume };
  sendJson(ws, { type: 'diagnostics_required', serverNow: Date.now(), challenge, nick });
}

export async function acceptDiagnostics(
  ctx: CoordCtx,
  ws: Socket,
  challenge: string,
): Promise<void> {
  const pending = ws.data.pendingDiagnostics;
  if (!pending || pending.challenge !== challenge || ws.data.pendingProfileEnrollment) return;
  const current = () =>
    ws.readyState === 1 && ctx.sockets.has(ws) && ws.data.pendingDiagnostics === pending;
  ws.data.pendingProfileEnrollment = true;
  let profile: StoredProfile;
  try {
    profile = await pending.save(current);
  } catch {
    if (current())
      sendJson(ws, {
        type: 'diagnostics_error',
        serverNow: Date.now(),
        message: 'Не удалось сохранить согласие. Попробуйте ещё раз.',
      });
    return;
  } finally {
    delete ws.data.pendingProfileEnrollment;
  }
  // Supersede stale prompts just like an existing seat. A retrying peer must not
  // automatically reconnect and take the seat back from the accepting device.
  for (const peer of ctx.sockets) {
    if (peer === ws) continue;
    const other = peer.data.pendingDiagnostics?.identity;
    if (!other) continue;
    if (
      other.profileId === profile.profileId ||
      (other.playerId && other.playerId === pending.identity.playerId)
    )
      replaceTab(peer);
  }
  if (!current()) return;
  delete ws.data.pendingDiagnostics;
  pending.resume(profile);
}

export const STORE_UNAVAILABLE = 'Профили временно недоступны. Попробуйте позже.';
export function finishAuthentication(
  ws: ServerWebSocket<WsClientData>,
  profile: StoredProfile,
): void {
  if (ws.data.authTimer) clearTimeout(ws.data.authTimer);
  ws.data.authTimer = null;
  ws.data.authenticated = true;
  ws.data.authenticatedAt = Date.now();
  ws.data.profileId = profile.profileId;
  ws.data.role = profile.role;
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

export function handlePing(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  msg: Extract<ClientMessage, { type: 'ping' }>,
): void {
  const now = Date.now();
  const { playerId } = ws.data;
  if (msg.viewport) {
    ws.data.viewport = msg.viewport;
    if (playerId) ctx.shell.dispatch({ type: 'player_viewport', playerId, viewport: msg.viewport });
  }
  sendJson(ws, { type: 'pong', serverNow: now, clientNow: msg.clientNow });
}
