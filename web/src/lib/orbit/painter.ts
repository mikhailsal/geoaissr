import { createAvatar, Rasterizer, type OrbitRig } from './rig';
import {
  ACESFilmicToneMapping,
  DirectionalLight,
  HemisphereLight,
  OrthographicCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import { figureSize, sharedSize } from './figure-size';
import { addRobotDetails } from './robot';
import { IdleFrames } from './idle-frames';
import { poseRig } from './pose';
import { frameCamera, measureRig, measureStunts } from './framing';
import type { PaintInfo } from './telemetry';
import type { StageState, Surface } from './types';

/** The longer side of a figure, in pixels: WebGL draws at full size, the CPU rasterizer smaller. */
const webglLimit = 960;
const softwareLimit = 320;

export function buildRig(state: StageState) {
  const look = state.appearance;
  const rig = createAvatar(
    look,
    look.base === 'robot'
      ? (head, faceZ) => {
          addRobotDetails(head, look, faceZ);
        }
      : undefined,
  );
  return { rig, ...measureRig(rig) };
}

function lighting(scene: Scene): void {
  scene.add(new HemisphereLight(0xfff1e8, 0xb2a6cc, 1.3));
  for (const [color, strength, x, y, z] of [
    [0xffeee2, 2.55, -3.5, 6, 4.8],
    [0xdcdcff, 0.95, 4, 1.6, 3.6],
    [0xc7a5ff, 2.65, 2.2, 3.9, -4],
  ] as const) {
    const light = new DirectionalLight(color, strength);
    light.position.set(x, y, z);
    scene.add(light);
  }
}

/** What the painter asks of the WebGL renderer. A test passes its own in place of a GPU. */
export type StageRenderer = Pick<
  WebGLRenderer,
  'setSize' | 'render' | 'dispose' | 'forceContextLoss'
>;

function gpuName(context: WebGL2RenderingContext): string | null {
  const info = context.getExtension('WEBGL_debug_renderer_info');
  const device: unknown = info && context.getParameter(info.UNMASKED_RENDERER_WEBGL);
  return typeof device === 'string' ? device : null;
}

/** Retry only to diagnose the failed hint. Never render with the relaxed context. */
function diagnoseRefusal(
  surface: Surface,
  attributes: WebGLContextAttributes,
  info: PaintInfo,
): void {
  const probe = surface.getContext('webgl2', {
    ...attributes,
    failIfMajorPerformanceCaveat: false,
  });
  info.reason = probe ? 'performance_caveat' : 'no_webgl2';
  if (!probe) return;
  try {
    info.gpu = gpuName(probe);
  } finally {
    probe.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

function makeWebGL(surface: Surface, info: PaintInfo): WebGLRenderer | null {
  try {
    const attributes: WebGLContextAttributes = {
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: true,
    };
    const context = surface.getContext('webgl2', attributes);
    if (!context) {
      diagnoseRefusal(surface, attributes, info);
      return null;
    }
    // Some browsers accept the performance hint even when all shaders execute on the CPU.
    // The rig's orthographic rasterizer avoids the driver/readback overhead in that case.
    const device = gpuName(context);
    info.gpu = device;
    if (
      typeof device === 'string' &&
      /swiftshader|llvmpipe|lavapipe|software rasterizer/i.test(device)
    ) {
      info.reason = 'software_gpu';
      context.getExtension('WEBGL_lose_context')?.loseContext();
      return null;
    }
    const renderer = new WebGLRenderer({
      context,
      canvas: surface,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.03;
    renderer.setClearColor(0, 0);
    return renderer;
  } catch {
    return null;
  }
}

interface SoftwareFrame {
  raster: Rasterizer;
  surface: Surface;
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  idle?: IdleFrames;
  yaw?: number;
}

export class Painter {
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-2, 2, 2, -2, 0.1, 30);
  // Switching between differently sized canvases preserves each rig's projected vertex cache.
  private readonly rasters = new WeakMap<OrbitRig, SoftwareFrame>();
  private readonly surface: Surface | null;
  private readonly renderer;
  readonly info: PaintInfo = { renderer: 'software', reason: 'unknown', gpu: null };

  get mode(): PaintInfo['renderer'] {
    return this.info.renderer;
  }

  constructor(
    private readonly makeSurface: () => Surface,
    makeRenderer: (surface: Surface, info: PaintInfo) => StageRenderer | null = makeWebGL,
    private readonly onContextLost?: () => void,
  ) {
    const surface = this.makeSurface();
    this.renderer = makeRenderer(surface, this.info);
    // Don't retain an unused context when a browser doesn't expose WEBGL_lose_context.
    this.surface = this.renderer ? surface : null;
    if (this.renderer) {
      this.info.renderer = 'webgl';
      this.info.reason = null;
      // Leave restoration to Three.js; don't observe intentional CPU/probe context releases.
      if (onContextLost) surface.addEventListener('webglcontextlost', onContextLost);
    }
    lighting(this.scene);
  }

  /**
   * Sizes the WebGL canvas for the figures of one frame. All of them share that canvas, and
   * resizing it reallocates its buffers, which costs far more than drawing a figure. So the
   * canvas takes one size that holds every figure, and changes only when the views do.
   */
  fit(views: readonly StageState[]): void {
    if (!this.renderer || !this.surface || !views.length) return;
    const { w, h } = sharedSize(views, webglLimit);
    if (this.surface.width !== w || this.surface.height !== h) this.renderer.setSize(w, h, false);
  }

  /** Draws one figure. With WebGL, `fit` must have sized the canvas for this frame's figures. */
  paint(
    model: ReturnType<typeof buildRig>,
    state: StageState,
    now: number,
    seconds: number,
    idleInterval: number,
  ): Surface {
    const { w, h } = figureSize(state, this.renderer ? webglLimit : softwareLimit);
    const aspect = w / h;
    measureStunts(model.rig, model, state.gesture);
    if (this.renderer && this.surface) {
      // The camera keeps the view's own proportions and fills the shared canvas. The page
      // stretches the picture back into the view, so a smaller view is only drawn finer.
      frameCamera(this.camera, model, aspect, poseRig(model.rig, state, now, seconds));
      this.scene.add(model.rig.root);
      this.renderer.render(this.scene, this.camera);
      this.scene.remove(model.rig.root);
      return this.surface;
    }
    let frame = this.rasters.get(model.rig);
    if (!frame) {
      const surface = this.makeSurface();
      const context = surface.getContext('2d');
      if (!context) throw new Error('Orbit renderer could not create a 2D canvas.');
      frame = { surface, context, raster: new Rasterizer() };
      this.rasters.set(model.rig, frame);
    }
    if (frame.surface.width !== w || frame.surface.height !== h) {
      frame.surface.width = w;
      frame.surface.height = h;
    }
    const { raster } = frame;
    raster.setSize(w, h);
    const render = (time: number, context: SoftwareFrame['context']): void => {
      frameCamera(this.camera, model, aspect, poseRig(model.rig, state, now, time));
      const rgba = raster.render(model.rig.root, this.camera);
      context.putImageData(new ImageData(rgba, w, h), 0, 0);
    };
    if (frame.yaw !== state.yaw) {
      frame.idle?.reset();
      frame.yaw = state.yaw;
    }
    if (state.reduced || state.gesture) {
      frame.idle?.reset();
      render(seconds, frame.context);
    } else {
      frame.idle ??= new IdleFrames(this.makeSurface);
      frame.idle.draw(frame.context, seconds, idleInterval, render);
    }
    return frame.surface;
  }

  dispose(): void {
    if (this.surface && this.onContextLost)
      this.surface.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
  }
}
