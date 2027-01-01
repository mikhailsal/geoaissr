import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { BotSlotConfig } from '../../shared/storage-schemas.ts';
import { createFakeLocationService } from '../location.ts';
import { stubImageService, TARGET } from './detective/test-helpers.ts';
import { createBotRunner } from './runner.ts';

const detective: BotSlotConfig = {
  id: 'b1',
  name: 'Detective',
  color: 'p-3',
  enabled: true,
  harness: 'claude',
  model: 'haiku',
  effort: 'low',
  playStyle: 'detective',
  moveLimit: 4,
  imageSize: 256,
  budgetSec: 120,
  difficultyPreset: 'amateur',
  personalityPreset: 'neutral',
  personalityText: '',
};

// Value: protects=the actual API and two-role launch paths use the round's language in NMPZ;
// fails_when=runner drops the setting, sends it to the eyes or selects the normal prompt;
// seam=capture prompts at process launch, before any provider or CLI; no_claim=model compliance.
test('NMPZ launches localize the API and brain replies but keep the eyes independent', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-language-roles-'));
  const prompts = new Map<string, string>();
  const runner = createBotRunner({
    runDir: path.join(dir, 'run'),
    childrenFile: path.join(dir, 'children.json'),
    fakeMode: true,
    imageService: stubImageService(),
    locationService: createFakeLocationService(),
    dispatch: () => {},
    buildCustomLaunchSpec: ({ prompt, workDir, role, slot }) => {
      prompts.set(role ?? slot.harness, prompt);
      return { cwd: workDir, cmd: [process.execPath, '-e', 'process.exit(0)'] };
    },
  });
  try {
    runner.startRoundBots({
      matchId: 'm1',
      gen: 1,
      roundNumber: 1,
      moveEnabled: false,
      replyLanguage: 'ar',
      bots: [
        detective,
        { ...detective, id: 'b2', name: 'API', harness: 'api', playStyle: 'intuit' },
      ],
      target: {
        ...TARGET,
        nmpzFrame: {
          url: '/thumb/shared',
          width: 480,
          height: 270,
          heading: 127,
          jpeg: Buffer.from('frame'),
        },
      },
    });
    expect(prompts.get('api')).toContain('in a user message immediately after the tool response');
    for (const role of ['brain', 'api']) {
      expect(prompts.get(role)).toContain('NMPZ');
      expect(prompts.get(role)).toContain('summary and quip in Arabic.');
    }
    expect(prompts.get('eyes')).toContain('Use frame: 1');
    expect(prompts.get('eyes')).not.toContain('Arabic');
  } finally {
    await runner.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
