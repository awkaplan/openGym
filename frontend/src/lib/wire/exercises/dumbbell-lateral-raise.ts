import type { ExerciseScript } from '../types.ts';

export const dumbbellLateralRaise: ExerciseScript = {
  id: 'dumbbell-lateral-raise',
  name: 'Dumbbell lateral raise',
  stance: { width: 0.3, turnout: 8 },
  props: [
    { id: 'dbL', kind: 'dumbbell', on: 'handL' },
    { id: 'dbR', kind: 'dumbbell', on: 'handR' },
  ],
  defaults: { 'knee.flex': 8, 'hip.flex': 6, 'spine.flex': 4, 'elbow.flex': 12, 'shoulder.flex': 12, 'dbL.yaw': 90, 'dbR.yaw': 90 },
  poses: {
    down: { 'shoulder.abd': 12 },
    up: { 'shoulder.abd': 86, 'elbow.flex': 18 },
  },
  timeline: 'start down | hold 0.4 | to up 1.1 ease | hold 0.3 | to down 1.8 ease',
  trace: 'dbL',
  camera: { yaw: [-10, 45], pitch: 8 },
  still: 'up',
};
