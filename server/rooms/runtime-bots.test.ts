// Value: protects=explicit preferences under temporary seat and harness constraints; fails_when=a room projection overwrites the saved choice; why_new=room lifecycle tests use available harnesses; seam=provided catalog; no_claim=server lifecycle.
import { afterEach, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { engine } from '../../shared/i18n/engine.ts';
import { wire } from '../../shared/i18n/wire.ts';
import { createDefaultSettings, type BotSlotConfig } from '../../shared/storage-schemas.ts';
import { parseStartArgs } from '../cli/preflight.ts';
import { buildInitialSettings } from '../cli/start-runtime.ts';
import { FAKE_HARNESS_CATALOG } from '../dev/fake.ts';
import { saveSettings } from '../storage/settings.ts';
import { botLibraryFile, resolveAppPaths } from '../paths.ts';
import { openRoomBots } from './runtime-bots.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'geo-room-bots-'));
  roots.push(root);
  const paths = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: join(root, 'config'),
    GEOAISSR_DATA_DIR: join(root, 'data'),
  });
  const seed: BotSlotConfig = {
    id: 'alice-bot',
    name: 'Alice',
    color: 'p-2',
    enabled: true,
    harness: 'claude',
    model: 'sonnet',
    effort: 'low',
    moveLimit: 4,
    imageSize: 400,
    budgetSec: 120,
    difficultyPreset: 'amateur',
    personalityPreset: 'neutral',
    personalityText: '',
    playStyle: 'detective',
    eyes: { harness: 'codex', model: 'custom-model' },
  };
  const open = (available: boolean) => {
    const catalog = FAKE_HARNESS_CATALOG.filter((h) => available || h.id !== 'codex');
    return openRoomBots(paths, 'alice', false, [seed], catalog);
  };
  return { open, seed, paths };
}

const update = { type: 'update_bot', playerId: 'host', botId: 'alice-bot' } as const;

test('editing a temporarily unavailable Detective does not turn off the saved opponent', () => {
  const { open, seed } = fixture();
  const room = open(false);
  expect(room.bots[0]?.enabled).toBe(false);
  expect(room.bots[0]?.disabledReason).toBeTruthy();
  const patch = { name: 'Edited' };
  room.commitBots(
    { ...update, patch },
    room.bots.map((slot) => ({ ...slot, ...patch })),
  );
  expect(open(true).bots).toEqual([{ ...seed, ...patch }]);
});

test('explicit disable while unavailable survives even without a projected state change', () => {
  const { open, seed } = fixture();
  const room = open(false);
  room.commitBots({ ...update, patch: { enabled: false } }, room.bots);
  expect(open(true).bots).toEqual([{ ...seed, enabled: false }]);
});

test('another edit after an explicit disable preserves the latest preference, not the seed', () => {
  const { open, seed } = fixture();
  const room = open(true);
  const disabled = { ...seed, enabled: false };
  room.commitBots({ ...update, patch: { enabled: false } }, [disabled]);
  const patch = { name: 'Still disabled' };
  room.commitBots({ ...update, patch }, [{ ...disabled, ...patch }]);
  expect(open(true).bots).toEqual([{ ...disabled, ...patch }]);
});

test('a full saved list never projects more than eleven enabled seats with a host', () => {
  const { paths, seed } = fixture();
  const bots = Array.from({ length: 12 }, (_, index) => ({ ...seed, id: `bot-${index}` }));
  const room = openRoomBots(paths, 'alice', false, bots, FAKE_HARNESS_CATALOG);
  expect(room.bots.filter((slot) => slot.enabled)).toHaveLength(11);
  expect(room.saved).toEqual(bots);
  room.commitBots({ type: 'remove_bot', playerId: 'host', botId: 'bot-0' }, room.bots.slice(1));
  expect(openRoomBots(paths, 'alice', false, [], FAKE_HARNESS_CATALOG).bots).toEqual(bots.slice(1));
});

test('initial settings warn for unavailable harnesses but not the reserved host seat', () => {
  const { paths, seed } = fixture();
  const bots = Array.from({ length: 12 }, (_, index) => ({ ...seed, id: `bot-${index}` }));
  const initial = (available: boolean) => {
    const catalog = FAKE_HARNESS_CATALOG.filter((h) => available || h.id !== 'codex');
    return buildInitialSettings({
      settingsFile: paths.settingsFile,
      cli: parseStartArgs([]),
      availableHarnesses: catalog,
      fakeMode: false,
      openBots: () => openRoomBots(paths, 'alice', false, bots, catalog),
    });
  };
  const full = initial(true);
  expect(full.settings.bots).toHaveLength(12);
  expect(full.settings.bots.filter((slot) => slot.enabled)).toHaveLength(11);
  expect(full.settingsNotice).toBeUndefined();
  expect(initial(false).settingsNotice).toBe(engine.en.savedHarnessUnavailable);
});

function initialBots(paths: ReturnType<typeof resolveAppPaths>, profileId: string) {
  return buildInitialSettings({
    settingsFile: paths.settingsFile,
    cli: parseStartArgs([]),
    availableHarnesses: FAKE_HARNESS_CATALOG,
    fakeMode: false,
    openBots: (seed) => openRoomBots(paths, profileId, false, seed, FAKE_HARNESS_CATALOG),
  }).settings.bots;
}

for (const broken of ['{', JSON.stringify({ version: 999 })]) {
  test(`invalid installation settings (${broken}) block only first-time seeding until repaired`, () => {
    const { paths, seed } = fixture();
    const settings = { ...createDefaultSettings(), bots: [seed] };
    saveSettings(paths.settingsFile, settings);
    const original = initialBots(paths, 'alice');
    expect(original.map((bot) => bot.id)).toEqual([seed.id]);
    writeFileSync(paths.settingsFile, broken);
    const firstRoom = () => initialBots(paths, 'bob');
    expect(firstRoom).toThrow(wire.en.botLibraryOpenFailed);
    expect(initialBots(paths, 'alice')).toEqual(original);
    expect(firstRoom).toThrow(wire.en.botLibraryOpenFailed);
    expect(existsSync(botLibraryFile(paths, 'bob'))).toBe(false);
    saveSettings(paths.settingsFile, settings);
    expect(firstRoom()).toEqual(original);
  });
}

test('missing installation settings seed a durable default list', () => {
  const { paths, seed } = fixture();
  expect(initialBots(paths, 'alice')).toEqual([]);
  saveSettings(paths.settingsFile, { ...createDefaultSettings(), bots: [seed] });
  expect(initialBots(paths, 'alice')).toEqual([]);
});
