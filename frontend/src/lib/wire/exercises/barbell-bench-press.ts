import type { ExerciseScript } from '../types.ts';

export const barbellBenchPress: ExerciseScript = {
  id: 'barbell-bench-press',
  name: 'Barbell bench press',
  support: 'fixed',
  root: [0, 0.57, 0.3],
  stance: { width: 0.55, turnout: 20, z: 0.82 },
  props: [
    { id: 'bench', kind: 'bench', on: 'world' },
    { id: 'bar', kind: 'barbell', on: 'world', at: [0, 1.1, -0.17] },
  ],
  hands: { grip: 'bar', width: 0.84 },
  defaults: { 'pelvis.pitch': -90, 'hip.flex': 20, 'knee.flex': 90, 'neck.flex': 5 },
  poses: {
    top: {},
    bottom: { 'bar.y': -0.36, 'bar.z': 0.1 },
  },
  timeline: 'start top | hold 0.3 | to bottom 1.4 ease | hold 0.2 | to top 1.0 ease | hold 0.3',
  trace: 'bar.plateL',
  camera: { yaw: [35, 85], pitch: 18 },
  still: 'bottom',
};
