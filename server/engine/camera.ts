import { selectedCameraModes, type CameraMode, type CameraSelection } from '../../shared/camera.ts';
import { isDynamicGoal } from '../../shared/match-goals.ts';
import type { LobbySettingsPatch } from '../../shared/lobby-messages.ts';
import { DEFAULT_BLINK_SECONDS, type SettingsFile } from '../../shared/storage-schemas.ts';
import type { RoomState } from './types.ts';

type MatchCamera = Pick<RoomState, 'cameraSchedule' | 'roundNumber' | 'settings'>;

function blinkMoves(settings: CameraSelection) {
  return !settings.blinkNmpz && settings.blinkMoveEnabled !== false;
}

function fixedCamera(mode: CameraMode, settings: CameraSelection) {
  return mode === 'nmpz' || (mode === 'blink' && settings.blinkNmpz === true);
}

/** A legacy mode switch replaces a selection, but a duration edit leaves it intact. */
export function cameraPatch(patch: LobbySettingsPatch, previous: SettingsFile): LobbySettingsPatch {
  // Blink NMPZ forces movement off without selecting stationary Blink.
  const previousMove = previous.blinkNmpz ? undefined : previous.blinkMoveEnabled;
  const preferredMove = patch.blinkMoveEnabled ?? previousMove;
  const reset = { cameraModes: undefined, blinkNmpz: undefined, blinkMoveEnabled: preferredMove };
  if (!patch.cameraModes) {
    if (patch.nmpz) return { ...patch, ...reset, blink: false };
    if (patch.blink) {
      const moveEnabled = blinkMoves(patch);
      return {
        ...patch,
        cameraModes: undefined,
        nmpz: false,
        blinkNmpz: patch.blinkNmpz,
        moveEnabled,
        blinkMoveEnabled: moveEnabled,
      };
    }
    if (patch.moveEnabled !== undefined) {
      return { ...patch, ...reset, nmpz: false, blink: false };
    }
    if (patch.nmpz !== undefined || patch.blink !== undefined) return { ...patch, ...reset };
    if (patch.blinkNmpz === undefined && patch.blinkMoveEnabled === undefined) return patch;
  }

  const modes = patch.cameraModes ?? selectedCameraModes(previous);
  const [first] = modes;
  // Changes to the cycle preserve Blink's movement while Blink remains selected.
  const keepBlink = patch.blinkMoveEnabled === undefined;
  const blinkNmpz =
    modes.includes('blink') && (patch.blinkNmpz ?? (keepBlink && previous.blinkNmpz));
  const blinkMoveEnabled = blinkNmpz ? false : preferredMove;
  return {
    ...patch,
    blinkNmpz: blinkNmpz || undefined,
    blinkMoveEnabled,
    nmpz: first === 'nmpz',
    blink: first === 'blink',
    moveEnabled: first === 'moving' || (first === 'blink' && blinkMoveEnabled !== false),
  };
}

/** Draw without replacement, excluding the last round only from the first draw of a cycle. */
export function buildCameraSchedule(settings: SettingsFile, random = Math.random) {
  return drawSchedule(settings, settings.rounds, random);
}

function drawSchedule(
  settings: SettingsFile,
  rounds: number,
  random = Math.random,
  prefix: readonly CameraMode[] = [],
) {
  const modes = selectedCameraModes(settings);
  if (!modes.length) throw new Error('Empty camera selection');
  const schedule = [...prefix];
  while (schedule.length < rounds) {
    const start = schedule.length - (schedule.length % modes.length);
    const cycle = schedule.slice(start);
    const remaining = modes.filter((mode) => !cycle.includes(mode));
    while (remaining.length && schedule.length < rounds) {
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
  const cycle = selectedCameraModes(settings).length;
  if (cycle === 1) return undefined;
  const dynamic = isDynamicGoal(settings);
  if (
    previous?.cameraSchedule &&
    isDynamicGoal(previous.settings) === dynamic &&
    (dynamic || previous.settings.rounds === settings.rounds) &&
    previous.settings.cameraShuffle === settings.cameraShuffle &&
    previous.settings.cameraModes?.join() === settings.cameraModes?.join()
  ) {
    return previous.cameraSchedule;
  }
  return dynamic ? drawSchedule(settings, cycle) : buildCameraSchedule(settings);
}

/** Keep the next round known for the results preflight; retries never redraw a cycle. */
export function ensureRoundCamera(state: RoomState, roundNumber: number): RoomState {
  const { settings, cameraSchedule } = state;
  if (!isDynamicGoal(settings) || (cameraSchedule && cameraSchedule.length > roundNumber)) {
    return state;
  }
  const cycle = selectedCameraModes(settings).length;
  if (cycle === 1) return state;
  const rounds = (Math.floor(roundNumber / cycle) + 1) * cycle;
  return { ...state, cameraSchedule: drawSchedule(settings, rounds, Math.random, cameraSchedule) };
}

export function nmpzRounds({ settings, cameraSchedule }: MatchCamera): number {
  if (cameraSchedule) return cameraSchedule.filter((mode) => fixedCamera(mode, settings)).length;
  const modes = selectedCameraModes(settings);
  return modes.reduce((count, mode, index) => {
    if (!fixedCamera(mode, settings)) return count;
    return count + Math.ceil((settings.rounds - index) / modes.length);
  }, 0);
}

function cameraSelection(settings: SettingsFile) {
  const cameraModes = selectedCameraModes(settings);
  return {
    cameraModes,
    cameraShuffle: settings.cameraShuffle ?? false,
    blinkMoveEnabled: blinkMoves(settings),
    ...(settings.blinkNmpz && cameraModes.includes('blink') && { blinkNmpz: true }),
  };
}

function rules(settings: SettingsFile, modes: CameraMode[]) {
  const blink = modes.includes('blink');
  const moveEnabled = modes.includes('moving') || (blink && blinkMoves(settings));
  const seconds = settings.blinkSeconds ?? DEFAULT_BLINK_SECONDS;
  return {
    moveEnabled,
    ...(modes.some((mode) => fixedCamera(mode, settings)) && { nmpz: true as const }),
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

export function archivedCamera(
  state: Pick<RoomState, 'settings' | 'cameraSchedule' | 'playedRounds'>,
) {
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
