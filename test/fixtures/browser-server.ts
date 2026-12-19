import { existsSync } from 'node:fs';
import path from 'node:path';
import { parseStartArgs } from '../../server/cli/preflight.ts';
import { startGeoServer } from '../../server/cli/start.ts';
import { resolveAppPaths } from '../../server/paths.ts';
import { initInstallation } from '../../server/storage/installation.ts';
import { COUNTDOWN_MS } from '../../shared/round-timing.ts';

// This entrypoint is exclusively for startIsolatedFakeServer's owned test directories.
const port = Bun.argv[2];
if (!process.env.GEOAISSR_CONFIG_DIR || !process.env.GEOAISSR_DATA_DIR || !port) {
  throw new Error('Browser fixture requires explicit config/data directories and a port.');
}
if (!existsSync(path.resolve(import.meta.dir, '../../web/dist/index.html'))) {
  throw new Error('Build the browser client before starting the fixture server.');
}
const flags = ['--fake', '--no-tunnel', '--no-open'];
const cli =
  port === '0' ? { ...parseStartArgs(flags), port: 0 } : parseStartArgs([...flags, '--port', port]);
const paths = resolveAppPaths();
if (!existsSync(paths.stateFile) && !existsSync(paths.pairFile)) {
  initInstallation(paths, 'rehearsal');
}
// The same production startup API is used by dev.ts; globalSetup has already built assets.
await startGeoServer(cli, {
  syntheticPanorama:
    process.env.GEOAISSR_FIXTURE_NMPZ_TILES === '1'
      ? { imageWidth: 13312, imageHeight: 6656, heading: 0 }
      : undefined,
  timing:
    process.env.GEOAISSR_FIXTURE_SHORT_ROUND_INTRO === '1'
      ? { roundIntroMs: 1_000, countdownMs: COUNTDOWN_MS }
      : undefined,
  skipClientBuild: true,
  rehearsal: true,
  installProcessHandlers: true,
  pagesAssetBase: process.env.GEOAISSR_FIXTURE_ASSET_BASE,
});
