import { defineConfig, type Plugin } from 'vite';
import { createHash } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { gzipSync } from 'node:zlib';
import { gzipAssetPath, isClientAsset } from './server/net/asset-compression';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import path from 'node:path';
import { version } from './package.json';
import {
  ASSET_BUILD_FILE,
  ORBIT_ENGINE_BOOTSTRAP,
  PAGES_ASSET_DIRECTORIES,
} from './shared/build-assets';

// Remove only generated variants, never following links outside the build cache.
function clearVariants(root: string): void {
  const info = lstatSync(root, { throwIfNoEntry: false });
  if (!info) return;
  if (!info.isDirectory()) throw new Error(`Expected a build cache directory: ${root}`);
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const file = path.join(root, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Unexpected build cache link: ${file}`);
    if (entry.isDirectory()) clearVariants(file);
    else if (/\.(js|css)\.gz$/.test(entry.name)) unlinkSync(file);
  }
}

function writeVariant(dir: string, file: string, bytes: Buffer): void {
  if (!isClientAsset(dir, file)) return;
  const compressed = gzipSync(bytes, { level: 9 });
  if (compressed.length >= bytes.length) return;
  const variant = gzipAssetPath(dir, file);
  mkdirSync(path.dirname(variant), { recursive: true });
  writeFileSync(variant, compressed, { flag: 'wx' });
}

function buildAssetId(): Plugin {
  return {
    name: 'asset-build-id',
    apply: 'build',
    generateBundle(_, bundle) {
      const engineSource = path.resolve(__dirname, 'web/src/lib/orbit/engine.ts');
      const engine = Object.values(bundle).find(
        (file) => file.type === 'chunk' && file.facadeModuleId === engineSource,
      );
      if (engine?.type !== 'chunk' || !engine.exports.includes('StageEngine')) {
        this.error('The local avatar renderer chunk is missing from the client build');
      }
      this.emitFile({
        type: 'asset',
        fileName: ORBIT_ENGINE_BOOTSTRAP.slice(1),
        source: 'export { StageEngine } from ' + JSON.stringify('./' + engine.fileName) + ';\n',
      });
    },
    writeBundle({ dir }) {
      if (!dir) return;
      clearVariants(path.resolve(dir, '../.gzip-assets'));
      const hash = createHash('sha256');
      for (const folder of PAGES_ASSET_DIRECTORIES) {
        const root = path.join(dir, folder);
        for (const name of readdirSync(root, { recursive: true, encoding: 'utf8' }).sort()) {
          const file = path.join(root, name);
          if (!statSync(file).isFile()) continue;
          hash.update(folder + '/' + name.split(path.sep).join('/') + '\0');
          const bytes = readFileSync(file);
          hash.update(createHash('sha256').update(bytes).digest());
          writeVariant(dir, file, bytes);
        }
      }
      writeFileSync(path.join(dir, ASSET_BUILD_FILE), hash.digest('hex'));
    },
  };
}

export default defineConfig({
  root: path.resolve(__dirname, 'web'),
  plugins: [svelte(), buildAssetId()],
  experimental: {
    // The HTML belongs to the game origin. Modules and CSS can be served by either origin.
    renderBuiltUrl: (_filename, { hostType }) =>
      hostType === 'html' ? undefined : { relative: true },
  },
  define: { 'import.meta.env.APP_VERSION': JSON.stringify(version) },
  resolve: {
    alias: {
      $shared: path.resolve(__dirname, 'shared'),
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'web/dist'),
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    // Keep Vite's default exclusions and hide the sibling cache in development too.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.gzip-assets/**'] },
    proxy: {
      '/ws': {
        target: `ws://127.0.0.1:${process.env.GEOAISSR_BACKEND_PORT ?? '5174'}`,
        ws: true,
      },
      '/thumb': `http://127.0.0.1:${process.env.GEOAISSR_BACKEND_PORT ?? '5174'}`,
      '/api/statistics': `http://127.0.0.1:${process.env.GEOAISSR_BACKEND_PORT ?? '5174'}`,
      '/healthz': `http://127.0.0.1:${process.env.GEOAISSR_BACKEND_PORT ?? '5174'}`,
      '/fake-pano': `http://127.0.0.1:${process.env.GEOAISSR_BACKEND_PORT ?? '5174'}`,
    },
  },
});
