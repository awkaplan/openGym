// The wireframe exercise figure: an original rigged character animated from short scripts.
// docs/dev/WIREFRAME.md explains the script format.


export { mount, type Player, type PlayerOptions } from './player.ts';
export { toSVG, type SvgOptions } from './svg.ts';
export { sceneFor } from './scene.ts';
export { JOINTS } from './rig.ts';
export type { ExerciseScript, Pose, PropSpec } from './types.ts';
export { EXERCISES, scriptByName } from './catalog.ts';
