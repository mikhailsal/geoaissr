import { expect, test } from 'bun:test';
import type { LatLng } from '../../../shared/score';
import { pixelsPerDeg, projectToScreen, renderFakeMapCanvas } from './fake-canvas';

const width = 1000;
const height = 285;
const camera = { centerLat: 0, centerLng: 0, zoom: 0 };
const colorHex = '#123456';

type PathCommand = [action: 'start' | 'line', x: number, y: number];

function renderedTrailPaths(points?: readonly LatLng[]): PathCommand[][] {
  let path: PathCommand[] = [];
  const paths: PathCommand[][] = [];
  const recorder = {
    strokeStyle: '',
    beginPath: () => {
      path = [];
    },
    moveTo: (x: number, y: number) => path.push(['start', x, y]),
    lineTo: (x: number, y: number) => path.push(['line', x, y]),
    stroke() {
      if (this.strokeStyle === colorHex) paths.push(path);
    },
    arc() {},
    fill() {},
    fillRect() {},
    closePath() {},
    save() {},
    restore() {},
  };
  renderFakeMapCanvas(
    recorder as unknown as CanvasRenderingContext2D,
    width,
    height,
    camera,
    [],
    [],
    points ? [{ points, colorHex }] : [],
  );
  return paths;
}

test('an ordinary trail is drawn once, and leaving trail mode removes it', () => {
  const points = [
    { lat: -60, lng: -20 },
    { lat: 60, lng: 20 },
  ];
  const [start, end] = points.map(({ lat, lng }) =>
    projectToScreen(lat, lng, camera, width, height),
  );
  if (!start || !end) throw new Error('Expected two projected points');
  expect(renderedTrailPaths(points)).toEqual([
    [
      ['start', start.x, start.y],
      ['line', end.x, end.y],
    ],
  ]);
  expect(renderedTrailPaths()).toEqual([]);
});

test('a date-line crossing ends at the seams of the central copy', () => {
  const points = [
    { lat: 0, lng: 170 },
    { lat: 0, lng: -170 },
  ];
  const [start, end] = points.map(({ lat, lng }) =>
    projectToScreen(lat, lng, camera, width, height),
  );
  if (!start || !end) throw new Error('Expected two projected points');
  const halfWorld = 180 * pixelsPerDeg(width, camera.zoom);
  expect(renderedTrailPaths(points)).toEqual([
    [
      ['start', start.x, height / 2],
      ['line', width / 2 + halfWorld, height / 2],
      ['start', width / 2 - halfWorld, height / 2],
      ['line', end.x, height / 2],
    ],
  ]);
});
