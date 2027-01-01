import { expect, test } from 'bun:test';
import { playedCamera, type CameraSelection } from '../../../shared/camera';
import { formatRoundCamera } from './messages';

test('round labels use the same English names as the shutter', () => {
  expect(formatRoundCamera({ mode: 'moving' })).toBe('Moving');
  expect(formatRoundCamera({ mode: 'stationary' })).toBe('No Move');
  expect(formatRoundCamera({ mode: 'nmpz' })).toBe('NMPZ');
});

function blink(saved: CameraSelection & { blinkSeconds?: number }) {
  const match = {
    cameraSchedule: ['blink'] as const,
    moveEnabled: true,
    nmpz: true,
    ...saved,
  };
  const camera = playedCamera(match, 1);
  return camera && formatRoundCamera(camera);
}

test('Blink uses the saved restriction, not movement or NMPZ from the pool', () => {
  const blinkSeconds = 3;
  expect(blink({ blinkSeconds, blinkMoveEnabled: true })).toBe('Blink · 3 s · Moving');
  expect(blink({ blinkSeconds, blinkMoveEnabled: false })).toBe('Blink · 3 s · No Move');
  expect(blink({ blinkSeconds, blinkNmpz: true, blinkMoveEnabled: true })).toBe(
    'Blink · 3 s · NMPZ',
  );
});

test('unknown details are omitted independently and single modes are not repeated', () => {
  expect(blink({})).toBe('Blink');
  expect(blink({ blinkSeconds: 17, blinkNmpz: false })).toBe('Blink · 17 s');
  expect(blink({ blinkMoveEnabled: false })).toBe('Blink · No Move');
  expect(blink({ blinkNmpz: true })).toBe('Blink · NMPZ');
  expect(blink({ cameraModes: ['blink'] })).toBeUndefined();
  expect(playedCamera({ cameraModes: ['moving', 'stationary'] }, 1)).toBeUndefined();
});
