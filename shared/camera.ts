export const CAMERA_MODES = ['moving', 'stationary', 'nmpz', 'blink'] as const;
export type CameraMode = (typeof CAMERA_MODES)[number];
type Movement = Exclude<CameraMode, 'blink'>;

export type PlayedCamera =
  { mode: Movement } | { mode: 'blink'; seconds?: number; movement?: Movement };

export interface CameraSelection {
  cameraModes?: CameraMode[];
  cameraShuffle?: boolean;
  blinkMoveEnabled?: boolean;
  blinkNmpz?: boolean;
}

/** Only a saved draw identifies a mixed round. Match-wide movement flags describe the pool. */
export function playedCamera(
  match: CameraSelection & { cameraSchedule?: readonly CameraMode[]; blinkSeconds?: number },
  roundNumber: number,
): PlayedCamera | undefined {
  const mode = match.cameraSchedule?.[roundNumber - 1];
  if (!mode || match.cameraModes?.length === 1) return;
  if (mode !== 'blink') return { mode };
  const { blinkNmpz, blinkMoveEnabled, blinkSeconds } = match;
  let movement: Movement | undefined;
  if (blinkNmpz) movement = 'nmpz';
  else if (blinkMoveEnabled !== undefined) movement = blinkMoveEnabled ? 'moving' : 'stationary';
  return { mode, seconds: blinkSeconds, movement };
}

interface CameraSettings extends CameraSelection {
  moveEnabled: boolean;
  nmpz?: boolean;
  blink?: boolean;
}

export function selectedCameraModes(settings: CameraSettings): CameraMode[] {
  if (settings.cameraModes) return settings.cameraModes;
  if (settings.nmpz) return ['nmpz'];
  if (settings.blink) return ['blink'];
  return [settings.moveEnabled ? 'moving' : 'stationary'];
}
