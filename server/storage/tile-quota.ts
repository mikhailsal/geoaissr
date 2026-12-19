/** Installation-wide pool shared by single and account rooms. A hold is not a billable request. */
export interface TileLease {
  extend: (count: number) => boolean;
  take: () => boolean;
  release: () => void;
}

export function createTilePool(available: () => number, debit: () => boolean) {
  let held = 0;
  return (count: number): TileLease | undefined => {
    let remaining = 0;
    let closed = false;
    function extend(size: number) {
      if (closed || !Number.isSafeInteger(size) || size <= 0 || held + size > available())
        return false;
      held += size;
      remaining += size;
      return true;
    }
    if (!extend(count)) return;
    return {
      extend,
      take() {
        if (closed || !remaining || held > available() || !debit()) return false;
        remaining--;
        held--;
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
