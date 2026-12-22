import { randomUUID } from 'node:crypto';
import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { gzipAssetPath, gzipAssetRoot, isClientAsset } from './asset-compression';

function cacheDirectoryExists(dir: string): boolean {
  const info = lstatSync(dir, { throwIfNoEntry: false });
  if (!info) return false;
  if (!info.isDirectory()) throw new Error(`Expected a build cache directory: ${dir}`);
  return true;
}

// Remove only generated variants, never following links outside the build cache.
function clearDirectory(root: string): void {
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const file = path.join(root, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Unexpected build cache link: ${file}`);
    if (entry.isDirectory()) clearDirectory(file);
    else if (/\.(js|css)\.gz$/.test(entry.name)) unlinkSync(file);
  }
}

export function clearVariants(dir: string): void {
  const root = gzipAssetRoot(dir);
  if (cacheDirectoryExists(path.dirname(root)) && cacheDirectoryExists(root)) {
    clearDirectory(root);
  }
}

function prepareDirectory(dir: string, variant: string): void {
  let current = path.dirname(gzipAssetRoot(dir));
  if (!cacheDirectoryExists(current)) mkdirSync(current, { recursive: true });
  for (const part of path.relative(current, path.dirname(variant)).split(path.sep)) {
    current = path.join(current, part);
    if (!cacheDirectoryExists(current)) mkdirSync(current, { recursive: true });
  }
}

// A running server must only see complete gzip streams, even during a rebuild.
function publish(variant: string, compressed: Buffer): void {
  const temp = path.join(path.dirname(variant), `${randomUUID()}.tmp`);
  const fd = openSync(temp, 'wx');
  try {
    try {
      writeFileSync(fd, compressed);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, variant);
  } catch (error) {
    unlinkSync(temp);
    throw error;
  }
}

export function writeVariant(dir: string, file: string, bytes: Buffer): void {
  if (!isClientAsset(dir, file)) return;
  const compressed = gzipSync(bytes, { level: 9 });
  if (compressed.length >= bytes.length) return;
  const variant = gzipAssetPath(dir, file);
  prepareDirectory(dir, variant);
  publish(variant, compressed);
}
