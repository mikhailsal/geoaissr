import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { loadDatasetWithHash } from './manifest.ts';

const datasetDir = path.resolve(import.meta.dir, '../../docs/evals/dataset');

test('the shipped and built-in manifests expose English country names', () => {
  const { samples } = loadDatasetWithHash(datasetDir);
  expect(samples.find((spot) => spot.id === 'spot-01')?.countryName).toBe('Australia');
  expect(samples.find((spot) => spot.id === 'spot-16')?.countryName).toBe('Russia');
  expect(loadDatasetWithHash(null).samples.map((spot) => spot.countryName)).toEqual([
    'Poland',
    'Japan',
    'Italy',
  ]);
});

test('catalogue features and values have English labels alongside stable ids', () => {
  const label = z.object({ id: z.string().min(1), en: z.string().trim().min(1) });
  const schema = z.object({ features: z.array(label.extend({ values: z.array(label).min(1) })) });
  const { features } = schema.parse(
    JSON.parse(readFileSync(path.join(datasetDir, 'catalog.json'), 'utf8')),
  );
  expect(features).toHaveLength(8);
  const script = features.find((feature) => feature.id === 'script');
  expect(script?.en).toBe('Script');
  expect(script?.values).toContainEqual({ id: 'cyrillic', en: 'Cyrillic' });
});
