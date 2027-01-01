import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDefaultSettings } from '../../shared/storage-schemas.ts';
import { loadSettings, saveSettings } from './settings.ts';

// Value: protects=existing host preferences; fails_when=old settings trigger recovery, a version bump or loss of the chosen language.
test('a version 2 file without replyLanguage defaults to English and saves the new choice in place', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-language-'));
  try {
    const file = path.join(dir, 'settings.json');
    expect(loadSettings(file).value.replyLanguage).toBe('en');
    const { replyLanguage: _language, ...previous } = createDefaultSettings();
    writeFileSync(file, JSON.stringify({ ...previous, version: 2, rounds: 7 }));
    const loaded = loadSettings(file);
    expect(loaded.status).toBe('ok');
    expect(loaded.value).toMatchObject({ version: 2, rounds: 7, replyLanguage: 'en' });
    saveSettings(file, { ...loaded.value, replyLanguage: 'ar' }, loaded.status);
    expect(loadSettings(file)).toMatchObject({
      status: 'ok',
      value: { version: 2, rounds: 7, replyLanguage: 'ar' },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
