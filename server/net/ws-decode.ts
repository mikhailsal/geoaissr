import type { ServerWebSocket } from 'bun';
import { z } from 'zod';
import {
  MAX_WS_MESSAGE_BYTES,
  clientMessageSchema,
  type ClientMessage,
} from '../../shared/protocol.ts';
import { profileError, sendJson } from './ws-auth.ts';
import type { CoordCtx, WsClientData } from './ws.ts';

export function decodeClientMessage(
  ctx: CoordCtx,
  ws: ServerWebSocket<WsClientData>,
  raw: string | Buffer,
): ClientMessage | undefined {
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
    if (type === 'update_bot' && ws.data.authenticated) {
      const edit = z.object({ seq: z.number().int().nonnegative() }).safeParse(parsedJson);
      if (edit.success)
        sendJson(ws, { type: 'ack', serverNow: Date.now(), seq: edit.data.seq, result: 'invalid' });
    }
    if (type === 'update_lobby' && ws.data.authenticated) {
      const edit = z
        .object({
          seq: z.number().int().nonnegative(),
          patch: z.object({}).passthrough(),
        })
        .safeParse(parsedJson);
      if (edit.success && 'dejavuFilters' in edit.data.patch)
        sendJson(ws, { type: 'ack', serverNow: Date.now(), seq: edit.data.seq, result: 'invalid' });
    }
    if (type === 'profile_login') {
      if (ws.data.authenticated) ws.close(4004, 'already_authenticated');
      else {
        ctx.rateLimiter.recordAuthFailure(ws.data.ip);
        profileError(ws, 'invalid_profile_token');
      }
    }
    return;
  }

  return parsed.data;
}
