import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { gzipAssetPath } from './asset-compression.ts';
import { clearVariants, writeVariant } from './asset-variants.ts';

function emit(dir: string, name: string) {
  const file = join(dir, 'assets', name);
  const bytes = Buffer.from(`/* ${dir}/${name} */\n`.repeat(64));
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(file, bytes);
  writeVariant(dir, file, bytes);
  return { file, bytes, variant: gzipAssetPath(dir, file) };
}

test('build gzips entry, worker and CSS and isolates cleanup by output', () => {
  const root = mkdtempSync(join(tmpdir(), 'geo-variants-'));
  try {
    const dist = join(root, 'dist');
    const sibling = emit(join(root, 'preview'), 'index-app.js');
    const names = ['index-app.js', 'worker-avatar.js', 'index-app.css'];
    const assets = names.map((name) => emit(dist, name));
    for (const { bytes, variant } of assets) {
      const compressed = readFileSync(variant);
      expect(compressed.length).toBeLessThan(bytes.length);
      expect(gunzipSync(compressed)).toEqual(bytes);
    }

    clearVariants(dist);
    for (const { file, bytes, variant } of assets) {
      expect(existsSync(variant)).toBe(false);
      expect(readFileSync(file)).toEqual(bytes);
    }
    expect(gunzipSync(readFileSync(sibling.variant))).toEqual(sibling.bytes);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
