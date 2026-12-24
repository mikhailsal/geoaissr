import type { LatLng } from '../../../shared/score';

interface Point {
  x: number;
  y: number;
}

export type Project = (position: LatLng) => Point | null;

export interface PreviousPin extends LatLng {
  id: string;
  name: string;
  ink: string;
  fill: string;
  result: string;
  context: string;
  current?: LatLng;
}

function overlapsZoomControls({ x, y }: Point, height: number, offline: boolean): boolean {
  return offline && x < 70 && y > height - 124;
}

/** Keep displaced pins tappable without stealing current or target clicks. */
function place(
  point: Point,
  occupied: Point[],
  width: number,
  height: number,
  offline: boolean,
): Point {
  const clear = ({ x, y }: Point) =>
    !overlapsZoomControls({ x, y }, height, offline) &&
    occupied.every((p) => Math.hypot(p.x - x, p.y - y) >= 30);
  if (clear(point) || point.x < 0 || point.y < 0 || point.x > width || point.y > height) {
    return point;
  }
  for (let ring = 1; ring <= 4; ring++) {
    for (let i = 0; i < ring * 6; i++) {
      const angle = (i * Math.PI) / (ring * 3);
      const x = point.x + ring * 34 * Math.cos(angle);
      const y = point.y + ring * 34 * Math.sin(angle);
      if (x >= 16 && y >= 16 && x <= width - 16 && y <= height - 16 && clear({ x, y })) {
        return { x, y };
      }
    }
  }
  return point;
}

export function layoutPreviousPins(
  pins: readonly PreviousPin[],
  markers: readonly LatLng[],
  project: Project,
  width: number,
  height: number,
  offline = false,
) {
  const occupied = markers.map(project).filter((point) => point !== null);
  return pins.flatMap((pin) => {
    const anchor = project(pin);
    if (!anchor) return [];
    const position = place(anchor, occupied, width, height, offline);
    occupied.push(position);
    return [{ pin, anchor, position, current: pin.current && project(pin.current) }];
  });
}

/** Only move revealed ghosts. Reserve all unobstructed anchors before displacing any. */
export function layoutGhostPins<T extends LatLng & { isGhost?: boolean }>(
  markers: readonly T[],
  project: Project,
  width: number,
  height: number,
  offline: boolean,
) {
  const occupied: Point[] = [];
  const ghosts: { pin: T; anchor: Point; position: Point }[] = [];
  for (const pin of markers) {
    const anchor = project(pin);
    if (!anchor) continue;
    if (pin.isGhost) ghosts.push({ pin, anchor, position: anchor });
    else occupied.push(anchor);
  }
  const blocked = ghosts.filter(({ anchor }) => {
    if (overlapsZoomControls(anchor, height, offline)) return true;
    // Include the selected radius and keep the hit area clear even before selection.
    if (occupied.some((p) => Math.hypot(p.x - anchor.x, p.y - anchor.y) < 28)) return true;
    occupied.push(anchor);
    return false;
  });
  for (const ghost of blocked) {
    ghost.position = place(ghost.anchor, occupied, width, height, offline);
    occupied.push(ghost.position);
  }
  return ghosts;
}
