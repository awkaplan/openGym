import type { ExerciseScript } from '../types.ts';

export const cableKneelingLatPulldown: ExerciseScript = {
  id: 'cable-kneeling-lat-pulldown',
  name: 'Kneeling cable lat pulldown',
  support: 'knees',
  stance: { width: 0.28 },
  props: [
    // The left column's high pulley straight in front.
    { id: 'station', kind: 'station', on: 'world', at: [-0.67, 0, 0.55], params: { pulleyL: 2.0, pulleyR: 2.0 } },
    { id: 'bar', kind: 'latBar', on: 'world', at: [0, 1.5, 0.14], params: { length: 1.1 } },
  ],
  hands: { grip: 'bar', width: 0.8, pole: [0.6, -1, -0.6] },
  links: [{ from: 'station.pulleyL', to: 'bar.hook', kind: 'cable' }],
  defaults: { 'knee.flex': 90, 'ankle.flex': -90, 'pelvis.pitch': -8, 'hip.flex': -8 },
  poses: {
    top: { 'neck.flex': -8 },
    bottom: { 'bar.y': -0.5, 'bar.z': -0.01, 'pelvis.pitch': -14, 'hip.flex': -14, 'chest.flex': -8, 'neck.flex': -4 },
  },
  timeline: 'start top | hold 0.3 | to bottom 1.1 ease | hold 0.3 | to top 1.6 ease | hold 0.2',
  trace: 'bar',
  camera: { yaw: [25, 85], pitch: 8 },
  still: 'bottom',
};
