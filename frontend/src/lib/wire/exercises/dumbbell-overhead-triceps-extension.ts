import type { ExerciseScript } from '../types.ts';

// One dumbbell in both hands: it moves in the world and the arms reach it, so both hands stay on
// the top plate and the elbows find their own place by the head.
export const dumbbellOverheadTricepsExtension: ExerciseScript = {
  id: 'dumbbell-overhead-triceps-extension',
  name: 'Dumbbell overhead triceps extension',
  stance: { width: 0.34, turnout: 8 },
  props: [{ id: 'db', kind: 'dumbbell', on: 'world', at: [0, 1.46, -0.2] }],
  grips: {
    L: { prop: 'db', offset: [0.05, -0.034, 0], pole: [0.3, 1, 0.3] },
    R: { prop: 'db', offset: [0.05, 0.034, 0], pole: [-0.3, 1, 0.3] },
  },
  defaults: { 'knee.flex': 6, 'hip.flex': 3, 'spine.flex': -3, 'neck.flex': 8, 'db.roll': 90 },
  poses: {
    bottom: { 'db.pitch': -20 },
    mid: { 'db.y': 0.3, 'db.z': 0.02, 'db.pitch': -10 },
    top: { 'db.y': 0.53, 'db.z': 0.17 },
  },
  timeline: 'start top | hold 0.3 | to mid 0.9 in | to bottom 0.8 out | hold 0.2 | to mid 0.6 in | to top 0.6 out | hold 0.2',
  trace: 'db',
  camera: { yaw: [35, 95], pitch: 8 },
  still: 'bottom',
};
