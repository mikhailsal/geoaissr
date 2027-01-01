import type { Page } from '@playwright/test';
import type { ClientViewState, ServerMessage } from '../../shared/protocol';

/** Replay the last room snapshot with controlled changes, without a new connection. */
export async function roomWire(page: Page) {
  let snapshot: Extract<ServerMessage, { type: 'state' }> | undefined;
  let send: (message: string) => void = () => undefined;
  let disconnect: () => void = () => {
    throw new Error('Room not connected');
  };
  let rejectNext = false;
  let dropReply = false;
  let blocked = false;
  let heldSeq: number | undefined;
  await page.routeWebSocket(
    (url) => url.pathname === '/ws',
    (client) => {
      const room = client.connectToServer();
      send = (message) => {
        client.send(message);
      };
      disconnect = () => {
        void client.close({ code: 1012 });
        void room.close({ code: 4000 });
      };
      dropReply = false;
      room.onMessage((message) => {
        const msg = JSON.parse(message.toString()) as ServerMessage;
        if (msg.type === 'state') snapshot = msg;
        if (dropReply && (msg.type === 'ack' || msg.type === 'state')) return;
        client.send(message);
      });
      client.onMessage((message) => {
        const msg = JSON.parse(message.toString()) as { type: string; seq: number; gen: number };
        if (msg.type === 'lobby_ready' && blocked) {
          heldSeq = msg.seq;
          return;
        }
        if (msg.type === 'lobby_ready' && rejectNext) {
          rejectNext = false;
          room.send(JSON.stringify({ ...msg, gen: msg.gen + 1 }));
          return;
        }
        if (msg.type === 'lobby_unready') dropReply = true;
        room.send(message);
      });
    },
  );
  return {
    disconnect: () => {
      disconnect();
    },
    reject: () => {
      rejectNext = true;
    },
    block: () => {
      blocked = true;
    },
    held: () => heldSeq,
    update: (change: Partial<ClientViewState>, lobbySeq?: number) => {
      if (!snapshot) throw new Error('Missing snapshot');
      send(JSON.stringify({ ...snapshot, lobbySeq, view: { ...snapshot.view, ...change } }));
    },
    view: () => snapshot?.view,
  };
}
