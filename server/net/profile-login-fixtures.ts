import { entry, invitation, acceptedJoin } from './ws-test-entry.ts';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { formatProfileToken } from '../../shared/profile-token.ts';
import { type HarnessCatalogEntry, type ServerMessage } from '../../shared/protocol.ts';
import { createDefaultSettings, type StoredProfile } from '../../shared/storage-schemas.ts';
import { createRoomShell } from '../engine/shell.ts';
import { createInitialRoomState } from '../engine/types.ts';
import { createThumbStore } from '../http/thumbs.ts';
import { createServerLogger } from '../log.ts';
import { ProfileStore } from '../storage/profiles.ts';
import { createSettingsWriter } from '../cli/settings-writer.ts';
import { loadSettings } from '../storage/settings.ts';
import { buildQuotaSummaryForRoom, createQuotaManager } from '../storage/quota.ts';
import { startAppHttpServer } from './http.ts';
import { createAuthRateLimiter } from './rate-limit.ts';
import { createWsRoomCoordinator } from './ws.ts';

function profileRoom(
  quota: ReturnType<typeof createQuotaManager>,
  availableHarnesses: HarnessCatalogEntry[],
) {
  return createInitialRoomState({
    matchId: 'profile-test',
    fakeMode: true,
    settings: {
      ...createDefaultSettings(),
      rounds: 1,
      roundDurationSec: 60,
      aiWaitWindowSec: 0,
    },
    quotaSummary: buildQuotaSummaryForRoom(quota, { rounds: 1 }),
    tunnel: { mode: 'local', status: 'local', inviteUrl: null, changedSinceStart: false },
    availableHarnesses,
  });
}

export function fixture(
  dir: string,
  suffix = '',
  unauthTimeoutMs?: number,
  availableHarnesses: HarnessCatalogEntry[] = [],
) {
  const logger = createServerLogger(path.join(dir, 'logs'));
  const profiles = new ProfileStore(path.join(dir, 'profiles.json'), (tokens) => {
    logger.registerSecrets([], tokens);
  });
  const quota = createQuotaManager(path.join(dir, 'quota.json'));
  const settingsFile = path.join(dir, 'settings.json');
  const initial = profileRoom(quota, availableHarnesses);
  const shell = createRoomShell(initial, {
    onStateChange: () => {
      coordinator.broadcastState();
    },
    saveSettings: createSettingsWriter(settingsFile, loadSettings(settingsFile).status),
    confirmQuotaReset: () => Promise.resolve(initial.quotaSummary),
    prepareRound: () =>
      Promise.resolve({
        panoId: 'fake',
        lat: 55,
        lng: 37,
        countryId: '643-eu',
        countryNameRu: 'Россия',
        map: 'standard',
        region: 'world',
        fakeSceneIndex: 0,
      }),
    startBotProcesses: () => {},
    releaseBotObserve: () => {},
    stopBotProcess: () => {},
    stopAllBots: () => {},
    clearRoundImages: () => {},
    clearThumbs: () => {},
    appendMatchRecord: async () => {},
    logRoundEnd: () => {},
  });
  const rateLimiter = createAuthRateLimiter('tunnel');
  const coordinator = createWsRoomCoordinator({
    logger,
    shell,
    profiles,
    hostToken: 'host' + suffix,
    guestToken: 'guest' + suffix,
    browserMapsKey: null,
    fakeMode: true,
    quotaManager: quota,
    rateLimiter,
    unauthTimeoutMs,
  });
  const server = startAppHttpServer({
    port: 0,
    staticDir: path.join(dir, 'missing'),
    shell,
    thumbStore: createThumbStore(),
    wsCoordinator: coordinator,
    rateLimiter,
  });
  return {
    profiles,
    shell,
    server,
    rateLimiter,
    logger,
    url: server.baseUrl.replace('http:', 'ws:') + '/ws',
    stop: () => {
      server.stop();
      shell.dispose();
    },
  };
}
export async function connect(url: string) {
  const socket = new WebSocket(url);
  const queue: ServerMessage[] = [];
  let wake: (() => void) | null = null;
  let closed: number | null = null;
  socket.onmessage = (event) => {
    queue.push(JSON.parse(String(event.data)) as ServerMessage);
    wake?.();
  };
  socket.onclose = (event) => {
    closed = event.code;
    wake?.();
  };
  await new Promise<void>((resolve, reject) => {
    socket.onopen = () => {
      resolve();
    };
    socket.onerror = () => {
      reject(new Error('socket failed'));
    };
  });
  return {
    socket,
    send: (value: unknown) => {
      socket.send(JSON.stringify(value));
    },
    next: async <T extends ServerMessage['type']>(
      type: T,
      unexpected?: ServerMessage['type'],
    ): Promise<Extract<ServerMessage, { type: T }>> => {
      const deadline = Date.now() + 2000;
      for (;;) {
        const value = queue.shift();
        if (value && value.type === unexpected) throw new Error('unexpected ' + unexpected);
        if (value?.type === type) return value as Extract<ServerMessage, { type: T }>;
        if (value) continue;
        if (closed !== null || Date.now() > deadline) throw new Error('missing ' + type);
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 30);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    },
    closeCode: async () => {
      while (closed === null) await Bun.sleep(5);
      return closed;
    },
  };
}
export async function register(f: ReturnType<typeof fixture>, role = 'guest', profileId?: string) {
  const c = await connect(f.url);
  c.send(invitation(role));
  await c.next('hello_ok');
  c.send(acceptedJoin(1, 'Same', 'p-1', profileId));
  const owner = await c.next('join_ok');
  return { c, owner };
}
export async function login(f: ReturnType<typeof fixture>, profile: StoredProfile) {
  const c = await connect(f.url);
  c.send({
    type: 'profile_login',
    ...entry(),
    profileToken: formatProfileToken(profile.profileToken).toUpperCase(),
  });
  return { c, ok: await c.next('profile_login_ok') };
}
export function temporary(): string {
  return mkdtempSync(path.join(tmpdir(), 'geo-profile-wire-'));
}
