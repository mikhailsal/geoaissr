import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2, type Object3D } from 'three';
import { PI, TAU, at, mesh, type Paint, type Part } from '../kit';
import { faceZ } from '../face-surface';

export type Point2 = readonly [number, number];
/** A rounded spot: its centre, its radius, how flat it is and its angle. */
export type Spot = readonly [x: number, y: number, r: number, stretch?: number, angle?: number];

/** The longest edge, squared, that a sticker triangle may keep before it is split. */
const MAX_EDGE_SQUARED = 0.036 * 0.036;

export function starPoints(radius: number, count = 5, inner = 0.45): Point2[] {
  const points: Point2[] = [];
  for (let i = 0; i < count * 2; i++) {
    const angle = PI / 2 + (i * PI) / count,
      r = i % 2 === 1 ? radius * inner : radius;
    points.push([Math.cos(angle) * r, Math.sin(angle) * r]);
  }
  return points;
}

/** The corners and the triangles of an outline, split until no edge is long. */
function refineTriangles(
  points: readonly Point2[],
  triangles: readonly (readonly number[])[],
): { vertices: Point2[]; index: number[] } {
  const vertices: Point2[] = [...points],
    index: number[] = [],
    midpoints = new Map<string, number>();
  const midpoint = (a: number, b: number): number => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    const known = midpoints.get(key);
    if (known !== undefined) return known;
    const [vx, vy] = at(vertices, a),
      [wx, wy] = at(vertices, b),
      i = vertices.length;
    vertices.push([(vx + wx) * 0.5, (vy + wy) * 0.5]);
    midpoints.set(key, i);
    return i;
  };
  const edgeLength = (a: number, b: number): number => {
    const [ax, ay] = at(vertices, a),
      [bx, by] = at(vertices, b);
    return (ax - bx) ** 2 + (ay - by) ** 2;
  };
  const triangulate = (first: number, second: number, third: number): void => {
    const ab = edgeLength(first, second),
      bc = edgeLength(second, third),
      ca = edgeLength(third, first);
    const longest = Math.max(ab, bc, ca);
    if (longest <= MAX_EDGE_SQUARED) {
      index.push(first, second, third);
      return;
    }
    // Split the longest edge: turn the triangle so that edge comes first.
    let [a, b, c] = [first, second, third];
    if (longest === bc) [a, b, c] = [second, third, first];
    else if (longest === ca) [a, b, c] = [third, first, second];
    const middle = midpoint(a, b);
    triangulate(a, middle, c);
    triangulate(middle, b, c);
  };
  for (const triangle of triangles) {
    const a = at(triangle, 0),
      b = at(triangle, 1),
      c = at(triangle, 2);
    const [ax, ay] = at(points, a),
      [bx, by] = at(points, b),
      [cx, cy] = at(points, c);
    const forward = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) > 0;
    triangulate(a, forward ? b : c, forward ? c : b);
  }
  return { vertices, index };
}

// A nose or cheek is curved enough that a flat sticker will float at its
// corners. Project the entire polygon, including any interior diagonals.
export function polygon(
  parent: Object3D,
  points: readonly Point2[],
  depth: (x: number, y: number) => number,
  color: Paint,
): Part {
  const outline = points.map(([x, y]) => new Vector2(x, y));
  const triangles = ShapeUtils.triangulateShape(outline, []);
  const { vertices, index } = refineTriangles(points, triangles);
  const pos = vertices.flatMap(([x, y]) => [x, y, depth(x, y)]);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return mesh(parent, geometry, color);
}

/** A flat shape turned by `angle` around (cx, cy) and laid on the face. */
export function headDecal(
  parent: Object3D,
  cx: number,
  cy: number,
  points: readonly Point2[],
  color: Paint,
  angle = 0,
  offset = 0.008,
): Part {
  const cs = Math.cos(angle),
    sn = Math.sin(angle);
  const projected = points.map(([x, y]): Point2 => [cx + x * cs - y * sn, cy + x * sn + y * cs]);
  return polygon(parent, projected, (x, y) => faceZ(x, y) + offset, color);
}

/** Round spots lying on the face, merged into one mesh. */
export function roundedSpots(
  head: Object3D,
  spots: readonly Spot[],
  color: Paint,
  depth = 0.0065,
): void {
  if (spots.length === 0) return;
  const vertices: number[] = [],
    index: number[] = [],
    sides = 12;
  for (const [x, y, r, stretch = 0.84, angle = 0] of spots) {
    const start = vertices.length / 3,
      cs = Math.cos(angle),
      sn = Math.sin(angle);
    vertices.push(x, y, faceZ(x, y) + depth + 0.001);
    for (let i = 0; i < sides; i++) {
      const a = (i * TAU) / sides,
        dx = r * Math.cos(a),
        dy = r * stretch * Math.sin(a);
      const px = x + dx * cs - dy * sn,
        py = y + dx * sn + dy * cs;
      vertices.push(px, py, faceZ(px, py) + depth);
      index.push(start, start + i + 1, start + ((i + 1) % sides) + 1);
    }
  }
  const geom = new BufferGeometry();
  geom.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geom.setIndex(index);
  geom.computeVertexNormals();
  mesh(head, geom, color);
}
