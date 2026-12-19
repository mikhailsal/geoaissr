import { DEFAULT_BLINK_SECONDS, type SettingsFile } from '../../shared/storage-schemas.ts';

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
