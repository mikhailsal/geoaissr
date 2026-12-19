import {
  BufferAttribute,
  FrontSide,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type BufferGeometry,
  type Camera,
  type Object3D,
} from 'three';

// A small orthographic software renderer keeps the same rig interactive on
// machines where WebGL is disabled.

type Lit = MeshStandardMaterial | MeshBasicMaterial;
type Elements3 = readonly [number, number, number, number, number, number, number, number, number];
type Elements4 = readonly [...Elements3, number, number, number, number, number, number, number];

// three types the elements of a matrix as `number[]`; a matrix always has all of them.
const elements3 = (m: Matrix3): Elements3 => m.elements as unknown as Elements3;
const elements4 = (m: Matrix4): Elements4 => m.elements as unknown as Elements4;

const sRGB = Uint8ClampedArray.from({ length: 4096 }, (_, i) => {
  const linear = i / 2048;
  const toned = linear > 0.83 ? 0.83 + 0.17 * (1 - Math.exp(-(linear - 0.83) / 0.17)) : linear;
  return 255 * (toned <= 0.0031308 ? 12.92 * toned : 1.055 * Math.pow(toned, 1 / 2.4) - 0.055);
});
const softHighlight = Float32Array.from({ length: 1025 }, (_, i) => (i / 1024) ** 24 * 0.03);
const glossHighlight = Float32Array.from({ length: 1025 }, (_, i) => (i / 1024) ** 44 * 0.16);
const clampColor = (x: number): number => sRGB[Math.min(4095, Math.max(0, (x * 2048) | 0))] ?? 0;

/** Six numbers per vertex: its place on screen, its depth and its lit colour. */
const STRIDE = 6;

/** A mesh's vertices as last drawn, kept until the mesh moves or changes shape. */
interface Projected {
  matrix: Matrix4;
  version: number;
  vertices: Float32Array;
  back: Float32Array | null;
}

interface Target {
  width: number;
  height: number;
  pixels: Uint8ClampedArray<ArrayBuffer>;
  depth: Float32Array;
}

function plain(attribute: unknown): BufferAttribute | null {
  return attribute instanceof BufferAttribute ? attribute : null;
}

/**
 * The scale of a joint that scales evenly, or 0 for one that does not. Rigid joints preserve
 * normal length. Non-uniformly scaled joints, including blinking eyelids and alternate builds,
 * need normalization.
 */
function evenScale(world: Elements4): number {
  const l0 = world[0] ** 2 + world[1] ** 2 + world[2] ** 2;
  const l1 = world[4] ** 2 + world[5] ** 2 + world[6] ** 2;
  const l2 = world[8] ** 2 + world[9] ** 2 + world[10] ** 2;
  const orthogonal =
    Math.abs(world[0] * world[4] + world[1] * world[5] + world[2] * world[6]) +
    Math.abs(world[0] * world[8] + world[1] * world[9] + world[2] * world[10]) +
    Math.abs(world[4] * world[8] + world[5] * world[9] + world[6] * world[10]);
  return Math.abs(l0 - l1) + Math.abs(l0 - l2) + orthogonal < 0.000001 * l0 ? Math.sqrt(l0) : 0;
}

/** Places every vertex of `mesh` on screen and lights it. */
function project(
  mesh: Mesh<BufferGeometry, Lit>,
  m: Matrix4,
  normalMatrix: Matrix3,
  vertices: Float32Array,
  direction: 1 | -1,
  { width: w, height: h }: Target,
): void {
  const { geometry, material } = mesh;
  const p = plain(geometry.getAttribute('position')),
    n = plain(geometry.getAttribute('normal'));
  if (!p || !n) return;
  const e = elements4(m),
    normal = elements3(normalMatrix.getNormalMatrix(mesh.matrixWorld));
  const pos = p.array,
    normals = n.array,
    colors = plain(geometry.getAttribute('color'))?.array;
  const base = material.color,
    basic = material instanceof MeshBasicMaterial,
    highlights = !basic && material.roughness < 0.45 ? glossHighlight : softHighlight;
  const uniform = evenScale(elements4(mesh.matrixWorld));
  for (let i = 0, at = 0, src = 0; i < p.count; i++, at += STRIDE, src += 3) {
    const x = pos[src] ?? 0,
      y = pos[src + 1] ?? 0,
      z = pos[src + 2] ?? 0;
    vertices[at] = (e[0] * x + e[4] * y + e[8] * z + e[12] + 1) * w * 0.5;
    vertices[at + 1] = (1 - e[1] * x - e[5] * y - e[9] * z - e[13]) * h * 0.5;
    vertices[at + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    let r = base.r * (colors ? (colors[src] ?? 0) : 1),
      g = base.g * (colors ? (colors[src + 1] ?? 0) : 1),
      b = base.b * (colors ? (colors[src + 2] ?? 0) : 1);
    if (!basic) {
      const a = normals[src] ?? 0,
        v = normals[src + 1] ?? 0,
        d = normals[src + 2] ?? 0;
      let nx = normal[0] * a + normal[3] * v + normal[6] * d,
        ny = normal[1] * a + normal[4] * v + normal[7] * d,
        nz = normal[2] * a + normal[5] * v + normal[8] * d;
      const il = direction * (uniform || 1 / Math.sqrt(nx * nx + ny * ny + nz * nz || 1));
      nx *= il;
      ny *= il;
      nz *= il;
      const ambient = 0.42 + ny * 0.13;
      const key = Math.max(0, -nx * 0.55 + ny * 0.65 + nz * 0.53) * 0.81;
      const rimDot = Math.max(0, nx * 0.41 + ny * 0.33 - nz * 0.84),
        rim = rimDot * rimDot * rimDot;
      const halfDot = Math.min(1, Math.max(0, -nx * 0.31 + ny * 0.49 + nz * 0.815));
      const shine = highlights[(halfDot * 1024) | 0] ?? 0;
      r = r * (ambient + key + rim * 0.28) + shine;
      g = g * (ambient * 0.96 + key * 0.95 + rim * 0.23) + shine * 0.94;
      b = b * (ambient * 1.07 + key * 0.9 + rim * 0.69) + shine * 1.04;
    }
    vertices[at + 3] = clampColor(r);
    vertices[at + 4] = clampColor(g);
    vertices[at + 5] = clampColor(b);
  }
}

/** Fills the triangles of the projected mesh; the nearest pixel wins. */
function fill(
  { vertices, back }: Projected,
  index: ArrayLike<number> | undefined,
  limit: number,
  { width: w, height: h, pixels: rgba, depth }: Target,
): void {
  for (let i = 0; i < limit; i += 3) {
    const a = (index ? (index[i] ?? 0) : i) * STRIDE,
      b = (index ? (index[i + 1] ?? 0) : i + 1) * STRIDE,
      c = (index ? (index[i + 2] ?? 0) : i + 2) * STRIDE;
    const ax = vertices[a] ?? 0,
      ay = vertices[a + 1] ?? 0,
      bx = vertices[b] ?? 0,
      by = vertices[b + 1] ?? 0,
      cx = vertices[c] ?? 0,
      cy = vertices[c + 1] ?? 0;
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    // Adjacent triangles can share a vertex but show opposite sides of a fold.
    const v = den > 0 ? back : vertices;
    if (!v || Math.abs(den) < 0.017) continue;
    const minX = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)),
      maxX = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
    const minY = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)),
      maxY = Math.min(h - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
    if (minX > maxX || minY > maxY) continue;
    const inv = 1 / den,
      dax = (by - cy) * inv,
      day = (cx - bx) * inv,
      dbx = (cy - ay) * inv,
      dby = (ax - cx) * inv;
    const zc = v[c + 2] ?? 0,
      za = (v[a + 2] ?? 0) - zc,
      zb = (v[b + 2] ?? 0) - zc;
    let waRow = dax * (minX + 0.5 - cx) + day * (minY + 0.5 - cy);
    let wbRow = dbx * (minX + 0.5 - cx) + dby * (minY + 0.5 - cy);
    for (let y = minY; y <= maxY; y++, waRow += day, wbRow += dby) {
      let wa = waRow,
        wb = wbRow,
        j = y * w + minX;
      for (let x = minX; x <= maxX; x++, j++, wa += dax, wb += dbx) {
        const wc = 1 - wa - wb;
        if (wa < -0.00002 || wb < -0.00002 || wc < -0.00002) continue;
        const z = zc + za * wa + zb * wb;
        if (z >= (depth[j] ?? 0)) continue;
        depth[j] = z;
        const k = j * 4;
        rgba[k] = (v[a + 3] ?? 0) * wa + (v[b + 3] ?? 0) * wb + (v[c + 3] ?? 0) * wc;
        rgba[k + 1] = (v[a + 4] ?? 0) * wa + (v[b + 4] ?? 0) * wb + (v[c + 4] ?? 0) * wc;
        rgba[k + 2] = (v[a + 5] ?? 0) * wa + (v[b + 5] ?? 0) * wb + (v[c + 5] ?? 0) * wc;
        rgba[k + 3] = 255;
      }
    }
  }
}

function isLit(node: Object3D): node is Mesh<BufferGeometry, Lit> {
  if (!(node instanceof Mesh)) return false;
  const material: unknown = node.material;
  return material instanceof MeshStandardMaterial || material instanceof MeshBasicMaterial;
}

export class Rasterizer implements Target {
  width = 0;
  height = 0;
  pixels = new Uint8ClampedArray(0);
  depth = new Float32Array(0);
  private cache = new WeakMap<Mesh, Projected>();
  private readonly projectionView = new Matrix4();
  private readonly transform = new Matrix4();
  private readonly normal = new Matrix3();

  setSize(w: number, h: number): void {
    const width = Math.max(1, Math.round(w)),
      height = Math.max(1, Math.round(h));
    if (width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.pixels = new Uint8ClampedArray(width * height * 4);
    this.depth = new Float32Array(width * height);
    this.cache = new WeakMap();
  }

  /** Draws everything visible under `root` and returns the picture as RGBA bytes. */
  render(root: Object3D, camera: Camera): Uint8ClampedArray<ArrayBuffer> {
    this.pixels.fill(0);
    this.depth.fill(Infinity);
    root.updateMatrixWorld(true);
    camera.updateMatrixWorld(true);
    this.projectionView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    root.traverseVisible((node) => {
      if (isLit(node) && node.material.visible) this.draw(node);
    });
    return this.pixels;
  }

  private draw(mesh: Mesh<BufferGeometry, Lit>): void {
    const { geometry, material } = mesh;
    const p = plain(geometry.getAttribute('position'));
    if (!p || !plain(geometry.getAttribute('normal')) || material.opacity < 0.05) return;
    const m = this.transform.multiplyMatrices(this.projectionView, mesh.matrixWorld);
    let cache = this.cache.get(mesh);
    const twoSided = material.side !== FrontSide;
    if (!cache || twoSided !== Boolean(cache.back)) {
      cache = {
        matrix: new Matrix4().makeScale(0, 0, 0),
        version: -1,
        vertices: new Float32Array(p.count * STRIDE),
        back: twoSided ? new Float32Array(p.count * STRIDE) : null,
      };
      this.cache.set(mesh, cache);
    }
    // Draping moves vertices without changing the matrix.
    if (!cache.matrix.equals(m) || cache.version !== p.version) {
      cache.matrix.copy(m);
      cache.version = p.version;
      project(mesh, m, this.normal, cache.vertices, 1, this);
      if (cache.back) project(mesh, m, this.normal, cache.back, -1, this);
    }
    const index = geometry.index?.array;
    fill(cache, index, index ? index.length : p.count, this);
  }
}
