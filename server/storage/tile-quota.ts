/** Installation-wide pool shared by single and account rooms. A hold is not a billable request. */
export interface TileLease {
  take: (repeat: boolean) => boolean;
  release: () => void;
}

export function createTilePool(available: () => number, debit: () => boolean) {
  let held = 0;
  return (count: number): TileLease | undefined => {
    if (!Number.isSafeInteger(count) || count <= 0 || held + count > available()) return;
    held += count;
    let remaining = count;
    let closed = false;
    return {
      take(repeat) {
        // Reconnecting cannot take another viewer's (or another room's) first load.
        if (closed || (!repeat && !remaining) || held + Number(repeat) > available()) return false;
        if (!debit()) return false;
        if (!repeat) {
          remaining--;
          held--;
        }
        return true;
      },
      release() {
        held -= remaining;
        remaining = 0;
        closed = true;
      },
    };
  };
}
