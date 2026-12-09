import type { OrbitBindings } from '../types';

function restFace({ eyes, brows, smile, mouth, performanceShades }: OrbitBindings): void {
  const glance = 0.013 * Math.tanh(Math.sin(0.69) * 4.8),
    lookUp = 0.005 * Math.tanh(Math.sin(0.26) * 4.8);
  for (const { s, eye, x, y, z } of eyes) {
    eye.position.set(x + glance, y + lookUp, z - s * 0.22 * glance);
    eye.scale.y = 1;
  }
  for (const brow of brows) brow.position.y = 0;
  mouth.visible = false;
  mouth.scale.set(0.72, 0.04, 1);
  smile.visible = true;
  if (performanceShades) {
    performanceShades.visible = false;
    performanceShades.position.y = 0.17;
    performanceShades.position.z = 0.1;
    performanceShades.scale.setScalar(0.86);
  }
}

function restLimbs({ arms, pelvis, legs }: OrbitBindings, breath: number, nod: number): void {
  for (const { s, upper, lower, wrist, fingers, thumb } of arms) {
    const onHip = s > 0,
      fist = onHip ? 0.19 : 0.14;
    upper.rotation.set(
      (onHip ? -0.091 : -0.068) + 0.018 * Math.sin(s),
      onHip ? -1.07 : 0.035,
      onHip ? 0.778 + 0.01 * breath : -0.179 - 0.018 * breath,
      'ZXY',
    );
    lower.rotation.set(onHip ? -1.27 : -0.205, 0, onHip ? 0 : -0.029, 'ZXY');
    wrist.rotation.set(onHip ? 0.08 : -0.036, onHip ? 0.18 : -0.105, onHip ? -0.13 : 0.05, 'ZXY');
    fingers.scale.y = 1 - fist * 0.57;
    fingers.rotation.x = -fist * 0.66;
    thumb.rotation.x = 0;
  }
  pelvis.rotation.y = 0.009 * nod;
  for (const { s, upper, knee, ankle } of legs) {
    const legZ = s * 0.058;
    upper.rotation.set(s < 0 ? -0.055 : 0.024, s * 0.023, legZ);
    knee.rotation.x = s < 0 ? 0.082 : -0.029;
    ankle.rotation.set(s < 0 ? -0.024 : 0, s * 0.105, -legZ * 0.78);
  }
}

/** The pose a new character stands in until the stage animator takes over. */
export function restPose(bindings: OrbitBindings): void {
  const { movement, chest, head } = bindings;
  const breath = Math.sin(0.52),
    nod = Math.sin(0.16);
  movement.position.y = 0;
  chest.position.x = 0;
  chest.position.y = 0.916 + 0.006 * breath;
  chest.rotation.set(0.004 * breath, -0.027 + 0.023 * nod, -0.013);
  chest.scale.y = 1 + 0.0045 * breath;
  head.rotation.set(0.009 * breath, 0.047 + 0.024 * nod, 0.027 + 0.012 * Math.sin(0.32));
  restFace(bindings);
  restLimbs(bindings, breath, nod);
}
