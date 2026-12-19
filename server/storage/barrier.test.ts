import { expect, test } from 'bun:test';
import { Barrier } from './barrier.ts';

function latch() {
  let open = () => {};
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

// Value: protects=atomic capture and nested appends; fails_when=queued saves settle before capture; no_claim=filesystem durability.
test('drains nested writes and releases queued saves in order', async () => {
  const barrier = new Barrier();
  const ready = latch(),
    finish = latch();
  const order: string[] = [];
  const first = barrier.withWrite(async () => {
    await ready.wait;
    await barrier.withWrite(async () => {
      await finish.wait;
      order.push('append');
    });
  });
  const copy = barrier.withSnapshot(() => order.push('snapshot'));
  const second = barrier.withWrite(() => order.push('second'));
  const third = barrier.withWrite(() => order.push('third'));
  ready.open();
  await Promise.resolve();
  expect(order).toEqual([]);
  finish.open();
  await Promise.all([first, copy, second, third]);
  expect(order).toEqual(['append', 'snapshot', 'second', 'third']);
});

// Value: protects=one deadline for draining and copying; fails_when=expired snapshots publish or lose queued saves; no_claim=real disk timing.
test('the drain consumes the capture budget', async () => {
  let now = 0;
  const barrier = new Barrier(() => now);
  const gate = latch();
  const first = barrier.withWrite(() => gate.wait);
  let copied = false;
  const copy = barrier.withSnapshot(() => {
    copied = true;
  });
  const save = barrier.withWrite(() => 42);
  now = 5001;
  gate.open();
  await first;
  expect(await copy.catch((error: unknown) => error)).toMatchObject({ code: 'GEO_BACKUP_FAILED' });
  expect(copied).toBe(false);
  expect(await save).toBe(42);
});
