import type { ExerciseScript } from '../types.ts';

export const wallSit: ExerciseScript = {
  id: 'wall-sit',
  name: 'Wall sit',
  support: 'fixed',
  root: [0, 0.83, -0.02],
  stance: { width: 0.3, turnout: 8, z: 0.43 },
  props: [{ id: 'wall', kind: 'wall', on: 'world', at: [0, 0, -0.14] }],
  defaults: { 'shoulder.abd': 8, 'elbow.flex': 8, 'neck.flex': 0 },
  poses: {
    stand: { 'hip.flex': 20, 'knee.flex': 30 },
    sit: { 'root.y': -0.31, 'hip.flex': 90, 'knee.flex': 90 },
  },
  timeline: 'start stand | hold 0.4 | to sit 1.3 ease | hold 2.4 | to stand 1.1 ease | hold 0.3',
  trace: 'pelvis',
  camera: { yaw: [40, 90], pitch: 10 },
  still: 'sit',
};
