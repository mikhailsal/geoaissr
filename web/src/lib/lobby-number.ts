import { botSeatLimit, MAX_PARTICIPANTS, MAX_SAVED_BOTS } from '../../../shared/participant-limits';
import { MAX_MATCH_ROUNDS, ROUND_GROWTH_START_MIN } from '../../../shared/storage-schemas';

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

/**
 * Reads the growth start the host typed, bounded only as the settings file bounds it. The field's
 * own max follows the rounds this page last heard of, and a change of rounds may still be on its
 * way, so the server moves a start past the last round and says so. The field shows the stored
 * start until the server answers; an empty or broken entry gives null.
 */
export function readGrowthStart(input: HTMLInputElement, stored: number): number | null {
  const typed = input.valueAsNumber;
  input.value = String(stored);
  if (!Number.isFinite(typed)) return null;
  return Math.max(ROUND_GROWTH_START_MIN, Math.min(MAX_MATCH_ROUNDS, Math.trunc(typed)));
}

export const addOffHint = 'Новый ИИ будет выключен.';

export function lobbyCapacity(humans: number, bots: readonly { enabled: boolean }[], ghosts = 0) {
  const playing = bots.filter((bot) => bot.enabled).length;
  const excess = playing - botSeatLimit(humans + ghosts);
  const overfull = excess > 0 ? `Не хватает мест: ${excess}. Выключите лишних ИИ в списке.` : null;
  const enableBlocked =
    overfull ??
    (excess === 0
      ? `Все ${MAX_PARTICIPANTS} мест в партии заняты. Чтобы включить ИИ, выключите другого.`
      : null);
  return {
    playing,
    seats: `Места в партии: ${humans + playing + ghosts} из ${MAX_PARTICIPANTS}`,
    savedFull: bots.length >= MAX_SAVED_BOTS,
    overfull,
    enableBlocked,
  };
}
