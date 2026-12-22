export const CAMERA_MODES = ['moving', 'stationary', 'nmpz', 'blink'] as const;
export type CameraMode = (typeof CAMERA_MODES)[number];

export interface CameraSelection {
  cameraModes?: CameraMode[];
  cameraShuffle?: boolean;
  blinkMoveEnabled?: boolean;
  blinkNmpz?: boolean;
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
