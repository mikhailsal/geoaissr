import { expect, test } from 'bun:test';
import { defaultAvatar } from '../../../../shared/avatar';
import { buildRig, Painter, type StageRenderer } from './painter';
import type { StageState, Surface } from './types';

function view(width: number, height: number): StageState {
  return {
    appearance: defaultAvatar(false),
    gesture: null,
    yaw: 0,
    gazeX: 0,
    gazeY: 0,
    width,
    height,
    visible: true,
    reduced: false,
  };
}

/** A painter over a renderer that records each canvas resize and counts the drawn figures. */
function stage() {
  const surface = { width: 1, height: 1 };
  const resizes: string[] = [];
  const drawn = { figures: 0 };
  const renderer: StageRenderer = {
    setSize(width, height) {
      Object.assign(surface, { width, height });
      resizes.push(`${String(width)}x${String(height)}`);
    },
    render() {
      drawn.figures++;
    },
    dispose: () => undefined,
    forceContextLoss: () => undefined,
  };
  const painter = new Painter(
    () => surface as unknown as Surface,
    () => renderer,
  );
  return { painter, surface, resizes, drawn };
}

const model = buildRig(view(1, 1));
const lineup = [view(482, 390), view(401, 314), view(578, 465)];

function paintFrame(painter: Painter, views: StageState[], frame: number): Surface[] {
  painter.fit(views);
  return views.map((state) => painter.paint(model, state, 1000 + frame * 16, frame / 60, 1 / 24));
}

test('figures of different sizes are drawn without resizing the WebGL canvas between them', () => {
  const { painter, surface, resizes, drawn } = stage();
  for (let frame = 0; frame < 5; frame++) paintFrame(painter, lineup, frame);
  expect(painter.mode).toBe('webgl');
  expect(drawn.figures).toBe(15);
  expect(resizes).toEqual(['578x465']);
  expect(surface).toEqual({ width: 578, height: 465 });
});

test('every figure of a frame comes back on the one shared canvas', () => {
  const { painter, surface } = stage();
  const painted = paintFrame(painter, lineup, 0);
  expect(painted.every((canvas) => canvas === (surface as unknown as Surface))).toBe(true);
});

test('the canvas follows the views only when they change', () => {
  const { painter, resizes } = stage();
  paintFrame(painter, lineup, 0);
  paintFrame(painter, [...lineup].reverse(), 1);
  const preview = [view(900, 700)];
  paintFrame(painter, preview, 2);
  paintFrame(painter, preview, 3);
  paintFrame(painter, lineup, 4);
  expect(resizes).toEqual(['578x465', '900x700', '578x465']);
});

test('a frame without figures leaves the canvas as it is', () => {
  const { painter, resizes } = stage();
  painter.fit([]);
  paintFrame(painter, lineup, 0);
  painter.fit([]);
  expect(resizes).toEqual(['578x465']);
});

function diagnosticStage(device: string | null, refuseHint: boolean) {
  const attempts: boolean[] = [];
  const releases: string[] = [];
  const context = {
    getExtension(name: string) {
      if (name === 'WEBGL_debug_renderer_info') return { UNMASKED_RENDERER_WEBGL: 123 };
      return { loseContext: () => releases.push(name) };
    },
    getParameter: () => device,
  };
  const surface = {
    getContext(_kind: string, attributes: WebGLContextAttributes) {
      const strict = attributes.failIfMajorPerformanceCaveat === true;
      attempts.push(strict);
      return !device || (strict && refuseHint) ? null : context;
    },
  };
  const painter = new Painter(() => surface as unknown as Surface);
  return { info: painter.info, attempts, releases };
}

test('a failed strict WebGL2 request distinguishes no context from a performance caveat', () => {
  expect(diagnosticStage(null, true)).toEqual({
    info: { renderer: 'software', reason: 'no_webgl2', gpu: null },
    attempts: [true, false],
    releases: [],
  });
  expect(diagnosticStage('SwiftShader', true)).toEqual({
    info: { renderer: 'software', reason: 'performance_caveat', gpu: 'SwiftShader' },
    attempts: [true, false],
    releases: ['WEBGL_lose_context'],
  });
});

test('an accepted context with a software renderer is rejected without another probe', () => {
  expect(diagnosticStage('Mesa llvmpipe', false)).toEqual({
    info: { renderer: 'software', reason: 'software_gpu', gpu: 'Mesa llvmpipe' },
    attempts: [true],
    releases: ['WEBGL_lose_context'],
  });
});

test('real context loss is reported, intentional disposal is not', () => {
  const surface = new EventTarget();
  const lose = () => {
    surface.dispatchEvent(new Event('webglcontextlost'));
  };
  let losses = 0;
  const painter = new Painter(
    () => surface as unknown as Surface,
    () => ({
      setSize: () => undefined,
      render: () => undefined,
      dispose: () => undefined,
      forceContextLoss: lose,
    }),
    () => {
      losses++;
    },
  );
  expect(painter.info).toEqual({ renderer: 'webgl', reason: null, gpu: null });
  lose();
  painter.dispose();
  expect(losses).toBe(1);
});
