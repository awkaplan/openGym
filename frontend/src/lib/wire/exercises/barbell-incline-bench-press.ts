import type { ExerciseScript } from '../types.ts';

export const barbellInclineBenchPress: ExerciseScript = {
  id: 'barbell-incline-bench-press',
  name: 'Barbell incline bench press',
  support: 'fixed',
  root: [0, 0.59, 0.04],
  stance: { width: 0.5, turnout: 15, z: 0.6 },
  props: [
    { id: 'bench', kind: 'bench', on: 'world', params: { incline: 35 } },
    { id: 'bar', kind: 'barbell', on: 'world', at: [0, 1.4, -0.35] },
  ],
  hands: { grip: 'bar', width: 0.8 },
  defaults: { 'pelvis.pitch': -55, 'hip.flex': -30, 'knee.flex': 90, 'neck.flex': 5 },
  poses: {
    top: {},
    bottom: { 'bar.y': -0.48, 'bar.z': 0.14 },
  },
  timeline: 'start top | hold 0.3 | to bottom 1.5 ease | hold 0.2 | to top 1.0 ease | hold 0.3',
  trace: 'bar.plateL',
  camera: { yaw: [25, 70], pitch: 15 },
  still: 'bottom',
};
