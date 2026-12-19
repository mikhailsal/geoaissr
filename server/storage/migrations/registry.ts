import { readFileSync } from 'node:fs';
import type { AppPaths } from '../../paths.ts';
import { canonical, fail, sha256, type Descriptor } from '../identity.ts';

export interface Migration {
  id: string;
  from: number;
  to: number;
  up: (paths: AppPaths) => void;
  down: ((paths: AppPaths) => void) | null;
}

// Each immutable module supplies its own URL. Legacy v1/v2 is the empty baseline.
export function register(module: Migration, url: string) {
  const { id, from, to } = module;
  const descriptor = { id, from, to, digest: sha256(readFileSync(new URL(url))) };
  return { descriptor, up: module.up, down: module.down };
}

export const migrations: ReturnType<typeof register>[] = [];
export const history = migrations.map((m) => m.descriptor);

export function assertChain(chain: Descriptor[]): void {
  const ids = new Set<string>();
  let previous: number | undefined;
  for (const step of chain) {
    if (
      ids.has(step.id) ||
      step.to <= step.from ||
      (previous !== undefined && previous !== step.from)
    )
      fail('divergent');
    ids.add(step.id);
    previous = step.to;
  }
}

export function transition(from: Descriptor[], to: Descriptor[]) {
  assertChain(from);
  assertChain(to);
  const common = Math.min(from.length, to.length);
  if (canonical(from.slice(0, common)) !== canonical(to.slice(0, common))) fail('divergent');
  const reverse = from.length > to.length;
  const steps = reverse ? from.slice(common).reverse() : to.slice(common);
  return { reverse, steps };
}

export function requireHistory(applied: Descriptor[]): void {
  if (transition(applied, history).steps.length) fail('divergent');
}
