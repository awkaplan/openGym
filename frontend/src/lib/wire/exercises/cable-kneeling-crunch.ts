import type { ExerciseScript } from '../types.ts';

export const cableKneelingCrunch: ExerciseScript = {
  id: 'cable-kneeling-crunch',
  name: 'Kneeling cable crunch',
  support: 'knees',
  stance: { width: 0.28 },
  props: [
    // The left column's high pulley straight in front.
    { id: 'station', kind: 'station', on: 'world', at: [-0.67, 0, 0.78], params: { pulleyL: 2.0, pulleyR: 2.0 } },
    { id: 'rope', kind: 'rope', on: 'hands', toward: 'station.pulleyL' },
  ],
  links: [{ from: 'station.pulleyL', to: 'rope.hook', kind: 'cable' }],
  // Hands by the sides of the head, elbows forward: the arms ride with the trunk.
  defaults: {
    'ankle.flex': -90,
    'shoulder.flex': 115, 'shoulder.abd': 5, 'shoulder.rot': -25, 'elbow.flex': 145,
  },
  poses: {
    top: { 'pelvis.pitch': 8, 'hip.flex': 10 },
    bottom: { 'pelvis.pitch': 20, 'hip.flex': 30, 'spine.flex': 32, 'chest.flex': 28, 'neck.flex': 12 },
  },
  timeline: 'start top | hold 0.3 | to bottom 1.2 ease | hold 0.4 | to top 1.5 ease | hold 0.2',
  trace: 'head',
  camera: { yaw: [35, 90], pitch: 10 },
  still: 'bottom',
};
