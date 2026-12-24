import { expect, test } from 'bun:test';
import type { RoundResultEntryView } from '$shared/protocol';
import { JournalBudget, JournalDetails, type ReaderBot } from './journal-reader';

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

function manualBudget() {
  let now = 0;
  const timers = new Map<() => void, number>();
  const budget = new JournalBudget({
    now: () => now,
    after(ms, run) {
      timers.set(run, now + ms);
      return () => {
        timers.delete(run);
      };
    },
  });
  function advance(ms: number) {
    now += ms;
    for (const [run, deadline] of timers) {
      if (deadline > now) continue;
      timers.delete(run);
      run();
    }
  }
  return { budget, advance, timers };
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
  const { budget, advance } = manualBudget();
  const details = new JournalDetails(budget);
  await details.request(a, 1, () => Promise.reject(new Error('offline')));
  expect(details.read(a)).toBeNull();
  await details.request(bot('b'), 1, () => Promise.resolve(entry('b')));
  await details.request(a, 1, () => Promise.resolve(entry('a')));
  expect(details.read(a)).toBeNull();
  await details.request(a, 1, () => Promise.resolve(entry('b')), true);
  expect(details.read(a)).toBeNull();
  await details.request(a, 1, () => Promise.resolve(null), true);
  expect(details.read(a)).toBeNull();
  advance(500);
  const retry = pending();
  const request = details.request(a, 1, () => retry.promise, true);
  expect(details.read(a)).toBeUndefined();
  retry.finish(entry('a'));
  await request;
  expect(details.read(a)?.id).toBe('a');
  expect(details.read(bot('b'))?.id).toBe('b');
});

// Value: protects=legacy pins; fails_when=the adapter drops coordinates or invents a missing pin.
test('legacy answers retain saved coordinates or a missing pin', () => {
  const details = new JournalDetails();
  const saved = { ...entry('a'), lat: 0, lng: -73.25 };
  expect(details.read({ kind: 'legacy', entry: saved })).toMatchObject({ lat: 0, lng: -73.25 });
  expect(details.read({ kind: 'legacy', entry: entry('b') })).toMatchObject({
    lat: null,
    lng: null,
  });
});

// Value: protects=immediate burst and latest selection; fails_when=skipped tabs consume slots
// or an accounting refresh postpones the visible card; seam=manual request clock.
test('a rapid sweep loads only the selected tab at the next free slot', async () => {
  const { budget, advance, timers } = manualBudget();
  const details = new JournalDetails(budget);
  const calls: string[] = [];
  const load = (_round: number, id: string) => {
    calls.push(id);
    return Promise.resolve(entry(id));
  };
  const burst = ['a', 'b', 'c', 'd'].map((id) => details.request(bot(id), 1, load));
  expect(calls).toEqual(['a', 'b', 'c', 'd']);
  await Promise.all(burst);
  const skipped = details.request(bot('e'), 1, load);
  advance(300);
  const current = details.request(bot('f'), 1, load);
  await skipped;
  advance(199);
  await details.request(bot('f'), 1, load);
  expect(timers.size).toBe(1);
  expect(calls).toEqual(['a', 'b', 'c', 'd']);
  advance(1);
  await current;
  expect(details.read(bot('f'))?.id).toBe('f');
  expect(calls).toEqual(['a', 'b', 'c', 'd', 'f']);
  const revisit = details.request(bot('e'), 1, load);
  expect(timers.size).toBe(1);
  advance(500);
  await revisit;
  expect(calls).toEqual(['a', 'b', 'c', 'd', 'f', 'e']);
});

// Value: protects=no stale work when switching back or closing; seam=shared browser budget.
test('cached tabs and close cancel pending sends without losing failures or resetting the burst', async () => {
  const { budget, advance, timers } = manualBudget();
  const details = new JournalDetails(budget);
  const calls: string[] = [];
  const load = (_round: number, id: string) => {
    calls.push(id);
    return Promise.resolve(id === 'a' ? null : entry(id));
  };
  for (const id of ['a', 'b', 'c', 'd']) await details.request(bot(id), 1, load);
  const retry = details.request(bot('a'), 1, load, true);
  expect(details.read(bot('a'))).toBeUndefined();
  await details.request(bot('b'), 1, load);
  await retry;
  expect(details.read(bot('a'))).toBeNull();
  expect(timers.size).toBe(0);
  const stale = details.request(bot('e'), 1, load);
  expect(timers.size).toBe(1);
  details.cancelWait();
  await stale;
  expect(timers.size).toBe(0);
  const fresh = new JournalDetails(budget).request(bot('f'), 2, load);
  expect(calls).toEqual(['a', 'b', 'c', 'd']);
  advance(500);
  await fresh;
  expect(calls).toEqual(['a', 'b', 'c', 'd', 'f']);
});
