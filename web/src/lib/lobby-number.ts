/**
 * Reads a lobby number field and clamps it to the field's own `min` and `max`. Writes the accepted
 * value back into the field; an empty or broken entry restores `current` and gives null.
 */
export function readLobbyNumber(
  input: HTMLInputElement,
  current: number,
  integer: boolean,
): number | null {
  const value = input.valueAsNumber;
  if (!Number.isFinite(value)) {
    input.value = String(current);
    return null;
  }
  const max = input.max === '' ? Infinity : Number(input.max);
  const accepted = Math.max(Number(input.min), Math.min(max, integer ? Math.trunc(value) : value));
  input.value = String(accepted);
  return accepted;
}
