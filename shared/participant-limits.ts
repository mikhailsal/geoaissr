/** A match needs a human host. Disabled presets use storage, not seats. */
export const MAX_PARTICIPANTS = 12;
export const MAX_HUMANS = 8;
export const MAX_BOTS = MAX_PARTICIPANTS - 1;
export const MAX_SAVED_BOTS = 12;

export function botSeatLimit(humanCount: number): number {
  return Math.max(0, Math.min(MAX_BOTS, MAX_PARTICIPANTS - humanCount));
}
