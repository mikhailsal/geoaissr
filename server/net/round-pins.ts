import type { ServerWebSocket } from 'bun';
import type { RoomShell } from '../engine/shell.ts';
import { sendJson } from './ws-auth.ts';
import type { WsClientData } from './ws.ts';

const ROUND_PIN_COLLECTION_TIMEOUT_MS = 3_000;
type PlayerSocket = ServerWebSocket<WsClientData>;

export function createRoundPinCollection(shell: RoomShell, sockets: ReadonlySet<PlayerSocket>) {
  let collection: {
    gen: number;
    pending: Set<PlayerSocket>;
    finish: (shouldScore: boolean) => void;
  } | null = null;

  return {
    collect(gen: number): Promise<boolean> | undefined {
      const state = shell.getState();
      if (state.phase !== 'ROUND_ACTIVE' || state.gen !== gen) return;
      const pending = new Set(
        [...sockets].filter(({ data }) => {
          const guess = data.playerId && state.loadingOrActive?.humanGuesses[data.playerId];
          return data.authenticated && guess && !guess.confirmed;
        }),
      );
      if (pending.size === 0) return;
      collection?.finish(false);
      return new Promise<boolean>((resolve) => {
        const finish = (shouldScore: boolean) => {
          clearTimeout(timer);
          collection = null;
          resolve(shouldScore);
        };
        const timer = setTimeout(() => {
          finish(true);
        }, ROUND_PIN_COLLECTION_TIMEOUT_MS);
        collection = { gen, pending, finish };
        // The browser leaves the round screen on receipt and replies on the same ordered socket
        // as its last pin. Wait for that reply before scoring.
        for (const socket of pending) sendJson(socket, { type: 'round_closing', gen });
      });
    },
    received(socket: PlayerSocket, gen?: number): void {
      if (!collection || (gen !== undefined && gen !== collection.gen)) return;
      if (collection.pending.delete(socket) && collection.pending.size === 0)
        collection.finish(true);
    },
    cancel(): void {
      collection?.finish(false);
    },
  };
}
