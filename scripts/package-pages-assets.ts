import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ASSET_BUILD_FILE, PAGES_ASSET_DIRECTORIES } from '../shared/build-assets.ts';

const dist = resolve(import.meta.dir, '../web/dist');
const site = resolve(import.meta.dir, '../dist/pages');
const build = (await readFile(resolve(dist, ASSET_BUILD_FILE), 'utf8')).trim();
if (!/^[a-f0-9]{64}$/.test(build)) throw new Error('Invalid client asset build ID');

const destination = resolve(site, build);
await mkdir(destination, { recursive: true });
for (const directory of PAGES_ASSET_DIRECTORIES) {
  await cp(resolve(dist, directory), resolve(destination, directory), { recursive: true });
}
await writeFile(resolve(destination, ASSET_BUILD_FILE), build);
await writeFile(
  resolve(site, 'index.html'),
  '<!doctype html><title>GeoAIssr static assets</title>\n',
);

console.log('Pages client build ' + build);
