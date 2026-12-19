import { DEFAULT_BLINK_SECONDS, type SettingsFile } from '../../shared/storage-schemas.ts';
import type { RoomState } from './types.ts';

/** The same effective camera rules apply to clients, bots and the saved match. */
export function cameraRules(settings: SettingsFile) {
  if (settings.nmpz) return { moveEnabled: false, nmpz: true as const };
  if (!settings.blink) return { moveEnabled: settings.moveEnabled };
  return {
    moveEnabled: true,
    blinkSeconds: Math.min(
      settings.blinkSeconds ?? DEFAULT_BLINK_SECONDS,
      settings.roundDurationSec - 1,
    ),
  };
}

export function blinkDeadline(settings: SettingsFile, startedAt: number) {
  const { blinkSeconds } = cameraRules(settings);
  return blinkSeconds === undefined ? undefined : startedAt + blinkSeconds * 1000;
}

// Publish the camera before synchronous bot launch can consume a short Blink window.
// The observation gate still opens after launch.
export function startsBlink(prev: RoomState, next: RoomState): boolean {
  return (
    prev.phase === 'ROUND_LOADING' &&
    next.phase === 'ROUND_ACTIVE' &&
    next.loadingOrActive?.blinkEndsAt !== undefined
  );
}
