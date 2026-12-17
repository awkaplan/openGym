import type { ExerciseScript } from '../types.ts';

export const dumbbellBenchSupportedRow: ExerciseScript = {
  id: 'dumbbell-bench-supported-row',
  name: 'Single-arm dumbbell row',
  stance: { width: 0.38, turnout: 6, stagger: 0.3 },
  props: [
    { id: 'bench', kind: 'bench', on: 'world', at: [0.14, 0, 1.12] },
    { id: 'db', kind: 'dumbbell', on: 'handR' },
  ],
  grips: { L: { prop: 'bench', point: 'head', offset: [-0.06, 0, 0], pole: [0.4, -1, 0] } },
  defaults: {
    'pelvis.pitch': 84, 'hip.flex': 110, 'knee.flex': 48, 'spine.flex': -4, 'chest.flex': -4, 'neck.flex': -40,
    'shoulderR.flex': 76, 'shoulderR.abd': 6, 'elbowR.flex': 4, 'db.yaw': 90,
  },
  poses: {
    down: {},
    up: { 'shoulderR.flex': -8, 'shoulderR.abd': 10, 'elbowR.flex': 100, 'chest.twist': -8 },
  },
  timeline: 'start down | hold 0.3 | to up 1.0 ease | hold 0.3 | to down 1.6 ease | hold 0.2',
  trace: 'db',
  camera: { yaw: [-80, -20], pitch: 14 },
  still: 'up',
};
