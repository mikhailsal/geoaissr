import { expect, test } from 'bun:test';
import { getBotToolDefinitions } from './bot-tools.ts';

// Value: protects=tool instructions stay in English even when the host requests other reply languages.
test('bot tools describe all camera modes and nested journal fields in English', () => {
  const normal = getBotToolDefinitions();
  const fixed = getBotToolDefinitions(false);
  const nmpz = getBotToolDefinitions(false, true);
  expect(normal.find((t) => t.name === 'observe')?.description).toContain(
    'north, east, south, west',
  );
  expect(fixed.find((t) => t.name === 'move')?.description).toContain('Movement is disabled');
  expect(nmpz.find((t) => t.name === 'observe')?.description).toContain('single shared NMPZ frame');
  for (const tool of normal.filter((t) => t.name !== 'observe')) {
    expect(JSON.stringify(tool.inputSchema)).toContain('Which visible clue');
  }
  expect(JSON.stringify([normal, fixed, nmpz])).not.toMatch(/\p{Script=Cyrillic}/u);
});
