import type { ExerciseScript } from '../types.ts';

export const dumbbellHammerCurl: ExerciseScript = {
  id: 'dumbbell-hammer-curl',
  name: 'Dumbbell hammer curl',
  stance: { width: 0.3, turnout: 8 },
  props: [
    { id: 'dbL', kind: 'dumbbell', on: 'handL' },
    { id: 'dbR', kind: 'dumbbell', on: 'handR' },
  ],
  defaults: { 'knee.flex': 6, 'hip.flex': 4, 'shoulder.abd': 9, 'dbL.yaw': 90, 'dbR.yaw': 90 },
  poses: {
    down: { 'elbow.flex': 6 },
    up: { 'elbow.flex': 128, 'shoulder.flex': 12, 'wrist.flex': 6 },
  },
  timeline: 'start down | hold 0.3 | to up 1.0 ease | hold 0.3 | to down 1.7 ease | hold 0.1',
  trace: 'dbL',
  camera: { yaw: [40, 95], pitch: 8 },
  still: 'up',
};
