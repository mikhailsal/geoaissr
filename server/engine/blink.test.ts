import { expect, test } from 'bun:test';
import { lobbySettingsPatchSchema } from '../../shared/lobby-messages.ts';
import { matchRecordSchema, settingsFileSchema } from '../../shared/storage-schemas.ts';
import { makeRoom, makeSettings, startActiveBotRound } from './reduce-test-fixtures.ts';
import { reduce } from './reduce.ts';
import { buildMatchRecord } from './results.ts';
import { projectView } from './view.ts';

test('only the host sets Blink, which restores movement and remembers its duration across modes', () => {
  const base = makeRoom({ settings: makeSettings({ moveEnabled: false, nmpz: true }) });
  const lobby = reduce(
    base,
    { type: 'player_join', playerId: 'h', secret: 's', name: 'Хост', color: 'p-1', isHost: true },
    0,
  ).state;
  const change = { type: 'update_lobby', playerId: 'h', patch: { blink: true } } as const;
  expect(reduce(lobby, { ...change, playerId: 'g' }, 1).ack).toBe('forbidden');
  const blink = reduce(lobby, change, 2).state;
  expect(projectView(blink, 'h')).toMatchObject({ moveEnabled: true, blinkSeconds: 10 });
  expect(blink.settings.nmpz).toBe(false);
  const patch = lobbySettingsPatchSchema.parse({ blinkSeconds: 5 });
  const custom = reduce(blink, { ...change, patch }, 3).state;
  const stored = settingsFileSchema.parse(custom.settings);
  expect(stored.blinkSeconds).toBe(5);
  const fixed = reduce(custom, { ...change, patch: { nmpz: true } }, 4).state;
  expect(projectView(fixed, 'h').blinkSeconds).toBeUndefined();
  expect(projectView(reduce(fixed, change, 5).state, 'h').blinkSeconds).toBe(5);
  for (const seconds of [0, 1.5, 600]) {
    expect(lobbySettingsPatchSchema.safeParse({ blinkSeconds: seconds }).success).toBe(false);
    expect(settingsFileSchema.safeParse({ ...stored, blinkSeconds: seconds }).success).toBe(false);
  }
});

test('shortening the round leaves time to guess without changing the saved preference', () => {
  const settings = makeSettings({ blink: true, blinkSeconds: 45, roundDurationSec: 30 });
  expect(projectView(makeRoom({ settings }), 'h').blinkSeconds).toBe(29);
  expect(settings.blinkSeconds).toBe(45);
  expect(projectView(makeRoom(), 'h').blinkSeconds).toBeUndefined();
});

const pin = { type: 'set_pin', playerId: 'h', roundNumber: 1, lat: 12, lng: 15 } as const;

test('Blink removes only the camera, even on reconnect, and keeps the existing pin editable', () => {
  const start = startActiveBotRound(makeSettings({ blink: true }));
  const s = reduce(start, pin, 11_000).state;
  expect(projectView(s, 'h', 19_999).active).toMatchObject({
    panoId: 'pano-1',
    blinkEndsAt: 20_000,
    endsAt: 100_000,
  });
  const after = projectView(s, 'h', 20_000).active;
  expect(after).not.toHaveProperty('panoId');
  expect(after).not.toHaveProperty('fakeSceneIndex');
  expect(after).toMatchObject({ myPin: { lat: 12, lng: 15 }, myConfirmed: false, endsAt: 100_000 });
  const moved = reduce(s, { ...pin, lat: 13 }, 21_000);
  expect(moved.ack).toBe('ok');
  expect(projectView(moved.state, 'h', 22_000).active?.myPin).toEqual({ lat: 13, lng: 15 });
  expect(matchRecordSchema.parse(buildMatchRecord(s, 23_000))).toMatchObject({
    moveEnabled: true,
    blinkSeconds: 10,
  });
});

test('a push before or after Blink shortens the answer window independently of visibility', () => {
  const s = startActiveBotRound(
    makeSettings({ blink: true, blinkSeconds: 4, pushEnabled: true, pushSeconds: 7 }),
  );
  for (const now of [11_000, 16_000]) {
    const answer = reduce(s, { ...pin, type: 'submit_guess' }, now);
    expect(answer.ack).toBe('ok');
    const active = projectView(answer.state, 'h', now).active;
    expect(active).toMatchObject({ myConfirmed: true, blinkEndsAt: 14_000, endsAt: now + 7000 });
    expect(Boolean(active?.panoId)).toBe(now < 14_000);
  }
});
