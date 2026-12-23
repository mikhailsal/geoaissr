/** Reuse an idle worker or grow the pool before sharing a busy one. */
export function availableWorker<T extends { users: number }>(
  workers: readonly T[],
  limit: number,
): T | undefined {
  // The lobby mounts the viewer first. Favor newer workers on ties so the
  // largest, often gesturing figure doesn't also get the extra seat.
  const lightest = workers.reduce((a, b) => (a.users < b.users ? a : b));
  return lightest.users > 0 && workers.length < limit ? undefined : lightest;
}
