import { selectedCameraModes, type CameraMode } from '../../shared/camera.ts';
import type { LobbySettingsPatch } from '../../shared/lobby-messages.ts';
import { DEFAULT_BLINK_SECONDS, type SettingsFile } from '../../shared/storage-schemas.ts';
import type { RoomState } from './types.ts';

type MatchCamera = Pick<RoomState, 'cameraSchedule' | 'roundNumber' | 'settings'>;

/** A legacy mode switch replaces a selection, but a duration edit leaves it intact. */
export function cameraPatch(patch: LobbySettingsPatch): LobbySettingsPatch {
  if (patch.cameraModes) {
    const [first] = patch.cameraModes;
    return {
      ...patch,
      nmpz: first === 'nmpz',
      blink: first === 'blink',
      moveEnabled: first === 'moving' || (first === 'blink' && patch.blinkMoveEnabled !== false),
    };
  }
  if (patch.nmpz) return { ...patch, cameraModes: undefined, blink: false };
  if (patch.blink) {
    const blinkMoveEnabled = patch.blinkMoveEnabled ?? true;
    return {
      ...patch,
      cameraModes: undefined,
      nmpz: false,
      moveEnabled: blinkMoveEnabled,
      blinkMoveEnabled,
    };
  }
  if (patch.moveEnabled !== undefined) {
    return { ...patch, cameraModes: undefined, nmpz: false, blink: false };
  }
  if (patch.nmpz !== undefined || patch.blink !== undefined) {
    return { ...patch, cameraModes: undefined };
  }
  return patch;
}

/** Draw without replacement, excluding the last round only from the first draw of a cycle. */
export function buildCameraSchedule(settings: SettingsFile, random = Math.random) {
  const modes = selectedCameraModes(settings);
  if (!modes.length) throw new Error('Empty camera selection');
  const schedule: CameraMode[] = [];
  while (schedule.length < settings.rounds) {
    const remaining = [...modes];
    while (remaining.length && schedule.length < settings.rounds) {
      const first = remaining.length === modes.length && modes.length > 1;
      const draw = settings.cameraShuffle && modes.length > 1;
      const choices =
        draw && first ? remaining.filter((mode) => mode !== schedule.at(-1)) : remaining;
      const mode = choices[draw ? Math.floor(random() * choices.length) : 0];
      if (!mode) throw new Error('Missing camera mode');
      schedule.push(mode);
      remaining.splice(remaining.indexOf(mode), 1);
    }
  }
  return Object.freeze(schedule);
}

/** Plan mixed games in the lobby so even a partial shuffled cycle has an exact quota cost. */
export function planMixedCamera(settings: SettingsFile, previous?: RoomState) {
  if (selectedCameraModes(settings).length === 1) return undefined;
  if (
    previous?.cameraSchedule &&
    previous.settings.rounds === settings.rounds &&
    previous.settings.cameraShuffle === settings.cameraShuffle &&
    previous.settings.cameraModes?.join() === settings.cameraModes?.join()
  ) {
    return previous.cameraSchedule;
  }
  return buildCameraSchedule(settings);
}

export function nmpzRounds({ settings, cameraSchedule }: MatchCamera): number {
  if (cameraSchedule) return cameraSchedule.filter((mode) => mode === 'nmpz').length;
  const modes = selectedCameraModes(settings);
  const index = modes.indexOf('nmpz');
  return index < 0 ? 0 : Math.ceil((settings.rounds - index) / modes.length);
}

function cameraSelection(settings: SettingsFile) {
  return {
    cameraModes: selectedCameraModes(settings),
    cameraShuffle: settings.cameraShuffle ?? false,
    blinkMoveEnabled: settings.blinkMoveEnabled ?? true,
  };
}

function rules(settings: SettingsFile, modes: CameraMode[]) {
  const blink = modes.includes('blink');
  const moveEnabled = modes.includes('moving') || (blink && settings.blinkMoveEnabled !== false);
  const seconds = settings.blinkSeconds ?? DEFAULT_BLINK_SECONDS;
  return {
    moveEnabled,
    ...(modes.includes('nmpz') && { nmpz: true as const }),
    ...(blink && { blinkSeconds: Math.min(seconds, settings.roundDurationSec - 1) }),
  };
}

export function roundCamera(match: MatchCamera, roundNumber = match.roundNumber) {
  const mode = match.cameraSchedule?.[roundNumber - 1];
  return rules(match.settings, mode ? [mode] : selectedCameraModes(match.settings));
}

export function cameraView(match: MatchCamera) {
  return { ...cameraSelection(match.settings), ...roundCamera(match) };
}

export function archivedCamera(state: RoomState) {
  const selection = cameraSelection(state.settings);
  const { cameraModes, blinkMoveEnabled } = selection;
  const mixed = cameraModes.length > 1;
  return {
    ...rules(state.settings, cameraModes),
    ...((mixed || (cameraModes.includes('blink') && !blinkMoveEnabled)) && selection),
    ...(mixed && { cameraSchedule: state.cameraSchedule?.slice(0, state.playedRounds.length) }),
  };
}

export function blinkDeadline(state: RoomState, startedAt: number) {
  const { blinkSeconds } = roundCamera(state);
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
