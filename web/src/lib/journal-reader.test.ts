import { expect, test } from 'bun:test';
import type { RoundResultEntryView } from '$shared/protocol';
import { JournalDetails, type ReaderBot } from './journal-reader';

function entry(id: string): RoundResultEntryView {
  return {
    id,
    name: `Bot ${id}`,
    isAi: true,
    color: 'p-1',
    distanceKm: null,
    lat: null,
    lng: null,
    roundScore: 0,
    rank: 1,
    totalScore: 0,
    wins6h: 0,
    usedDraft: false,
    thumbs: [],
  };
}

function bot(id: string) {
  return { kind: 'live', entry: entry(id) } satisfies ReaderBot;
}

function pending() {
  let finish!: (value: RoundResultEntryView | null) => void;
  const promise = new Promise<RoundResultEntryView | null>((resolve) => {
    finish = resolve;
  });
  return { finish, promise };
}

// Value: protects=one lazy request per tab and opening; fails_when=late responses win across bots
// or overwrite fresh accounting; seam=controlled promises; no_claim=network timing.
test('returning to a slow tab reuses the request and reads the latest metadata', async () => {
  const details = new JournalDetails();
  const slow = pending();
  const a = bot('a');
  const b = bot('b');
  const calls: string[] = [];
  const load = (round: number, id: string) => {
    calls.push(`${round}:${id}`);
    if (id === 'a') return slow.promise;
    return Promise.resolve({ ...entry(id), explanation: 'Second' });
  };
  const first = details.request(a, 3, load);
  expect(calls).toEqual(['3:a']);
  await details.request(b, 3, load);
  await details.request(a, 3, load);
  expect(details.read(a)).toBeUndefined();
  slow.finish({ ...entry('a'), explanation: 'First', costUsd: null });
  await first;
  expect(details.read(b)?.explanation).toBe('Second');
  const updated = { ...a, entry: { ...a.entry, costUsd: 0.5 } };
  await details.request(updated, 3, load);
  expect(details.read(updated)).toMatchObject({ explanation: 'First', costUsd: 0.5 });
  expect(calls).toEqual(['3:a', '3:b']);
});

// Value: protects=scope by opening; fails_when=a stale result for the same id crosses openings;
// seam=controlled promise completion.
test('a delayed result from the previous opening cannot populate a fresh one', async () => {
  const a = bot('a');
  const slow = pending();
  const old = new JournalDetails().request(a, 2, () => slow.promise);
  const fresh = new JournalDetails();
  await fresh.request(a, 3, () => Promise.resolve({ ...entry('a'), explanation: 'New round' }));
  slow.finish({ ...entry('a'), explanation: 'Stale' });
  await old;
  expect(fresh.read(a)?.explanation).toBe('New round');
});

// Value: protects=retry is explicit and scoped to the failed bot; fails_when=failures erase another
// tab or a mismatched card is accepted; seam=stub loader.
test('failed, missing and mismatched details stay failed until a successful retry', async () => {
  const a = bot('a');
  const details = new JournalDetails();
  await details.request(a, 1, () => Promise.reject(new Error('offline')));
  expect(details.read(a)).toBeNull();
  await details.request(bot('b'), 1, () => Promise.resolve(entry('b')));
  await details.request(a, 1, () => Promise.resolve(entry('a')));
  expect(details.read(a)).toBeNull();
  await details.request(a, 1, () => Promise.resolve(entry('b')), true);
  expect(details.read(a)).toBeNull();
  await details.request(a, 1, () => Promise.resolve(null), true);
  expect(details.read(a)).toBeNull();
  const retry = pending();
  const request = details.request(a, 1, () => retry.promise, true);
  expect(details.read(a)).toBeUndefined();
  retry.finish(entry('a'));
  await request;
  expect(details.read(a)?.id).toBe('a');
  expect(details.read(bot('b'))?.id).toBe('b');
});
