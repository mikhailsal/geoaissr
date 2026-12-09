# Orbit Studio character rig

This folder contains the procedural meshes, wardrobe catalog, skeletal animator and software rasterizer from Orbit Studio v3, source revision `d483efc259a1714a30b36b9f0c11dae4e4f6de66`. It uses the upstream module layout so that changes to styles or gestures can be compared with Studio.

The folder is not an installed package. `web/src/lib/orbit/rig.ts` imports `model.js` and `raster.js` by path, and the rest of the game imports the rig only through that module, so a build always uses the files of the checkout. (As a `file:` package, the copy in `node_modules` kept the old files after `git pull` until the next `bun install`.)

The application supplies Three.js r160 through npm (`three` in the root `package.json`). The optional head-decorator callback runs during assembly so custom robot details follow the same skeleton and batching path as the standard face. GeoAIssr owns the display scheduler, robot decoration and component lifecycle in `web/src/lib/orbit`.

GeoAIssr poses the rig itself. `bindAvatar` exposes the joints as `bindings`, and `web/src/lib/orbit/animator.ts` drives them from the choreography in `web/src/lib/orbit` (emotes, stunts, the timeline that continues a repeated gesture, and the correction that keeps hands outside the head and torso). The Studio animator `update` stays in `model.js` unchanged for comparison with upstream; the game does not call it.

Three parts are not in Studio. `kneeBall` in `model.js` puts a ball inside each knee, because a leg is two open tubes and a deep squat turns their ends towards the viewer. `drawSkirt` in `lower-styles.js` builds the hanging part of a skirt as a joint of its own (`bindings.skirt`) with the smooth line of its ribs and a dark lining for its inside, and `raster.js` redraws a mesh whose vertices changed: `web/src/lib/orbit/skirt.ts` drapes the skirt over the legs. And `rigArm` in `model.js` adds a boxing glove over each hand (`arm.glove`). It is hidden when the rig is built, and the stage animator shows it for the boxing gesture.
