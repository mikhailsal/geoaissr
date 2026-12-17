import { randomBytes } from 'node:crypto';
import type { BotToolApiServer, BotToolEndpoint } from '../bots/api.ts';

// Tokens only resolve within this room. The installation router admits loopback requests only.
export function createRoomTools(id: string, port: number) {
  const prefix = `/api/rooms/${id}`;
  const endpoints = new Map<string, BotToolEndpoint>();
  const api: BotToolApiServer = {
    port,
    baseUrl: `http://127.0.0.1:${port}${prefix}`,
    registerBot(endpoint) {
      const token = randomBytes(32).toString('hex');
      endpoints.set(token, endpoint);
      return token;
    },
    unregisterBot(token) {
      endpoints.delete(token);
    },
    close() {
      endpoints.clear();
    },
  };
  async function botTools(req: Request, url: URL) {
    const name = url.pathname.slice(`${prefix}/tool/`.length);
    if (
      req.method !== 'POST' ||
      !url.pathname.startsWith(`${prefix}/tool/`) ||
      !/^[a-z_]{1,64}$/.test(name)
    )
      return new Response(null, { status: 404 });
    const token = req.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    const endpoint = token && endpoints.get(token);
    if (!endpoint) return new Response(null, { status: 401 });
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return new Response(null, { status: 400 });
    }
    return Response.json(await endpoint.dispatch(name, body));
  }
  return { api, botTools };
}
