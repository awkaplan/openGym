import type { ExerciseScript } from '../types.ts';

export const dumbbellInclineBenchPress: ExerciseScript = {
  id: 'dumbbell-incline-bench-press',
  name: 'Dumbbell incline bench press',
  support: 'fixed',
  root: [0, 0.59, 0.04],
  stance: { width: 0.5, turnout: 15, z: 0.6 },
  props: [
    { id: 'bench', kind: 'bench', on: 'world', params: { incline: 35 } },
    { id: 'dbL', kind: 'dumbbell', on: 'world', at: [0.13, 1.4, -0.35] },
    { id: 'dbR', kind: 'dumbbell', on: 'world', at: [-0.13, 1.4, -0.35] },
  ],
  grips: {
    L: { prop: 'dbL', pole: [0.6, -1, -0.5] },
    R: { prop: 'dbR', pole: [-0.6, -1, -0.5] },
  },
  defaults: { 'pelvis.pitch': -55, 'hip.flex': -30, 'knee.flex': 90, 'neck.flex': 5 },
  poses: {
    top: {},
    bottom: { 'dbL.x': 0.2, 'dbR.x': -0.2, 'dbL.y': -0.44, 'dbR.y': -0.44, 'dbL.z': 0.12, 'dbR.z': 0.12 },
  },
  timeline: 'start top | hold 0.3 | to bottom 1.5 ease | hold 0.2 | to top 1.0 ease | hold 0.3',
  trace: 'dbL',
  camera: { yaw: [10, 65], pitch: 15 },
  still: 'bottom',
};
