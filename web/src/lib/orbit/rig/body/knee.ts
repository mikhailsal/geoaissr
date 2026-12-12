import { Vector3, type Object3D } from 'three';
import { attribute, isPart, oval, type Part } from '../kit';

// A ball inside each knee. A leg is two open tubes, and a knee bent as far as a squat turns
// their ends towards the viewer. The ball reaches just past both rims, so no end is ever seen
// open. `layers` is 2 where a garment covers the knee of a bare leg.
export function drawKneeBall(upper: Object3D, knee: Object3D, layers = 1): void {
  const tubes = (part: Object3D): Part[] => part.children.filter(isPart).slice(0, layers);
  const point = new Vector3(),
    centre = new Vector3();
  // The distance from `pivot` to the farthest vertex on the top or the bottom rim of a tube.
  const rim = (tube: Part, top: boolean, pivot: Vector3): number => {
    const positions = attribute(tube.geometry, 'position');
    let end = top ? -Infinity : Infinity,
      far = 0;
    for (let i = 0; i < positions.count; i++)
      end = top ? Math.max(end, positions.getY(i)) : Math.min(end, positions.getY(i));
    for (let i = 0; i < positions.count; i++) {
      if (Math.abs(positions.getY(i) - end) < 1e-6)
        far = Math.max(far, point.fromBufferAttribute(positions, i).distanceTo(pivot));
    }
    return far;
  };
  const thighs = tubes(upper),
    shins = tubes(knee);
  thighs.forEach((thigh, i) => {
    const shin = shins[i];
    if (!shin) return;
    const r = 1.02 * Math.max(rim(thigh, false, knee.position), rim(shin, true, centre));
    oval(knee, thigh.userData.paint, [0, 0, 0], [r, r, r], null, thigh.userData.surface);
  });
}
