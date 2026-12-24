import { expect, test } from 'bun:test';
import { LockedMount } from './opening-view';

// Value: protects=one authorization per actual constructor, not per reconnect;
// fails_when=socket recovery mints a new nonce, stale acks buy a mount or a reload reuses the last nonce.
test('a locked viewer retries the same pending purchase but only a new mount requests another', async () => {
  const sent: string[] = [];
  const mounts = new LockedMount(({ mountId }) => ({ sent: true, seq: sent.push(mountId) }));
  const fields = {
    matchId: 'm',
    gen: 3,
    roundNumber: 2,
    heading: 42,
    pitch: 0,
    horizontalFov: 180,
  };
  const opening = { fields, viewerId: 'p' };
  const view = { ...fields, viewerId: 'p' };
  const signal = new AbortController().signal;
  const ready = mounts.reserve(opening, signal);
  mounts.reconnect(view);
  expect(sent[1]).toBe(sent[0]);
  mounts.acknowledge(1, false);
  mounts.acknowledge(2, true);
  expect(await ready).toBe(true);
  mounts.reconnect(view);
  expect(sent).toHaveLength(2);
  const reload = mounts.reserve(opening, signal);
  expect(sent[2]).not.toBe(sent[0]);
  mounts.acknowledge(3, false);
  expect(await reload).toBe(false);
});
