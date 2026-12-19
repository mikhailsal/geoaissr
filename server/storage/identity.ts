import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync,
  fsyncSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { GeoError, type ErrorCode } from '../errors.ts';

export const hashSchema = z.string().regex(/^[0-9a-f]{64}$/);
const absolute = z.string().refine((s) => path.isAbsolute(s) && path.resolve(s) === s);
export const rootsSchema = z.object({ config: absolute, data: absolute }).strict();
export type Roots = z.infer<typeof rootsSchema>;
export const descriptorSchema = z
  .object({
    id: z.string().regex(/^[\w.-]+$/),
    from: z.number().int().nonnegative(),
    to: z.number().int().positive(),
    digest: hashSchema,
  })
  .strict();
export type Descriptor = z.infer<typeof descriptorSchema>;
export const pairSchema = z
  .object({
    version: z.literal(1),
    installationId: z.string().uuid(),
    generation: z.string().uuid(),
  })
  .strict();
export const stateSchema = pairSchema
  .extend({
    mode: z.enum(['live', 'rehearsal']),
    stableBuild: hashSchema,
    profileExpected: z.boolean(),
    receiptId: hashSchema.optional(),
    roots: rootsSchema,
    controlRoot: absolute.optional(),
    applied: z.array(descriptorSchema),
  })
  .refine((s) => (s.mode === 'live' ? !!s.controlRoot : !s.controlRoot && !s.receiptId));
export type State = z.infer<typeof stateSchema>;
export const activeSchema = pairSchema
  .omit({ version: true })
  .extend({ roots: rootsSchema, build: hashSchema });
export type Active = z.infer<typeof activeSchema>;

export class StorageError extends GeoError {
  constructor(
    readonly blocker: string,
    code: ErrorCode,
    readonly counts?: Record<string, number>,
  ) {
    super({
      code,
      causeDetail: counts ? blocker + ' ' + JSON.stringify(counts) : blocker,
      what: blocker === 'write_rejected' ? 'не удалось сохранить изменения' : undefined,
    });
  }
}

export function fail(
  blocker: string,
  code: ErrorCode = 'GEO_STORAGE_INCOMPATIBLE',
  counts?: Record<string, number>,
): never {
  throw new StorageError(blocker, code, counts);
}
export function recovery(blocker: string): never {
  return fail(blocker, 'GEO_STORAGE_RECOVERY_REQUIRED');
}

export function byteOrder(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

// Serialize keys directly. JSON.stringify on a sorted object would reorder integer-like keys.
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map((v: unknown) => canonical(v)).join(',') + ']';
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return (
      '{' +
      Object.keys(obj)
        .sort(byteOrder)
        .map((k) => JSON.stringify(k) + ':' + canonical(obj[k]))
        .join(',') +
      '}'
    );
  }
  if (value === undefined || (typeof value === 'number' && !Number.isFinite(value)))
    fail('corrupt');
  return JSON.stringify(value);
}
export function sha256(bytes: string | Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}
export function digest(value: unknown): string {
  return sha256(canonical(value));
}

export const checkout = path.resolve(import.meta.dir, '../..');
export function buildFiles(dir = checkout) {
  const files: [string, string][] = [];
  function visit(relative: string, directory?: boolean) {
    const file = path.join(dir, relative);
    const stat = lstatSync(file);
    if (stat.isDirectory() && directory !== false) {
      const names = readdirSync(file);
      if (directory && !names.length) fail('unknown_build');
      for (const name of names) visit(relative + '/' + name);
    } else if (stat.isFile() && !directory) files.push([relative, sha256(readFileSync(file))]);
    else fail('unknown_build');
  }
  try {
    visit('bun.lock', false);
    visit('package.json', false);
    visit('server', true);
    visit('shared', true);
    return files.sort(([a], [b]) => byteOrder(a, b));
  } catch {
    return fail('unknown_build');
  }
}

export function buildId(dir = checkout): string {
  return digest(buildFiles(dir));
}

export function readJson<T extends z.ZodTypeAny>(file: string, schema: T): z.output<T> {
  try {
    if (!lstatSync(file).isFile()) recovery('corrupt');
    return schema.parse(JSON.parse(readFileSync(file, 'utf8'))) as z.output<T>;
  } catch (error) {
    return recovery((error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'corrupt');
  }
}
export function syncDir(dir: string): void {
  const fd = openSync(dir, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
export function writeJson(file: string, value: unknown): void {
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(tmp, JSON.stringify(value) + '\n', { flag: 'wx', mode: 0o600, flush: true });
    renameSync(tmp, file);
    syncDir(path.dirname(file));
  } finally {
    rmSync(tmp, { force: true });
  }
}
