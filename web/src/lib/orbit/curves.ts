/** Curves the choreography is written in. */

export function smooth(n: number): number {
  const c = Math.max(0, Math.min(1, n));
  return c * c * (3 - 2 * c);
}

export type Key = readonly [at: number, value: number];

/** A value that eases through `[time, value]` keys. */
export function track(u: number, ...keys: Key[]): number {
  let from: Key | undefined;
  for (const key of keys) {
    if (u < key[0]) {
      if (!from) return key[1];
      return from[1] + (key[1] - from[1]) * smooth((u - from[0]) / (key[0] - from[0]));
    }
    from = key;
  }
  return from?.[1] ?? 0;
}

/** Rises from 0 at `start` to 1 at `peak`, stays there until `hold`, and is back at 0 by `end`. */
export const pulse = (u: number, start: number, peak: number, hold: number, end: number): number =>
  track(u, [start, 0], [peak, 1], [hold, 1], [end, 0]);

/** Height of a ballistic hop between take-off and landing, from 0 to 1 at the top. */
export function hop(u: number, takeoff: number, landing: number): number {
  const t = (u - takeoff) / (landing - takeoff);
  return t <= 0 || t >= 1 ? 0 : 4 * t * (1 - t);
}
