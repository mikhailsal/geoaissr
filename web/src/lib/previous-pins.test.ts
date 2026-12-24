import { expect, test } from 'bun:test';
import {
  layoutGhostPins,
  layoutPreviousPins,
  type PreviousPin,
  type Project,
} from './previous-pins';

const project: Project = ({ lat, lng }) => ({ x: lng, y: lat });
const pin: PreviousPin = {
  lat: 50,
  lng: 100,
  id: 'one',
  name: 'Анна',
  ink: 'black',
  fill: 'yellow',
  result: '10 км',
  context: 'NMPZ',
};

test('coincident previous pins remain separate from the current pin without inventing a link', () => {
  const [first, second] = layoutPreviousPins(
    [pin, { ...pin, id: 'two', current: pin }],
    [pin],
    project,
    400,
    250,
  );
  expect(first?.current).toBeUndefined();
  expect(first?.anchor).toEqual({ x: 100, y: 50 });
  expect(second?.current).toEqual(first?.anchor);
  expect(first?.position).not.toEqual(second?.position);
  expect(first?.position).not.toEqual(first?.anchor);
  expect(second?.position).not.toEqual(second?.anchor);
});

test('the offline zoom controls do not cover a previous pin', () => {
  const [point] = layoutPreviousPins([{ ...pin, lng: 40 }], [], project, 320, 160, true);
  expect(point?.anchor).toEqual({ x: 40, y: 50 });
  expect(point?.position.x).toBeGreaterThanOrEqual(70);
});

test('an isolated ghost clears the zoom controls only on the offline map', () => {
  const ghost = { lat: 0, lng: 0, isGhost: true };
  const corner = () => ({ x: 32, y: 210 });
  const [offline] = layoutGhostPins([ghost], corner, 320, 240, true);
  const [online] = layoutGhostPins([ghost], corner, 320, 240, false);
  expect(offline?.anchor).toEqual(corner());
  expect(offline?.position.x).toBeGreaterThanOrEqual(70);
  expect(online?.position).toEqual(corner());
});
