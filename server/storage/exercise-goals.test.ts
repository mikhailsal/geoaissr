import { expect, test } from 'bun:test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluateGoal, goalFields } from '../../shared/match-goals.ts';
import { child, contents, copyBuild } from './admission-fixture.ts';
import { exercise } from './exercise.ts';
import { readMatchRecords } from './matches.ts';
import { disposable, pathsAt, read } from './recovery-fixture.ts';

// Value: protects=realistic post-admission goal writes; fails_when=proof uses only legacy defaults or inconsistent outcomes; no_claim=engine transitions.
test('proof persists both growth choices and replayable dynamic outcomes', async () => {
  await disposable(async (root) => {
    const paths = pathsAt(root);
    const seeded = await exercise(paths, 'seed', null);
    const played = await exercise(paths, 'play', seeded);
    const settings = read(paths.settingsFile) as Record<string, unknown>;
    expect(settings).toMatchObject({
      winCondition: 'damage',
      scoreTarget: 150_000,
      startingHealth: 5000,
      roundGrowthEnabled: true,
      otherGoalGrowth: {
        roundGrowthEnabled: false,
        roundGrowthPercent: 7,
        roundGrowthStartRound: 4,
      },
    });
    const { records } = readMatchRecords(paths.matchesFile);
    expect(records).toHaveLength(51);
    const goals = records.filter((record) => record.winCondition !== undefined);
    expect(goals.map((record) => record.winCondition)).toEqual(['score', 'damage']);
    expect(goals[0]?.cameraSchedule).toHaveLength(21);
    expect(goals[0]?.completed).toBe(false);
    expect(goals[1]?.completed).toBe(true);
    for (const record of goals) {
      const progress = evaluateGoal(
        goalFields(record),
        record.rounds.map((round) => ({
          roundNumber: round.roundNumber,
          entries: round.answers ?? [],
        })),
      );
      expect(record.completed).toBe(progress.complete);
      expect(progress.damage).toEqual(record.damage);
    }
    expect(await exercise(paths, 'verify', played)).toEqual(played);
    delete settings.otherGoalGrowth;
    writeFileSync(paths.settingsFile, JSON.stringify(settings));
    expect(await exercise(paths, 'verify', played).catch((e: unknown) => e)).toMatchObject({
      blocker: 'exercise_mismatch',
    });
  });
});

// Value: protects=refusal before a guarded live migration; fails_when=a reader drops even one new field yet gets a receipt; no_claim=unguarded downgrades.
test.each([
  ['replyLanguage', 'settingsFileSchema', '.omit({ replyLanguage: true })'],
  ['otherGoalGrowth', 'settingsFileSchema', '.omit({ otherGoalGrowth: true })'],
  ['completed', 'matchRecordSchema', '.transform(({ completed, ...rest }) => rest)'],
] as const)('proof rejects a stable reader that drops %s', async (_, schema, projection) => {
  await disposable((root) => {
    const stable = join(root, 'reader');
    const source = join(root, 'source');
    const backup = join(root, 'backups');
    copyBuild(stable);
    const file = join(stable, 'server/storage/preflight-schemas.ts');
    const original = readFileSync(file, 'utf8');
    const reader = original.replace(`: ${schema},`, `: ${schema}${projection},`);
    expect(reader).not.toBe(original);
    writeFileSync(file, reader);
    expect(child(stable, source, backup, 'init').status).toBe(0);
    const before = contents(source);
    const proof = child(process.cwd(), source, backup, 'prove', '--target', stable);
    expect(proof).toMatchObject({ status: 2, output: { ok: false, blockers: ['lossy'] } });
    expect(existsSync(join(backup, 'proofs'))).toBe(false);
    expect(contents(source)).toEqual(before);
  });
});
