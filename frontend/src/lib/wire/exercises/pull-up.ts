import type { ExerciseScript } from '../types.ts';

export const pullUp: ExerciseScript = {
  id: 'pull-up',
  name: 'Pull-up',
  support: 'hands',
  props: [{ id: 'bar', kind: 'pullupBar', on: 'world', at: [0, 2.25, 0], params: { height: 2.25, width: 1.2 } }],
  hands: { grip: 'bar', width: 0.9, pole: [1, -0.5, -0.3] },
  defaults: { 'shoulder.abd': 165, 'hip.flex': 8, 'knee.flex': 25 },
  poses: {
    hang: { 'root.y': 0, 'neck.flex': -5 },
    top: { 'root.y': 0.5, 'hip.flex': 18, 'knee.flex': 45, 'neck.flex': -15, 'spine.flex': -6 },
  },
  timeline: 'start hang | hold 0.4 | to top 1.0 ease | hold 0.3 | to hang 1.6 ease',
  trace: 'head',
  camera: { yaw: [20, 75], pitch: 4 },
  still: 'top',
};
