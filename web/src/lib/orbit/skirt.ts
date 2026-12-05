import { Vector3, type BufferAttribute, type Group, type Mesh, type Object3D } from 'three';
import type { OrbitBindings } from '@geoaissr/orbit-rig';
import { isMesh } from './hull';

/** A rib of the skirt runs from the waist to the hem as a chain of this many straight links. */
const LINKS = 8;
const NODES = LINKS + 1;
/** How far cloth rides off a leg and off the floor. */
const CLEAR = 0.015;
/** Radius of a bare leg at the hip, the knee and the ankle. */
const LEG = [0.145, 0.115, 0.09] as const;
/** Where along a thigh and along a shin the leg is sampled as balls. */
const THIGH = [0.15, 0.36, 0.57, 0.79, 1];
const SHIN = [0.25, 0.5, 0.75, 1];
const BALLS = 2 * (THIGH.length + SHIN.length);
/** A link looks for room by turning out and up in steps of this angle. */
const STEP = 0.1;
const STEPS = 27;
/** Cloth does not fold sharply: a rib is lifted at least this share of what its neighbour is. */
const SPREAD = 0.8;

type Point = [number, number, number];

/** One rib at rest: its point on the waist, the way it leans out, and its links. */
interface Rib {
  x: number;
  y: number;
  z: number;
  /** The horizontal direction the rib leans in. */
  dx: number;
  dz: number;
  /** Length of one link, and the angle of the rib from straight down. */
  link: number;
  lean: number;
  hem: number;
}

/** A mesh of the skirt, with every vertex tied to a place on the ribs. */
interface Cloth {
  position: BufferAttribute;
  normal: BufferAttribute;
  sewn: Float32Array;
  sewnNormal: Float32Array;
  /** Per vertex: the rib before it and the link it is on, with the share towards the next. */
  rib: Uint16Array;
  link: Uint8Array;
  share: Float32Array;
  /** Per vertex: the horizontal direction of the cloth there. */
  lean: Float32Array;
  /** Per vertex: its offset from the rib and its normal, as out, up and sideways parts. */
  offset: Float32Array;
  facing: Float32Array;
}

/** The height of a point of the skirt's own frame above the floor: a + x·px + y·py + z·pz. */
interface Floor {
  a: number;
  px: number;
  py: number;
  pz: number;
}

const mix = (from: number, to: number, share: number): number => from + (to - from) * share;

function ribsOf(lines: [Point, Point][]): Rib[] {
  return lines.map(([waist, hem]) => {
    const out = Math.hypot(hem[0] - waist[0], hem[2] - waist[2]);
    const drop = waist[1] - hem[1];
    return {
      x: waist[0],
      y: waist[1],
      z: waist[2],
      dx: (hem[0] - waist[0]) / out,
      dz: (hem[2] - waist[2]) / out,
      link: Math.hypot(out, drop) / LINKS,
      lean: Math.atan2(out, drop),
      hem: hem[1],
    };
  });
}

/**
 * Drapes a skirt over the legs. The skirt is sewn as a stiff bell around legs that stand;
 * here every rib of it hangs as a chain that the thighs, the shins and the floor push out
 * of the way, so the cloth lies on a raised leg and spreads on the floor in a split.
 */
export class Skirt {
  private readonly part: Group;
  private readonly ribs: Rib[];
  private readonly cloth: Cloth[] = [];
  /** Per rib: where each node of its chain is. Per link: how far each rib turned from its lean. */
  private readonly nodes: Float32Array;
  private readonly turns: Float32Array;
  /** Per rib: where the chain hung so far ends, as out and up from its waist point. */
  private readonly end: Float32Array;
  /** The legs as balls: x, y, z and radius, in the skirt's frame. */
  private readonly balls = new Float32Array(BALLS * 4);
  /** Per rib: the rings its plane cuts out of the balls (out, up, radius), and their number. */
  private readonly rings: Float32Array;
  private readonly cut: Uint8Array;
  /** Per rib: the room its waist point has over the floor, and what going out adds to it. */
  private readonly ground: Float32Array;
  /** What going up adds to the room over the floor. */
  private lift = 1;
  private readonly knee = new Vector3();
  private readonly ankle = new Vector3();
  private readonly spot = new Vector3();
  private draped = false;

  constructor(
    private readonly joints: OrbitBindings,
    part: Group,
  ) {
    this.part = part;
    const { ribs } = part.userData.skirt as { ribs: [Point, Point][] };
    this.ribs = ribsOf(ribs);
    const count = this.ribs.length;
    this.nodes = new Float32Array(count * NODES * 3);
    this.turns = new Float32Array(count * LINKS);
    this.end = new Float32Array(count * 2);
    this.rings = new Float32Array(count * BALLS * 3);
    this.cut = new Uint8Array(count);
    this.ground = new Float32Array(count * 2);
    this.ribs.forEach((rib, k) => {
      this.nodes.set([rib.x, rib.y, rib.z], k * NODES * 3);
    });
    this.hang(null);
    part.traverse((child) => {
      if (isMesh(child)) this.cloth.push(this.sew(child));
    });
  }

  /** Whether a mesh is part of the skirt: cloth carries no weight on the floor. */
  owns(mesh: Object3D): boolean {
    return mesh.parent === this.part;
  }

  /** Lay the skirt over the legs as they are posed now, above a floor at world height `floorY`. */
  drape(floorY: number): void {
    this.part.updateWorldMatrix(true, false);
    for (const leg of this.joints.legs) {
      leg.upper.updateMatrix();
      leg.knee.updateMatrix();
    }
    this.measureLegs();
    const e = this.part.matrixWorld.elements;
    const floor = { a: (e[13] ?? 0) - floorY, px: e[1] ?? 0, py: e[5] ?? 1, pz: e[9] ?? 0 };
    const moved = this.hang(floor);
    if (!moved && !this.draped) return;
    for (const cloth of this.cloth) {
      if (moved) this.lay(cloth);
      else {
        cloth.position.array.set(cloth.sewn);
        cloth.normal.array.set(cloth.sewnNormal);
      }
      cloth.position.needsUpdate = true;
      cloth.normal.needsUpdate = true;
    }
    this.draped = moved;
  }

  /** The legs as rows of balls from below the hip to the ankle. */
  private measureLegs(): void {
    const { balls, knee, ankle } = this;
    let at = 0;
    const row = (from: Vector3, to: Vector3, shares: number[], wide: number, thin: number) => {
      for (const share of shares) {
        balls[at++] = mix(from.x, to.x, share);
        balls[at++] = mix(from.y, to.y, share);
        balls[at++] = mix(from.z, to.z, share);
        balls[at++] = mix(wide, thin, share);
      }
    };
    for (const leg of this.joints.legs) {
      knee.copy(leg.knee.position).applyMatrix4(leg.upper.matrix);
      ankle.copy(leg.ankle.position).applyMatrix4(leg.knee.matrix).applyMatrix4(leg.upper.matrix);
      row(leg.upper.position, knee, THIGH, LEG[0], LEG[1]);
      row(knee, ankle, SHIN, LEG[1], LEG[2]);
    }
  }

  /**
   * Hang every rib, link by link all around the skirt. Each link hangs as low as the legs,
   * the floor and its neighbours let it. Without a floor the ribs hang as they were sewn.
   * Returns whether any link turned.
   */
  private hang(floor: Floor | null): boolean {
    const { ribs, nodes, turns, end } = this;
    const count = ribs.length;
    if (floor) this.survey(floor);
    end.fill(0);
    let moved = false;
    for (let j = 0; j < LINKS; j++) {
      const row = turns.subarray(j * count, (j + 1) * count);
      if (floor) {
        for (let k = 0; k < count; k++) row[k] = this.settle(k);
        moved = spread(row) || moved;
      }
      ribs.forEach((rib, k) => {
        const turn = floor ? (row[k] ?? 0) : 0;
        const out = (end[k * 2] ?? 0) + rib.link * Math.sin(rib.lean + turn);
        const up = (end[k * 2 + 1] ?? 0) - rib.link * Math.cos(rib.lean + turn);
        end[k * 2] = out;
        end[k * 2 + 1] = up;
        const node = (k * NODES + j + 1) * 3;
        nodes[node] = rib.x + out * rib.dx;
        nodes[node + 1] = rib.y + up;
        nodes[node + 2] = rib.z + out * rib.dz;
      });
    }
    return moved;
  }

  /** What is in the way of each rib: the floor, and the rings its plane cuts out of the legs. */
  private survey(floor: Floor): void {
    const { balls, rings, ground } = this;
    this.lift = floor.py;
    this.ribs.forEach((rib, k) => {
      ground[k * 2] = floor.a + rib.x * floor.px + rib.y * floor.py + rib.z * floor.pz - CLEAR;
      ground[k * 2 + 1] = rib.dx * floor.px + rib.dz * floor.pz;
      const reach = rib.link * LINKS;
      const first = k * BALLS * 3;
      let at = first;
      for (let i = 0; i < balls.length; i += 4) {
        const x = (balls[i] ?? 0) - rib.x;
        const up = (balls[i + 1] ?? 0) - rib.y;
        const z = (balls[i + 2] ?? 0) - rib.z;
        const radius = (balls[i + 3] ?? 0) + CLEAR;
        const aside = (x * rib.dz - z * rib.dx) / radius;
        const out = x * rib.dx + z * rib.dz;
        if (Math.abs(aside) >= 1 || Math.hypot(out, up) - radius > reach) continue;
        rings[at++] = out;
        rings[at++] = up;
        rings[at++] = radius * Math.sqrt(1 - aside * aside);
      }
      this.cut[k] = (at - first) / 3;
    });
  }

  /** How much room a point of a rib's plane has: negative inside a leg or under the floor. */
  private room(k: number, out: number, up: number): number {
    const { rings, ground } = this;
    let least = (ground[k * 2] ?? 0) + out * (ground[k * 2 + 1] ?? 0) + up * this.lift;
    const first = k * BALLS * 3;
    for (let i = first; i < first + (this.cut[k] ?? 0) * 3; i += 3) {
      const gap = Math.hypot(out - (rings[i] ?? 0), up - (rings[i + 1] ?? 0)) - (rings[i + 2] ?? 0);
      if (gap < least) least = gap;
    }
    return least;
  }

  /**
   * How far the next link of a rib has to turn out and up from the rib's lean before its end
   * has room. A link hangs as low as it can; where nothing is clear it takes the turn with
   * the most room.
   */
  private settle(k: number): number {
    const rib = this.ribs[k];
    if (!rib) return 0;
    const out = this.end[k * 2] ?? 0;
    const up = this.end[k * 2 + 1] ?? 0;
    const at = (turn: number): number =>
      this.room(
        k,
        out + rib.link * Math.sin(rib.lean + turn),
        up - rib.link * Math.cos(rib.lean + turn),
      );
    if (at(0) >= 0) return 0;
    let best = 0;
    let most = -Infinity;
    for (let step = 1; step <= STEPS; step++) {
      const space = at(step * STEP);
      if (space < 0) {
        if (space > most) [most, best] = [space, step * STEP];
        continue;
      }
      let blocked = (step - 1) * STEP;
      let open = step * STEP;
      for (let i = 0; i < 5; i++) {
        const middle = (blocked + open) / 2;
        if (at(middle) >= 0) open = middle;
        else blocked = middle;
      }
      return open;
    }
    return best;
  }

  /** Tie every vertex of a mesh to the ribs as they were sewn. */
  private sew(mesh: Mesh): Cloth {
    const position = mesh.geometry.getAttribute('position') as BufferAttribute;
    const normal = mesh.geometry.getAttribute('normal') as BufferAttribute;
    const count = position.count;
    const cloth: Cloth = {
      position,
      normal,
      sewn: Float32Array.from(position.array),
      sewnNormal: Float32Array.from(normal.array),
      rib: new Uint16Array(count),
      link: new Uint8Array(count),
      share: new Float32Array(count * 2),
      lean: new Float32Array(count * 2),
      offset: new Float32Array(count * 3),
      facing: new Float32Array(count * 3),
    };
    const { ribs, spot } = this;
    const aspect = (ribs[Math.round(ribs.length / 4)]?.x ?? 1) / (ribs[0]?.z ?? 1);
    for (let v = 0; v < count; v++) {
      const [x, y, z] = [position.getX(v), position.getY(v), position.getZ(v)];
      // Ribs are spread evenly around an ellipse, the first one in front.
      const around = ((Math.atan2(x / aspect, z) / (2 * Math.PI) + 1) % 1) * ribs.length;
      const k = Math.min(ribs.length - 1, Math.floor(around));
      const a = ribs[k];
      const b = ribs[(k + 1) % ribs.length];
      if (!a || !b) continue;
      const between = around - k;
      const waist = mix(a.y, b.y, between);
      const down = (waist - y) / (waist - mix(a.hem, b.hem, between));
      const along = Math.max(0, Math.min(1, down)) * LINKS;
      const j = Math.min(LINKS - 1, Math.floor(along));
      const dx = mix(a.dx, b.dx, between);
      const dz = mix(a.dz, b.dz, between);
      const length = Math.hypot(dx, dz);
      cloth.rib[v] = k;
      cloth.link[v] = j;
      cloth.share.set([between, along - j], v * 2);
      cloth.lean.set([dx / length, dz / length], v * 2);
      this.place(k, j, between, along - j);
      cloth.offset.set(parts(x - spot.x, y - spot.y, z - spot.z, dx / length, dz / length), v * 3);
      const facing = parts(
        normal.getX(v),
        normal.getY(v),
        normal.getZ(v),
        dx / length,
        dz / length,
      );
      cloth.facing.set(facing, v * 3);
    }
    return cloth;
  }

  /** Put `spot` on the hung ribs, at a share between two ribs and along one link. */
  private place(k: number, j: number, between: number, along: number): void {
    const { nodes, spot } = this;
    const a = (k * NODES + j) * 3;
    const b = (((k + 1) % this.ribs.length) * NODES + j) * 3;
    const on = (axis: number): number =>
      mix(
        mix(nodes[a + axis] ?? 0, nodes[a + 3 + axis] ?? 0, along),
        mix(nodes[b + axis] ?? 0, nodes[b + 3 + axis] ?? 0, along),
        between,
      );
    spot.set(on(0), on(1), on(2));
  }

  /** Move every vertex of a mesh to where the hung ribs carry it. */
  private lay(cloth: Cloth): void {
    const { turns, spot } = this;
    const positions = cloth.position.array;
    const normals = cloth.normal.array;
    const count = this.ribs.length;
    for (let v = 0; v < cloth.rib.length; v++) {
      const k = cloth.rib[v] ?? 0;
      const j = cloth.link[v] ?? 0;
      const between = cloth.share[v * 2] ?? 0;
      const turn = mix(
        turns[j * count + k] ?? 0,
        turns[j * count + ((k + 1) % count)] ?? 0,
        between,
      );
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const dx = cloth.lean[v * 2] ?? 0;
      const dz = cloth.lean[v * 2 + 1] ?? 1;
      this.place(k, j, between, cloth.share[v * 2 + 1] ?? 0);
      const at = v * 3;
      // The offset and the normal turn with the link, in the plane of the rib.
      let out = (cloth.offset[at] ?? 0) * cos - (cloth.offset[at + 1] ?? 0) * sin;
      let up = (cloth.offset[at] ?? 0) * sin + (cloth.offset[at + 1] ?? 0) * cos;
      let aside = cloth.offset[at + 2] ?? 0;
      positions[at] = spot.x + out * dx + aside * dz;
      positions[at + 1] = spot.y + up;
      positions[at + 2] = spot.z + out * dz - aside * dx;
      out = (cloth.facing[at] ?? 0) * cos - (cloth.facing[at + 1] ?? 0) * sin;
      up = (cloth.facing[at] ?? 0) * sin + (cloth.facing[at + 1] ?? 0) * cos;
      aside = cloth.facing[at + 2] ?? 0;
      normals[at] = out * dx + aside * dz;
      normals[at + 1] = up;
      normals[at + 2] = out * dz - aside * dx;
    }
  }
}

/** A vector as its parts along a rib's lean, straight up, and sideways. */
function parts(x: number, y: number, z: number, dx: number, dz: number): Point {
  return [x * dx + z * dz, y, x * dz - z * dx];
}

/** Lifts every rib of one row of links to at least `SPREAD` of its neighbours. Returns whether any is lifted. */
function spread(row: Float32Array): boolean {
  const count = row.length;
  let any = false;
  // Twice around each way, so that a lift carries across the seam of the ring.
  for (let i = 1; i < 2 * count; i++) {
    const k = i % count;
    row[k] = Math.max(row[k] ?? 0, SPREAD * (row[(k + count - 1) % count] ?? 0));
  }
  for (let i = 2 * count - 1; i > 0; i--) {
    const k = i % count;
    row[k] = Math.max(row[k] ?? 0, SPREAD * (row[(k + 1) % count] ?? 0));
    any ||= (row[k] ?? 0) > 0;
  }
  return any;
}
