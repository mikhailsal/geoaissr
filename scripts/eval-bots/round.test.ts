import { expect, spyOn, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as launch from '../../server/bots/runner-launch.ts';
import { runEvalRound, type RoundSettings } from './round.ts';

const settings: RoundSettings = {
  harness: 'claude',
  dry: true,
  budgetSec: 60,
  moveLimit: 0,
  imageSize: 400,
  nmpz: true,
};

// Value: protects=an abort during asynchronous frame preparation never starts a bot, even briefly.
test('NMPZ eval cancelled while preparing the image skips launch and cleans up', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'geo-eval-abort-'));
  const start = spyOn(launch, 'launchBotProcess');
  const opts = {
    root,
    settings,
    runName: 'abort',
    repeat: 1,
    sample: { id: 'test', lat: 51, lng: 21, countryNameRu: 'Польша' },
  };
  try {
    // Positive control: observe a real dry-run launch, never a CLI or provider.
    expect(await runEvalRound({ ...opts, signal: new AbortController().signal })).not.toBeNull();
    expect(start).toHaveBeenCalledTimes(1);
    start.mockClear();
    const controller = new AbortController();
    const result = runEvalRound({ ...opts, signal: controller.signal });
    expect(readdirSync(root)).toHaveLength(1);
    controller.abort();
    expect(await result).toBeNull();
    expect(readdirSync(root)).toHaveLength(0);
    expect(start).not.toHaveBeenCalled();
  } finally {
    start.mockRestore();
    rmSync(root, { recursive: true, force: true });
  }
});
