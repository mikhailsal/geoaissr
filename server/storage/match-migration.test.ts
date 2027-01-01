import { afterEach, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { matchRecordSchema } from '../../shared/storage-schemas.ts';
import { commonViews } from '../engine/dejavu-pool.ts';
import { resolveAppPaths } from '../paths.ts';
import { Barrier } from './barrier.ts';
import { normalizeMatch } from './match-migration.ts';
import { appendMatchRecord, readMatchRecords } from './matches.ts';
import { checkValue, isNewer } from './preflight-schemas.ts';
import { normalizedInventory, validateFiles } from './preflight.ts';
import { copySnapshot, snapshot } from './snapshots.ts';
import { player, record, viewer } from './statistics-fixtures.ts';
import { getStatisticsMatch, getStatisticsOverview } from './statistics.ts';
import { installGuard, writers } from './write-contract.ts';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function archive() {
  const root = mkdtempSync(path.join(tmpdir(), 'geo-match-version-'));
  roots.push(root);
  const paths = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: path.join(root, 'config'),
    GEOAISSR_DATA_DIR: path.join(root, 'data'),
  });
  mkdirSync(paths.configDir);
  mkdirSync(paths.dataDir);
  return paths;
}
function game(hour: string) {
  const match = record(hour, [player('seat', viewer.profileId), player('peer', 'peer')]);
  const answer = match.rounds[0]?.answers?.[0];
  if (!answer) throw new Error('Expected a private answer');
  answer.correctCountry = false;
  answer.lat = 52.52;
  answer.lng = 13.405;
  answer.privateGuessTrail = [
    { lat: 1, lng: 2 },
    { lat: answer.lat, lng: answer.lng },
  ];
  answer.privatePinFeedback = { pointsChange: hour === '10' ? 100 : 50, bestEarlierGain: 0 };
  return match;
}
function legacy(countryNameRu: string, fields: Record<string, unknown> = {}) {
  const old = game('10');
  const first = old.rounds[0];
  if (!first) throw new Error('Expected a round');
  const { countryName: _name, ...round } = first;
  return { ...old, version: 2, rounds: [{ ...round, countryNameRu, ...fields }] };
}

for (const source of ['a US region alias', 'an unmapped label without an ID']) {
  test(`a v3 opening with ${source} can be replayed and appended losslessly`, async () => {
    const { matchesFile } = archive();
    const imported = game('10');
    const round = imported.rounds[0];
    if (!round) throw new Error('Expected an opening');
    const alias = source === 'a US region alias';
    const canonical = 'United States of America';
    if (alias) round.countryId = 'USA';
    round.countryName = alias ? 'United States' : '  Unknown  ';
    round.targetLat = 48;
    round.targetLng = -110;
    round.privateOpening = {
      panoId: 'imported',
      heading: 0,
      pitch: 0,
      horizontalFov: 180,
      roundDurationSec: 60,
      attempts: [
        {
          id: 'seat',
          profileId: viewer.profileId,
          exposedAtMs: 1,
          outcome: 'confirmed',
          clockShortened: false,
        },
      ],
    };
    const bytes = JSON.stringify(imported);
    expect(checkValue('matches', imported)).toBe(true);
    writeFileSync(matchesFile, bytes);
    const { records } = readMatchRecords(matchesFile);
    // Without a land resolver the schema alone must retain the unmapped label.
    expect(matchRecordSchema.parse(imported).rounds[0]).toEqual({
      ...round,
      countryName: alias ? canonical : '  Unknown  ',
    });
    expect(records[0]?.rounds[0]).toEqual({ ...round, countryName: canonical });
    const [view] = commonViews(records, [viewer.profileId], 'world', 2);
    if (!view) throw new Error('Expected a replay candidate');
    expect(view).toMatchObject({ countryId: 'USA', countryName: canonical });

    const replay = game('11');
    replay.map = 'dejavu';
    const next = replay.rounds[0];
    if (!next) throw new Error('Expected a replay round');
    next.countryId = view.countryId;
    next.countryName = view.countryName;
    next.targetLat = view.lat;
    next.targetLng = view.lng;
    await appendMatchRecord(matchesFile, replay);
    const lines = readFileSync(matchesFile, 'utf8').trimEnd().split('\n');
    expect(lines[0]).toBe(bytes);
    const appended: unknown = JSON.parse(lines[1] ?? '');
    expect(appended).toMatchObject({ version: 2, rounds: [{ countryNameRu: 'США' }] });
    const history = readMatchRecords(matchesFile).records;
    expect(history).toEqual([...records, replay]);
    expect(getStatisticsOverview(history, viewer, 'self', 0)?.countries).toMatchObject([
      { country: canonical, rounds: 2 },
    ]);
  });
}

test('v3 accepts exact aliases but keeps ID precedence and strict preflight', () => {
  const current = game('10');
  const round = current.rounds[0];
  if (!round) throw new Error('Expected a round');
  const alias = { ...round, countryName: 'United States' };
  const conflict = { ...alias, countryId: 'DEU' };
  const match = {
    ...current,
    plannedRounds: 2,
    playedRounds: 2,
    rounds: [alias, { ...conflict, roundNumber: 2 }],
  };
  expect(matchRecordSchema.parse(match).rounds.map((r) => r.countryName)).toEqual([
    'United States of America',
    'Germany',
  ]);
  for (const fields of [{ countryName: 1 }, { countryNameRu: 'Germany' }, { unexpected: true }]) {
    expect(checkValue('matches', { ...current, rounds: [{ ...conflict, ...fields }] })).toBe(false);
  }
});

for (const source of ['v3 import', 'v2 append']) {
  test(`mixed v2 history and ${source} count one country and one confusion across replays and pins`, async () => {
    const { matchesFile } = archive();
    const old = legacy('Франция');
    const bytes = JSON.stringify(old);
    const current = game('11');
    if (source === 'v3 import')
      writeFileSync(matchesFile, `${bytes}\n${JSON.stringify(current)}\n`);
    else {
      writeFileSync(matchesFile, bytes);
      await appendMatchRecord(matchesFile, current);
    }
    const lines = readFileSync(matchesFile, 'utf8').trimEnd().split('\n');
    expect(lines[0]).toBe(bytes);
    const appended: unknown = JSON.parse(lines[1] ?? '');
    if (source === 'v3 import') {
      expect(appended).toMatchObject({ version: 3, rounds: [{ countryName: 'France' }] });
      expect(lines[1]).not.toContain('countryNameRu');
    } else {
      expect(appended).toMatchObject({ version: 2, rounds: [{ countryNameRu: 'Франция' }] });
      expect(lines[1]).not.toContain('"countryName"');
    }
    const { records, skippedInvalid, skippedNewer } = readMatchRecords(matchesFile);
    expect([records.length, skippedInvalid, skippedNewer]).toEqual([2, 0, 0]);
    expect(records[0]).toEqual(game('10'));
    expect(records[1]).toEqual(current);
    const stats = getStatisticsOverview(records, viewer, 'self', 0);
    expect(stats?.countries).toMatchObject([
      { country: 'France', rounds: 2, mixups: [{ country: 'Germany', count: 2 }] },
    ]);
    expect(stats?.comparisons?.find((row) => row.opponentId === 'all')?.countries).toMatchObject([
      { country: 'France', rounds: 2 },
    ]);
    const best = stats?.pinComparison?.best;
    expect(best).toMatchObject({ country: 'France', pointsChange: 100 });
    if (!best) throw new Error('Expected the v2 highlight');
    expect(
      getStatisticsMatch(records, viewer.profileId, best.matchId)?.rounds[0]?.countryName,
    ).toBe('France');
  });
}

test('the guard sees the exact v2 append and inventory retains legacy labels and journals', async () => {
  const paths = archive();
  const { map: _map, ...row } = legacy('Германия');
  const answer = row.rounds[0]?.answers?.[1];
  if (!answer) throw new Error('Expected a second answer');
  const journal = { steps: [], summary: 'Вижу знак «Берлин»' };
  answer.bot = { journal };
  const first = { ...row, participants: [], version: 1, region: 'airports' };
  const second = { ...legacy('unmapped'), participants: [] };
  const bytes = `${JSON.stringify(first)}\r\n${JSON.stringify(second)}`;
  writeFileSync(paths.matchesFile, bytes);
  const historical = [{ ...first, version: 2, map: 'airports', region: 'world' }, second];
  expect(normalizedInventory(paths).matches).toEqual(historical);

  const current = { ...game('11'), participants: [] };
  const round = current.rounds[0];
  if (!round) throw new Error('Expected a round');
  round.countryName = 'United States of America';
  const { countryName: _name, ...rest } = round;
  const disk = { ...current, version: 2, rounds: [{ ...rest, countryNameRu: 'США' }] };
  const guarded: unknown[] = [];
  const release = installGuard(paths, {
    barrier: new Barrier(),
    beforeProfile() {},
    beforeEnrollment: () => Promise.resolve(),
    project(store, value) {
      guarded.push({ store, value });
      return value;
    },
  });
  try {
    await appendMatchRecord(paths.matchesFile, current);
  } finally {
    release();
  }
  expect(guarded).toEqual([{ store: 'matches', value: disk }]);
  expect(readFileSync(paths.matchesFile, 'utf8').startsWith(`${bytes}\n`)).toBe(true);
  expect(validateFiles(paths).matches).toEqual([first, second, disk]);
  expect(normalizedInventory(paths).matches).toEqual([...historical, disk]);
  const { records } = readMatchRecords(paths.matchesFile);
  expect(records.map((match) => match.rounds[0]?.countryName)).toEqual([
    'Germany',
    'France',
    'United States of America',
  ]);
  expect(records[0]?.rounds[0]?.answers?.[1]?.bot?.journal).toEqual(journal);
  expect(records[2]).toEqual(current);
});

test('append preserves an unmapped label verbatim but refuses a lossy readback before writing', async () => {
  const { matchesFile } = archive();
  const current = game('11');
  const round = current.rounds[0];
  if (!round) throw new Error('Expected a round');
  round.countryName = '  Unknown  ';
  round.targetLat = 0;
  round.targetLng = 0;
  await appendMatchRecord(matchesFile, current);
  const bytes = readFileSync(matchesFile, 'utf8');
  const written: unknown = JSON.parse(bytes);
  expect(written).toMatchObject({ version: 2, rounds: [{ countryNameRu: '  Unknown  ' }] });
  expect(readMatchRecords(matchesFile).records).toEqual([current]);
  const conflict = game('12');
  const invalid = conflict.rounds[0];
  if (!invalid) throw new Error('Expected a round');
  invalid.countryId = 'DEU';
  for (const bad of [conflict, { ...current, unexpected: true }]) {
    const error = await appendMatchRecord(matchesFile, bad).catch((e: unknown) => e);
    expect(error).toMatchObject({ blocker: 'write_rejected' });
    expect(readFileSync(matchesFile, 'utf8')).toBe(bytes);
  }
});

test('v1 splits the airports map before upgrading the country and preserves journal text', () => {
  const { map: _map, ...row } = legacy('Германия');
  const answer = row.rounds[0]?.answers?.[1];
  if (!answer) throw new Error('Expected a second answer');
  const journal = { steps: [], summary: 'Вижу знак «Берлин»' };
  answer.bot = { journal };
  const old = { ...row, version: 1, region: 'airports' };
  const bytes = JSON.stringify(old);
  expect(checkValue('matches', old)).toBe(true);
  const current = matchRecordSchema.parse(old);
  expect(current).toMatchObject({
    version: 3,
    map: 'airports',
    region: 'world',
    rounds: [{ countryName: 'Germany' }],
  });
  expect(current.rounds[0]?.answers?.[1]?.bot?.journal).toEqual(journal);
  expect(JSON.stringify(old)).toBe(bytes);
});

test('known IDs, Natural Earth aliases, ISO territories and land fallback converge without guessing at sea', () => {
  const { matchesFile } = archive();
  const ocean = { targetLat: 0, targetLng: 0 };
  const rounds = [
    legacy('Франция', { countryId: 'DEU' }),
    legacy('США', ocean),
    legacy('Сингапур', ocean),
    legacy('unknown', { ...ocean, countryId: 'iso:SG' }),
    legacy('unknown', { countryId: 'missing' }),
    legacy('  Неизвестно  ', { ...ocean, countryId: 'iso:??' }),
  ].flatMap((row) => row.rounds);
  const bytes = JSON.stringify({
    ...legacy(''),
    rounds: rounds.map((row, index) => ({ ...row, roundNumber: index + 1 })),
    playedRounds: rounds.length,
    plannedRounds: rounds.length,
  });
  writeFileSync(matchesFile, bytes);
  const [match] = readMatchRecords(matchesFile).records;
  expect(match?.rounds.map((r) => r.countryName)).toEqual([
    'Germany',
    'United States of America',
    'Singapore',
    'Singapore',
    'France',
    '  Неизвестно  ',
  ]);
  expect(readFileSync(matchesFile, 'utf8')).toBe(bytes);
});

test('lossless preflight rejects stale, conflicting or dropped fields without changing other store ceilings', () => {
  const old = legacy('Франция');
  const current = game('11');
  const conflict = legacy('Франция', { countryName: 'France' });
  for (const invalid of [
    conflict,
    { ...conflict, version: 3 },
    { ...old, version: 3 },
    { ...current, version: 2 },
  ]) {
    expect(checkValue('matches', invalid)).toBe(false);
    expect(matchRecordSchema.safeParse(invalid).success).toBe(false);
  }
  expect(checkValue('matches', legacy('Франция', { unexpected: true }))).toBe(false);
  expect(checkValue('matches', old)).toBe(true);
  expect(checkValue('matches', current)).toBe(true);
  expect(isNewer('matches', current)).toBe(false);
  expect(isNewer('matches', { version: 4 })).toBe(true);
  expect(isNewer('settings', { version: 3 })).toBe(true);
  expect(writers().find((w) => w.store === 'matches')?.format).toBe('v1+v2');
});

test('snapshot copies legacy bytes; restored preflight and the history reader agree on the target fallback', () => {
  const paths = archive();
  const old = { ...legacy('unmapped'), participants: [] };
  const bytes = `${JSON.stringify(old)}\n`;
  writeFileSync(paths.matchesFile, bytes);
  const stableBuild = 'a'.repeat(64);
  const saved = snapshot(
    paths,
    {
      version: 1,
      installationId: randomUUID(),
      generation: randomUUID(),
      mode: 'live',
      stableBuild,
      profileExpected: false,
      roots: { config: paths.configDir, data: paths.dataDir },
      applied: [],
    },
    stableBuild,
    'pre-adoption',
  );
  const dest = resolveAppPaths({
    GEOAISSR_CONFIG_DIR: path.join(paths.configDir, 'restored'),
    GEOAISSR_DATA_DIR: path.join(paths.dataDir, 'restored'),
  });
  copySnapshot(paths, saved.id, dest);
  expect(readFileSync(dest.matchesFile, 'utf8')).toBe(bytes);
  expect(validateFiles(dest).matches).toEqual([old]);
  const { records } = readMatchRecords(dest.matchesFile);
  expect(records).toMatchObject([{ version: 3, rounds: [{ countryName: 'France' }] }]);
  const inventory = normalizedInventory(dest).matches;
  expect(inventory).toEqual([old]);
  expect(inventory.map(normalizeMatch)).toEqual(records);
});
