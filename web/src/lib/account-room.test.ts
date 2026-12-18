import { expect, test } from 'bun:test';
import { createDirectoryRefresh } from './account-room';

test('directory ticks share a slow reply and resume after it settles', async () => {
  let calls = 0;
  let release!: () => void;
  const slow = new Promise<void>((resolve) => {
    release = resolve;
  });
  let applied = 0;
  const { poll } = createDirectoryRefresh(async () => {
    const generation = ++calls;
    await slow;
    if (generation === calls) applied = generation;
  });
  const first = poll();
  expect(poll()).toBe(first);
  expect(poll()).toBe(first);
  release();
  await first;
  expect(applied).toBe(1);
  await poll();
  expect(applied).toBe(2);
});

test('an explicit directory refresh supersedes a poll and stays protected when it finishes late', async () => {
  const releases: (() => void)[] = [];
  const { refresh, poll } = createDirectoryRefresh(
    () =>
      new Promise<void>((resolve) => {
        releases.push(resolve);
      }),
  );
  const old = poll();
  const fresh = refresh();
  expect(releases).toHaveLength(2);
  releases[0]?.();
  await old;
  expect(poll()).toBe(fresh);
  releases[1]?.();
  await fresh;
});
