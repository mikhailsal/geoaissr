import type { ClientViewState, PlayerView } from '$shared/protocol';

export type LobbyReadiness = 'ready' | 'unready';

type Seat = Pick<PlayerView, 'id' | 'connected' | 'isHost' | 'viewingFinal'>;
type Room = { players: readonly Seat[] } & Pick<
  ClientViewState,
  'viewerId' | 'lobbyReadyIds' | 'lobbyCancelled'
>;

/** Only connected guests in the lobby confirm; everyone else has no readiness to show. */
export function lobbyReadiness(room: Room, id: string): LobbyReadiness | undefined {
  const seat = room.players.find((player) => player.id === id);
  if (!seat?.connected || seat.isHost || seat.viewingFinal) return undefined;
  return room.lobbyReadyIds?.includes(id) ? 'ready' : 'unready';
}

/** The whole room, on every stage page, is waiting for the viewer alone. */
export function viewerHoldsLobby(room: Room): boolean {
  if (room.lobbyCancelled || lobbyReadiness(room, room.viewerId) !== 'unready') return false;
  if (room.players.some((player) => player.connected && player.viewingFinal)) return false;
  const others = room.players
    .filter((player) => player.id !== room.viewerId)
    .map((player) => lobbyReadiness(room, player.id))
    .filter((state) => state !== undefined);
  return others.length > 0 && others.every((state) => state === 'ready');
}
