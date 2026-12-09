/**
 * The Orbit Studio character rig, read straight from `vendor/orbit-rig`.
 * It is imported by path and is not an installed package: a copy in `node_modules` kept the
 * old files after `git pull` until the next `bun install`, and the client was built from them.
 */
export { createAvatar } from '../../../../vendor/orbit-rig/model.js';
export type { OrbitArm, OrbitBindings, OrbitRig } from '../../../../vendor/orbit-rig/model.js';
export { Rasterizer } from '../../../../vendor/orbit-rig/raster.js';
