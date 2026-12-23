import { detectAllHarnesses } from '../bots/adapters/index.ts';
import { cacheVersionProbes } from '../bots/adapters/shared.ts';
import { attachApiCatalog } from '../bots/api-catalog/index.ts';
import { FAKE_HARNESS_CATALOG } from '../dev/fake.ts';
import { buildInitialSettings, collectHarnessVersionWarnings } from './start-runtime.ts';
import type { PipelineBuildOpts } from './start-transport.ts';

export function startupSettings({ cli, deps, paths }: PipelineBuildOpts, onApiChange: () => void) {
  const probe = cacheVersionProbes(deps.probe);
  const availableHarnesses = collectHarnessVersionWarnings(
    cli.fake ? FAKE_HARNESS_CATALOG : detectAllHarnesses(probe),
    paths.harnessVerifiedFile,
    cli.fake,
    probe,
  );
  if (!cli.fake) attachApiCatalog(availableHarnesses, onApiChange);
  const { settings, settingsOutcomeStatus, settingsNotice } = buildInitialSettings({
    settingsFile: paths.settingsFile,
    cli,
    availableHarnesses,
    fakeMode: cli.fake,
  });
  return { settings, settingsOutcomeStatus, settingsNotice, availableHarnesses };
}
