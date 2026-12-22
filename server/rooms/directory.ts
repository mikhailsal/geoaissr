import { randomUUID } from 'node:crypto';
import { roomHumanCapacity } from './activity.ts';
import { hasTerminalControlCharacters } from '../../shared/display-name.ts';
import type { Account } from '../accounts/store.ts';
import { HttpError } from '../accounts/http-request.ts';
import type { createRoomRuntime } from './runtime.ts';

type Runtime = ReturnType<typeof createRoomRuntime>;
type Factory = (id: string, ownerId: string, name: string) => Runtime;
export type Room = {
  id: string;
  ownerId: string;
  name: string;
  runtime: Runtime;
  members: Map<string, number>;
};
export class Directory {
  readonly rooms = new Map<string, Room>();
  private readonly revokedRooms = new Map<string, { id: string; name: string }>();
  private readonly closing = new Set<Promise<void>>();
  constructor(
    private readonly factory: Factory,
    private readonly account: (id: string) => Account | undefined,
    private readonly disconnect: (roomId: string, profileId?: string) => void,
  ) {}
  own(id: string) {
    return [...this.rooms.values()].find((r) => r.ownerId === id);
  }
  private occupants(r: Room) {
    const ids = new Set(
      Object.values(r.runtime.shell.getState().players)
        .filter((p) => !p.leftRoom)
        .map((p) => p.profileId),
    );
    // A match may have started between the HTTP reservation and WebSocket upgrade.
    // Keep real seats (even disconnected ones) ahead of pending arrivals.
    const capacity = roomHumanCapacity(r.runtime.shell.getState());
    for (const [id, until] of r.members) {
      if (ids.has(id)) r.members.set(id, 0);
      else if (id === r.ownerId || (until > Date.now() && ids.size < capacity)) ids.add(id);
      else r.members.delete(id);
    }
    return ids;
  }
  current(id: string) {
    return [...this.rooms.values()].find((r) => {
      this.occupants(r);
      return r.members.has(id);
    });
  }
  list(id: string) {
    return {
      rooms: [...this.rooms.values()].map((r) => ({
        id: r.id,
        name: r.name,
        host: this.account(r.ownerId)?.nick ?? '',
        ownerId: r.ownerId,
        players: this.occupants(r).size,
        capacity: roomHumanCapacity(r.runtime.shell.getState()),
        phase: r.runtime.shell.getState().phase,
      })),
      revokedRoom: this.revokedRooms.get(id),
      activeRoomId: this.current(id)?.id ?? null,
    };
  }
  create(actor: Account, name: string) {
    if (!actor.canHost) throw new HttpError(403, 'Нет права создавать комнаты.');
    if (!name.trim() || name.trim().length > 60 || hasTerminalControlCharacters(name))
      throw new HttpError(400, 'Введите название комнаты до 60 символов.');
    if (this.current(actor.profileId))
      throw new HttpError(409, 'Сначала выйдите из текущей комнаты.');
    if (this.rooms.size + this.closing.size >= 8)
      throw new HttpError(409, 'Все комнаты заняты. Попробуйте позже.');
    const id = randomUUID(),
      ownerId = actor.profileId;
    const runtime = this.factory(id, ownerId, name.trim());
    this.rooms.set(id, {
      id,
      ownerId,
      name: name.trim(),
      members: new Map([[ownerId, Infinity]]),
      runtime,
    });
    return id;
  }
  join(actor: Account, roomId: string) {
    const r = this.require(roomId);
    const current = this.current(actor.profileId);
    if (current && current !== r) throw new HttpError(409, 'Сначала выйдите из текущей комнаты.');
    const { phase, players } = r.runtime.shell.getState();
    // Reclaiming an explicitly vacated seat could reload an already counted panorama.
    if (
      phase !== 'LOBBY' &&
      phase !== 'FINAL' &&
      Object.values(players).some((p) => p.profileId === actor.profileId && p.leftRoom)
    )
      throw new HttpError(409, 'Вы вышли из комнаты. Вернуться можно после окончания партии.');
    const occupants = this.occupants(r);
    if (
      !occupants.has(actor.profileId) &&
      occupants.size >= roomHumanCapacity(r.runtime.shell.getState())
    )
      throw new HttpError(409, 'Комната заполнена.');
    r.members.set(actor.profileId, Date.now() + 30_000);
  }
  leave(actor: Account, r: Room) {
    if (actor.profileId === r.ownerId)
      throw new HttpError(409, 'Ведущий должен закрыть свою комнату.');
    if (!r.members.delete(actor.profileId)) return;
    this.disconnect(r.id, actor.profileId);
    const state = r.runtime.shell.getState();
    const player = Object.values(state.players).find((p) => p.profileId === actor.profileId);
    if (player)
      r.runtime.shell.dispatch({
        type: 'player_disconnect',
        playerId: player.id,
        explicitLeave: true,
      });
  }
  async revokeHost(id: string) {
    const room = this.own(id);
    if (!room) return;
    try {
      await this.close(room, 'host-revoked');
    } catch {
      console.error('Room disposal failed after host revocation.');
    }
  }
  require(id: string) {
    const room = this.rooms.get(id);
    if (!room) throw new HttpError(404, 'Комната закрыта или не существует.');
    return room;
  }
  acknowledgeRevocation(profileId: string, roomId: string) {
    if (this.revokedRooms.get(profileId)?.id === roomId) this.revokedRooms.delete(profileId);
  }
  close(r: Room, reason: 'ordinary' | 'host-revoked' = 'ordinary') {
    if (!this.rooms.delete(r.id)) return Promise.resolve();
    if (reason === 'host-revoked') {
      this.occupants(r); // Prune expired reservations, but exclude players who explicitly left.
      for (const id of r.members.keys()) this.revokedRooms.set(id, { id: r.id, name: r.name });
    }
    this.disconnect(r.id);
    const pending = r.runtime.dispose();
    this.closing.add(pending);
    return pending.finally(() => this.closing.delete(pending));
  }
  async stop() {
    await Promise.allSettled([
      ...Array.from(this.rooms.values(), (r) => this.close(r)),
      ...this.closing,
    ]);
  }
}
