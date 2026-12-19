import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDefaultSettings } from '../../shared/storage-schemas.ts';
import { resolveAppPaths } from '../paths.ts';
import { validateFiles, validateWrite } from './preflight.ts';

function fixture(): { dir: string; paths: ReturnType<typeof resolveAppPaths> } {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-preflight-'));
  return { dir, paths: resolveAppPaths({ GEOAISSR_CONFIG_DIR: dir, GEOAISSR_DATA_DIR: dir }) };
}

test('empty roots produce an empty inventory', () => {
  // Value: protects=optional absent stores; fails_when=absence is treated as corruption; no_claim=metadata initialization.
  const { dir, paths } = fixture();
  try {
    expect(validateFiles(paths)).toMatchObject({
      profiles: null,
      matches: [],
      usage: [],
      quotaReset: null,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('unknown nested settings fields are rejected without mutation', () => {
  // Value: protects=unrecognized configuration; fails_when=nested keys are stripped; no_claim=automatic repair.
  const { dir, paths } = fixture();
  const text = JSON.stringify({ ...createDefaultSettings(), quotaCeilings: { future: 1 } });
  try {
    writeFileSync(paths.settingsFile, text);
    expect(() => validateFiles(paths)).toThrow();
    expect(readFileSync(paths.settingsFile, 'utf8')).toBe(text);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('future registry is rejected', () => {
  // Value: protects=future profile formats; fails_when=a newer version is accepted; no_claim=forward migration.
  const { dir, paths } = fixture();
  try {
    writeFileSync(paths.profilesFile, '{"version":999,"profiles":[]}');
    expect(() => validateFiles(paths)).toThrow();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('nested profile extras are rejected', () => {
  // Value: protects=profile preferences; fails_when=unknown profile fields disappear; no_claim=credential validation coverage.
  const profile = {
    profileId: 'p',
    profileToken: 'a'.repeat(32),
    nick: 'x',
    color: 'p-1',
    role: 'guest',
    future: true,
  };
  expect(() => validateWrite('profiles', { version: 1, profiles: [profile] })).toThrow();
});

test('malformed and future match rows block preflight', () => {
  // Value: protects=complete match history; fails_when=unsupported rows are silently skipped; no_claim=history repair.
  const { dir, paths } = fixture();
  try {
    writeFileSync(paths.matchesFile, '{bad\n{"version":999}\n');
    expect(() => validateFiles(paths)).toThrow();
    expect(readFileSync(paths.matchesFile, 'utf8')).toContain('{bad');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('unknown usage fields cannot be discarded', () => {
  // Value: protects=usage history; fails_when=unknown row fields are ignored; no_claim=usage reconciliation.
  expect(() =>
    validateWrite('usage', { ts: '2024-01-01T00:00:00.000Z', api: 'map', count: 1, extra: 1 }),
  ).toThrow();
});

test('symlinks are refused even when dangling', () => {
  // Value: protects=inventory path safety; fails_when=symlink is treated as an absent file; no_claim=concurrent path replacement.
  const { dir, paths } = fixture();
  try {
    symlinkSync(path.join(dir, 'absent'), paths.quotaFile);
    expect(() => validateFiles(paths)).toThrow();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('marker contents remain opaque', () => {
  // Value: protects=reset marker preservation; fails_when=marker text is parsed as JSON; no_claim=marker semantic validity.
  const { dir, paths } = fixture();
  try {
    writeFileSync(`${paths.quotaFile}.reset-pending`, 'pending\n');
    expect(validateFiles(paths).quotaReset).toBe('pending\n');
    expect(validateWrite('quotaReset', null)).toBeNull();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Value: protects=lossless reading of opaque reset markers; fails_when=invalid bytes become replacement characters or a leading BOM disappears;
// why_new=plain ASCII markers survive either decoder; seam=none; no_claim=repair of damaged files.
test('preflight preserves a marker BOM and refuses malformed UTF-8 without rewriting it', () => {
  const { dir, paths } = fixture();
  const marker = `${paths.quotaFile}.reset-pending`;
  try {
    writeFileSync(marker, '\uFEFFpending');
    expect(validateFiles(paths).quotaReset).toBe('\uFEFFpending');
    const invalid = Buffer.from([0xc3, 0x28]);
    writeFileSync(marker, invalid);
    expect(() => validateFiles(paths)).toThrow();
    expect(readFileSync(marker)).toEqual(invalid);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('explicit settings defaults are lossless', () => {
  // Value: protects=older settings with omitted defaults; fails_when=default additions are rejected; no_claim=arbitrary transformations.
  const settings = createDefaultSettings();
  const { pushEnabled: _pushEnabled, ...old } = settings;
  expect(validateWrite('settings', old)).toEqual(old);
});

test('legacy archives reject nested unknown values', () => {
  // Value: protects=recovered replay data; fails_when=archive fields are stripped; no_claim=log recovery.
  expect(() =>
    validateWrite('legacyAnswers', {
      version: 1,
      answers: { a: { lat: 1, lng: 2, usedDraft: false, extra: true } },
    }),
  ).toThrow();
});

test('human match references require a profile registry', () => {
  // Value: protects=historical profile identities; fails_when=missing registry is treated as a fresh installation; no_claim=registry reconstruction.
  const { dir, paths } = fixture();
  try {
    const row = {
      version: 2,
      matchId: 'm',
      startedAt: 'a',
      endedAt: 'b',
      map: 'cities',
      region: 'world',
      plannedRounds: 1,
      playedRounds: 0,
      moveEnabled: false,
      participants: [
        {
          profileId: 'p',
          id: 's',
          name: 'n',
          isAi: false,
          color: 'p-1',
          totalScore: 0,
          rank: 1,
          answeredRounds: 0,
          totalDistanceKm: 0,
        },
      ],
      humanVsAi: { visible: false, humansTotal: 1, aiTotal: 0 },
      rounds: [],
    };
    writeFileSync(paths.matchesFile, JSON.stringify(row));
    expect(() => validateFiles(paths)).toThrow();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
