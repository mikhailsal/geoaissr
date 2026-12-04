import { buildRig, Painter } from './painter';
import type { Paint, StageMessage, StageState, Surface } from './types';

const frameInterval = 1000 / 60;
const idleSampleInterval = 1 / 24;

interface Actor {
  id: number;
  revision: number;
  state: StageState;
  model?: ReturnType<typeof buildRig>;
  dirty: boolean;
  paintedAt: number;
  /** Paints a still figure again at the moment a waiting gesture takes over. */
  wake?: ReturnType<typeof setTimeout>;
}

export class StageEngine {
  private readonly actors = new Map<number, Actor>();
  private readonly painter;
  private frame = 0;
  /** The same deadline on a host without animation frames. */
  private timer?: ReturnType<typeof setTimeout>;
  private nextAnimationAt = 0;

  constructor(
    makeSurface: () => Surface,
    private readonly paint: Paint,
    private readonly onMainThread = false,
  ) {
    this.painter = new Painter(makeSurface);
  }

  get mode(): string {
    return this.painter.mode;
  }

  update({ id, revision, state }: StageMessage): void {
    const actor = this.actors.get(id);
    clearTimeout(actor?.wake);
    if (!state) {
      actor?.model?.rig.dispose();
      this.actors.delete(id);
      return;
    }
    if (actor) {
      if (actor.revision !== revision) {
        actor.model?.rig.dispose();
        delete actor.model;
      }
      Object.assign(actor, { state, revision, dirty: true });
    } else {
      this.actors.set(id, { id, state, revision, dirty: true, paintedAt: -Infinity });
    }
    this.schedule();
  }

  private schedule(): void {
    if (this.frame || this.timer !== undefined) return;
    const draw = (time: number): void => {
      this.draw(time);
    };
    if (typeof requestAnimationFrame === 'function') this.frame = requestAnimationFrame(draw);
    else
      this.timer = setTimeout(() => {
        draw(performance.now());
      }, 16);
  }

  private draw(frameTime: number): void {
    this.frame = 0;
    this.timer = undefined;
    const clock = performance.now();
    const now = Date.now();
    // Browser timestamps jitter around vsync. Carry the deadline forward so two
    // nearby 60 Hz frames do not land in the same rounded time bucket.
    const advance = frameTime + 1 >= this.nextAnimationAt;
    if (advance) {
      this.nextAnimationAt = Math.max(this.nextAnimationAt + frameInterval, frameTime + 1);
    }
    const actors = [...this.actors.values()].filter((actor) => actor.state.visible);
    const idleInterval = this.onMainThread
      ? Math.max(idleSampleInterval, actors.length / 50)
      : idleSampleInterval;
    // Fresh looks take priority. On the main-thread fallback, round-robin the remainder
    // so a slow raster cannot hold input handling for an entire lineup.
    actors.sort((a, b) => Number(b.dirty) - Number(a.dirty) || a.paintedAt - b.paintedAt);
    let built = false;
    let painted = false;
    let again = false;
    for (const actor of actors) {
      again ||= !actor.state.reduced;
      if (!actor.dirty && (actor.state.reduced || !advance)) continue;
      if (
        (!actor.model && built) ||
        (this.onMainThread && painted && performance.now() - clock >= 7)
      ) {
        again = true;
        continue;
      }
      if (!actor.model) {
        actor.model = buildRig(actor.state);
        built = true;
      }
      const image = this.painter.paint(
        actor.model,
        actor.state,
        now,
        clock / 1000 + actor.id * 1.7,
        idleInterval,
      );
      this.paint(actor.id, actor.revision, image, this.painter.mode);
      actor.dirty = false;
      actor.paintedAt = clock;
      painted = true;
      this.wakeForHandoff(actor, now);
    }
    if (again) this.schedule();
  }

  /**
   * Reduced motion paints one still pose and then rests. A gesture that waits for another
   * to finish needs one more picture: its own pose, at the moment it takes over.
   */
  private wakeForHandoff(actor: Actor, now: number): void {
    clearTimeout(actor.wake);
    const { gesture, reduced } = actor.state;
    if (!reduced || !gesture || gesture.at <= now) return;
    actor.wake = setTimeout(() => {
      actor.dirty = true;
      this.schedule();
    }, gesture.at - now);
  }

  dispose(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    for (const actor of this.actors.values()) {
      clearTimeout(actor.wake);
      actor.model?.rig.dispose();
    }
    this.actors.clear();
    this.painter.dispose();
  }
}
