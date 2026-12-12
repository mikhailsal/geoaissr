/**
 * The character rig: procedural models of the figure, its wardrobe and a software rasterizer.
 * The rest of the game builds and draws figures through this module.
 */
export { createAvatar } from './rig/avatar';
export { skirtData } from './rig/lower';
export { Rasterizer } from './rig/raster';
export type { OrbitArm, OrbitBindings, OrbitRig } from './rig/types';
