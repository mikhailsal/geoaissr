import { updateProfileMessageSchema } from '../../shared/profile-messages.ts';
import { serveRoundTile } from '../images/street-view-tiles.ts';
import type { ServerWebSocket } from 'bun';
import type { WsClientData } from '../net/ws.ts';
import type { ProfileStore } from '../storage/profiles.ts';
import type { RateLimiter } from '../net/rate-limit.ts';
import type { SessionFile } from '../accounts/session-file.ts';
import { AccountStore } from '../accounts/store.ts';
import { createAccountHttp } from '../accounts/http.ts';
import { HttpError, readObject, reply, text } from '../accounts/http-request.ts';
import type { QuotaManager } from '../storage/quota.ts';
import { refreshRoomQuotas } from './runtime-quota.ts';
import { roomActivity } from './activity.ts';
import { Directory } from './directory.ts';
import type { createRoomRuntime } from './runtime.ts';
import type { createProfileArchive } from './profile-archive.ts';

type Socket = ServerWebSocket<WsClientData>;
type Factory = (id: string, ownerId: string, name: string) => ReturnType<typeof createRoomRuntime>;
interface Options {
  quotaManager: QuotaManager;
  profiles: ProfileStore;
  sessionFile?: SessionFile;
  bootstrap: string;
  publicOrigin: string | null;
  rateLimiter: RateLimiter;
  factory: Factory;
  archive: ReturnType<typeof createProfileArchive>;
}

function signedOut(s: Socket) {
  s.data.authenticated = false;
  s.close(4009, 'signed_out');
}

function broadcastApiCatalog(directory: Directory) {
  for (const { runtime } of directory.rooms.values()) {
    if (runtime.shell.getState().availableHarnesses.some((entry) => entry.id === 'api'))
      runtime.wsCoordinator.broadcastState('host');
  }
}

export function createRoomTransport(opts: Options) {
  const accounts = new AccountStore(opts.profiles, opts.bootstrap);
  const sockets = new Set<Socket>();
  const directory = new Directory(
    opts.factory,
    (id) => accounts.get(id),
    (room, profile) => {
      for (const s of sockets)
        if (
          s.data.accountRoom?.roomId === room &&
          (!profile || s.data.accountRoom.profileId === profile)
        ) {
          s.data.authenticated = false;
          s.close(4008, 'room_left');
        }
    },
  );
  const auth = createAccountHttp({
    ...opts,
    accounts,
    onRevoke(id) {
      for (const s of sockets)
        if (s.data.accountRoom?.sessionId === id) {
          signedOut(s);
        }
    },
    onHostRevoked(id) {
      void directory.revokeHost(id);
    },
  });
  const service = new RoomHttp(opts, auth, directory);
  return {
    broadcastApiCatalog: broadcastApiCatalog.bind(null, directory),
    activity: () =>
      roomActivity(Array.from(directory.rooms.values(), (r) => r.runtime.shell.getState())),
    handle: service.handle.bind(service),
    upgrade: service.upgrade.bind(service),
    open(s: Socket) {
      const tag = s.data.accountRoom;
      const room = tag && directory.current(tag.profileId);
      if (!tag || !auth.valid(tag.sessionId, tag.profileId) || room?.id !== tag.roomId) {
        signedOut(s);
        return;
      }
      sockets.add(s);
      room.runtime.wsCoordinator.openSocket(s);
      if (s.data.authenticated) room.members.set(tag.profileId, 0);
    },
    message(s: Socket, data: string | Buffer) {
      const tag = s.data.accountRoom;
      const r = tag && directory.rooms.get(tag.roomId);
      if (
        !tag ||
        !r?.members.has(tag.profileId) ||
        !auth.valid(tag.sessionId, tag.profileId) ||
        !s.data.authenticated
      ) {
        signedOut(s);
        return;
      }
      r.runtime.wsCoordinator.handleRawMessage(s, data);
    },
    close(s: Socket) {
      sockets.delete(s);
      const tag = s.data.accountRoom;
      if (tag) directory.rooms.get(tag.roomId)?.runtime.wsCoordinator.closeSocket(s);
    },
    stop() {
      auth.stop();
      return directory.stop();
    },
  };
}
export type RoomTransport = ReturnType<typeof createRoomTransport>;

const directoryProfile = updateProfileMessageSchema.pick({ nick: true, color: true }).strict();

class RoomHttp {
  private readonly editing = new Set<string>();

  private async editProfile(id: string, body: Record<string, unknown>) {
    const { roomId, ...fields } = body;
    const room = this.directory.current(id);
    if (roomId !== room?.id)
      throw new HttpError(409, 'Комната изменилась. Откройте профиль заново.');
    const phase = room?.runtime.shell.getState().phase;
    if (room && phase !== 'LOBBY' && phase !== 'FINAL')
      throw new HttpError(409, 'Имя и цвет можно изменить после окончания партии.');
    const parsed = directoryProfile.safeParse(fields);
    if (!parsed.success) throw new HttpError(400, 'Проверьте имя и цвет профиля.');
    // Do not let a second tab enter a room with a stale profile during the write.
    this.editing.add(id);
    try {
      const { nick, color } = await this.opts.profiles.edit(
        id,
        parsed.data.nick,
        parsed.data.color,
      );
      // A reserved seat can reconnect or leave while the store commits the edit.
      if (room && this.directory.current(id) === room) {
        const { shell } = room.runtime;
        const seat = Object.values(shell.getState().players).find(
          (p) => p.profileId === id && !p.leftRoom,
        );
        if (seat)
          shell.dispatch({
            type: 'update_profile',
            playerId: seat.id,
            profileId: id,
            nick,
            color,
            persisted: true,
          });
      }
      return reply({ ok: true });
    } finally {
      this.editing.delete(id);
    }
  }

  constructor(
    private opts: Options,
    private auth: ReturnType<typeof createAccountHttp>,
    private directory: Directory,
  ) {}
  upgrade(req: Request, url: URL, ip: string) {
    const actor = this.auth.identify(req);
    if (!actor || !this.auth.allowedOrigin(req)) return reply({ error: 'Требуется вход.' }, 403);
    const room = this.directory.current(actor.account.profileId);
    if (!room || url.searchParams.get('room') !== room.id)
      return reply({ error: 'Сначала войдите в комнату.' }, 403);
    const gate = room.runtime.wsCoordinator.canAcceptUpgrade(ip);
    if (!gate.ok) return reply({ error: gate.message }, gate.status);
    return { roomId: room.id, profileId: actor.account.profileId, sessionId: actor.sessionId };
  }
  handle(req: Request, url: URL, ip?: string) {
    const account = this.auth.handle(req, url, ip);
    if (account) return account;
    const tool = /^\/api\/rooms\/([\w-]+)\/tool\//.exec(url.pathname)?.[1];
    if (tool) {
      const local =
        ip === '127.0.0.1' &&
        url.hostname === '127.0.0.1' &&
        !['origin', 'forwarded', 'x-forwarded-for', 'x-forwarded-proto', 'cf-connecting-ip'].some(
          (k) => req.headers.has(k),
        );
      return (
        (local && this.directory.rooms.get(tool)?.runtime.botTools(req, url)) ||
        new Response(null, { status: 404 })
      );
    }
    if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/thumb/')) return undefined;
    return this.dispatch(req, url, ip).catch((e: unknown) =>
      e instanceof HttpError
        ? reply({ error: e.message }, e.status)
        : reply({ error: 'Не удалось выполнить запрос.' }, 500),
    );
  }
  private async statistics(profileId: string, req: Request, url: URL, ip?: string) {
    if (req.method !== 'GET' && (req.method !== 'POST' || !this.auth.allowedOrigin(req)))
      throw new HttpError(403, 'Запрос запрещён.');
    const profile = this.opts.profiles.getById(profileId);
    if (!profile) throw new HttpError(401, 'Сначала войдите в аккаунт.');
    const sessionValid = () => this.auth.identify(req)?.account.profileId === profileId;
    const room = this.directory.current(profileId);
    const result = room
      ? await room.runtime.statisticsFor(profile, req, url, ip, sessionValid)
      : await this.opts.archive(profile, req, url, ip, sessionValid);
    return result ?? new Response(null, { status: 404 });
  }
  private async dispatch(req: Request, url: URL, ip?: string) {
    const actor = this.auth.identify(req)?.account;
    if (!actor) throw new HttpError(401, 'Сначала войдите в аккаунт.');
    if (url.pathname.startsWith('/api/statistics'))
      return this.statistics(actor.profileId, req, url, ip);
    if (req.method === 'GET') {
      if (url.pathname === '/api/rooms')
        return reply({
          ...this.directory.list(actor.profileId),
          ...(actor.isOwner && { needsResetConfirm: this.opts.quotaManager.needsResetConfirm() }),
        });
      const r = this.directory.current(actor.profileId);
      if (r && url.pathname.startsWith('/thumb/')) {
        if (url.pathname.includes('/tiles/'))
          return serveRoundTile(req, url, r.runtime.shell.getState(), actor.profileId);
        const image = r.runtime.thumbStore.get(url.pathname.slice(7));
        if (image)
          return new Response(new Uint8Array(image), {
            headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store' },
          });
      }
      throw new HttpError(404, 'Адрес не найден.');
    }
    if (req.method !== 'POST' || !this.auth.allowedOrigin(req))
      throw new HttpError(403, 'Запрос запрещён.');
    const body = await readObject(req);
    const fresh = this.auth.identify(req)?.account;
    if (!fresh) throw new HttpError(401, 'Сначала войдите в аккаунт.');
    if (
      url.pathname === '/api/rooms/join' &&
      body.expectedProfileId !== undefined &&
      body.expectedProfileId !== fresh.profileId
    )
      throw new HttpError(412, 'Аккаунт изменился. Обновите страницу.');
    if (url.pathname === '/api/rooms/confirm-quota-reset') {
      if (!fresh.isOwner)
        throw new HttpError(403, 'Только владелец сервера может подтвердить сброс квоты.');
      const quota = this.opts.quotaManager;
      if (!quota.needsResetConfirm()) throw new HttpError(409, 'Сброс квоты не требуется.');
      quota.confirmReset();
      if (quota.needsResetConfirm())
        throw new HttpError(500, 'Не удалось сохранить подтверждение сброса квоты.');
      refreshRoomQuotas(quota);
      return reply({ ok: true });
    }
    if (
      ['/api/rooms/profile', '/api/rooms/create', '/api/rooms/join'].includes(url.pathname) &&
      this.editing.has(fresh.profileId)
    )
      throw new HttpError(409, 'Профиль сохраняется.');
    if (url.pathname === '/api/rooms/profile') return this.editProfile(fresh.profileId, body);
    if (url.pathname === '/api/rooms/create')
      return reply({ roomId: this.directory.create(fresh, text(body, 'name')) });
    if (url.pathname === '/api/rooms/ack-revocation') {
      this.directory.acknowledgeRevocation(fresh.profileId, text(body, 'roomId'));
      return reply({ ok: true });
    }
    const r = this.directory.require(text(body, 'roomId'));
    switch (url.pathname) {
      case '/api/rooms/join':
        this.directory.join(fresh, r.id);
        break;
      case '/api/rooms/leave':
        this.directory.leave(fresh, r);
        break;
      case '/api/rooms/close':
        if (!fresh.isOwner && r.ownerId !== fresh.profileId)
          throw new HttpError(403, 'Только ведущий может закрыть комнату.');
        await this.directory.close(r);
        break;
      default:
        throw new HttpError(404, 'Адрес не найден.');
    }
    return reply({ ok: true });
  }
}
