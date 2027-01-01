// Value: protects=host choice through the room shell into the next launch; fails_when=a settings copy or round effect drops the language; why_new=prompt rendering alone bypasses the lobby; seam=fake CLI, imagery and locations; no_claim=model compliance.
import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createBotRunner, type BotRunner } from '../server/bots/runner.ts';
import { buildConfiguredShell } from '../server/cli/start-runtime.ts';
import { makeRoom } from '../server/engine/reduce-test-fixtures.ts';
import type { RoomShell } from '../server/engine/shell.ts';
import { createThumbStore } from '../server/http/thumbs.ts';
import { createBotImageService } from '../server/images/bot-image-service.ts';
import { createFakeLocationService } from '../server/location.ts';
import { createServerLogger } from '../server/log.ts';
import { resolveAppPaths } from '../server/paths.ts';
import { createQuotaManager } from '../server/storage/quota.ts';
import { loadSettings } from '../server/storage/settings.ts';
import { updateLobbyMessageSchema } from '../shared/lobby-messages.ts';

function setup(dir: string) {
  const paths = resolveAppPaths({ GEOAISSR_CONFIG_DIR: dir, GEOAISSR_DATA_DIR: dir });
  const quotaManager = createQuotaManager(paths.quotaFile);
  const thumbStore = createThumbStore();
  const locationService = createFakeLocationService();
  const imageService = createBotImageService({
    serverKey: '',
    fakeMode: true,
    quotaManager,
    thumbStore,
  });
  let runner: BotRunner | null = null;
  const shell = buildConfiguredShell({
    initialState: makeRoom(),
    paths,
    settingsOutcomeStatus: 'missing',
    quotaManager,
    locationService,
    imageService,
    thumbStore,
    logger: createServerLogger(paths.logsDir),
    getBotRunner: () => runner,
    onStateChanged: () => undefined,
    collectRoundPins: () => undefined,
  });
  const finished = Promise.withResolvers<undefined>();
  runner = createBotRunner({
    runDir: paths.runDir,
    childrenFile: paths.childrenFile,
    fakeMode: false,
    imageService,
    locationService,
    dispatch: (event) => {
      shell.dispatch(event);
      if (event.type === 'bot_finished') finished.resolve(undefined);
    },
    buildCustomLaunchSpec: ({ prompt }) => ({
      cmd: [process.execPath, '-e', "await Bun.write('prompt.txt', await Bun.stdin.text());"],
      cwd: dir,
      stdinText: prompt,
    }),
  });
  async function close() {
    shell.dispose();
    await shell.flushMatchWrites();
    await runner?.close();
    rmSync(dir, { recursive: true, force: true });
  }
  return { shell, close, paths, finished: finished.promise };
}

function join(shell: RoomShell, isHost: boolean) {
  const playerId = isHost ? 'host' : 'guest';
  shell.dispatch({
    type: 'player_join',
    playerId,
    name: playerId,
    secret: `secret-${playerId}`,
    color: isHost ? 'p-1' : 'p-2',
    isHost,
  });
}

function chooseLanguage(shell: RoomShell, playerId: string, replyLanguage: string) {
  const { type, patch } = updateLobbyMessageSchema.parse({
    type: 'update_lobby',
    seq: 1,
    patch: { replyLanguage },
  });
  return shell.dispatch({ type, playerId, patch });
}

test('only the host can change the reply language and guests see the current selection', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-language-room-'));
  const { shell, close } = setup(dir);
  try {
    join(shell, true);
    join(shell, false);
    expect(shell.getView('guest').replyLanguage).toBe('en');
    expect(chooseLanguage(shell, 'host', 'ja')).toBe('ok');
    expect(chooseLanguage(shell, 'guest', 'de')).toBe('forbidden');
    expect(shell.getView('guest').replyLanguage).toBe('ja');
    expect(shell.getView('host').replyLanguage).toBe('ja');
  } finally {
    await close();
  }
});

test('a host edit after adding a bot is saved and reaches the next round’s CLI prompt', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-language-launch-'));
  const { shell, close, finished, paths } = setup(dir);
  try {
    join(shell, true);
    expect(shell.dispatch({ type: 'add_bot', playerId: 'host' })).toBe('ok');
    expect(chooseLanguage(shell, 'host', 'vi')).toBe('ok');
    expect(shell.dispatch({ type: 'start_match', playerId: 'host' })).toBe('ok');
    expect(chooseLanguage(shell, 'host', 'fr')).toBe('forbidden');
    await finished;
    expect(readFileSync(path.join(dir, 'prompt.txt'), 'utf8')).toContain('Vietnamese');
    expect(loadSettings(paths.settingsFile).value.replyLanguage).toBe('vi');
  } finally {
    await close();
  }
});
