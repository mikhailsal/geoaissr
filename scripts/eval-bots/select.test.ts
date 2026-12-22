import { expect, test } from 'bun:test';
import { EvalArgsError } from './args.ts';
import { loadDatasetWithHash } from './manifest.ts';
import { selectSamples } from './select.ts';

const SAMPLES = loadDatasetWithHash(null).samples;
const base = { spotIds: [] as string[], limit: null, dry: true, nmpz: false };

test('--spot selects spots by manifest id and keeps manifest order', () => {
  expect(selectSamples(SAMPLES, base)).toHaveLength(3);
  const picked = selectSamples(SAMPLES, { ...base, spotIds: ['sample-milan', 'sample-warsaw'] });
  expect(picked.map((s) => s.id)).toEqual(['sample-warsaw', 'sample-milan']);
  expect(selectSamples(SAMPLES, { ...base, limit: 2 })).toHaveLength(2);
});

test('an unknown spot id is a GEO_INVALID_ARGS problem', () => {
  expect(() => selectSamples(SAMPLES, { ...base, spotIds: ['nope'] })).toThrow(EvalArgsError);
});

test('live runs reject spots without frames', () => {
  expect(() => selectSamples(SAMPLES, { ...base, dry: false })).toThrow(EvalArgsError);
});

// Value: protects=real compass data is never fabricated and --limit applies to eligible data; fails_when=an unknown heading reaches an NMPZ bot; seam=sample selection.
test('NMPZ skips unknown headings by default and rejects an explicitly selected unknown heading', () => {
  const imagePaths: [string, string, string, string] = ['0.jpg', '1.jpg', '2.jpg', '3.jpg'];
  const item = { countryNameRu: 'Польша', lat: 1, lng: 2, imagePaths };
  const samples = [
    { ...item, id: 'unknown', headingDeg: null },
    { ...item, id: 'first', headingDeg: 0 },
    { ...item, id: 'second', headingDeg: 90 },
  ];
  const opts = { ...base, dry: false, nmpz: true };
  expect(selectSamples(samples, { ...opts, limit: 1 }).map((s) => s.id)).toEqual(['first']);
  expect(() => selectSamples(samples, { ...opts, spotIds: ['unknown'] })).toThrow('unknown');
  expect(() => selectSamples(samples.slice(0, 1), opts)).toThrow('known headingDeg');
});
