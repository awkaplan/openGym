import type { ExerciseScript } from '../types.ts';

// A loop band over the bar, both knees resting in it: two strands from the bar down to the
// knees and the bottom of the loop under the shins.
export const bandAssistedPullUp: ExerciseScript = {
  id: 'band-assisted-pull-up',
  name: 'Band-assisted pull-up',
  support: 'hands',
  props: [{ id: 'bar', kind: 'pullupBar', on: 'world', at: [0, 2.25, 0], params: { height: 2.25, width: 1.2 } }],
  hands: { grip: 'bar', width: 0.9, pole: [1, -0.5, -0.3] },
  links: [
    { from: 'bar@0.03,0,0', to: 'shinL@-0.03,-0.07,0.05', kind: 'band' },
    { from: 'bar@-0.03,0,0', to: 'shinR@0.03,-0.07,0.05', kind: 'band' },
    { from: 'shinL@0,-0.07,0.05', to: 'shinR@0,-0.07,0.05', kind: 'band' },
  ],
  defaults: { 'shoulder.abd': 165, 'hip.flex': 52, 'knee.flex': 112, 'ankle.flex': -20 },
  poses: {
    hang: { 'root.y': 0, 'neck.flex': -5 },
    top: { 'root.y': 0.5, 'hip.flex': 60, 'knee.flex': 112, 'neck.flex': -15, 'spine.flex': -6 },
  },
  timeline: 'start hang | hold 0.4 | to top 1.0 ease | hold 0.3 | to hang 1.6 ease',
  trace: 'head',
  camera: { yaw: [35, 85], pitch: 4 },
  still: 'top',
};
