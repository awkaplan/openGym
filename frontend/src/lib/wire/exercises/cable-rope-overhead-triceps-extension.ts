import type { ExerciseScript } from '../types.ts';

// Facing away from one low pulley, a step out and leaning into it: the rope starts behind the
// head with the elbows up by the ears and the hands press forward and up until the arms are long.
export const cableRopeOverheadTricepsExtension: ExerciseScript = {
  id: 'cable-rope-overhead-triceps-extension',
  name: 'Overhead cable triceps extension (rope)',
  stance: { width: 0.3, turnout: 8, stagger: 0.45, z: 0.1 },
  props: [
    { id: 'station', kind: 'station', on: 'world', at: [-0.67, 0, -0.8], params: { pulleyL: 0.3 } },
    { id: 'rope', kind: 'rope', on: 'hands', toward: 'station.pulleyL' },
  ],
  links: [{ from: 'station.pulleyL', to: 'rope.hook', kind: 'cable' }],
  defaults: {
    'pelvis.pitch': 28, 'spine.flex': 8, 'chest.flex': 4, 'hip.flex': 28, 'hipL.flex': 45, 'kneeL.flex': 30, 'knee.flex': 6,
    'neck.flex': -25, 'shoulder.abd': -12, 'shoulder.rot': 0,
  },
  poses: {
    stretch: { 'shoulder.flex': 168, 'elbow.flex': 130 },
    long: { 'shoulder.flex': 172, 'elbow.flex': 8 },
  },
  timeline: 'start stretch | hold 0.3 | to long 1.0 ease | hold 0.3 | to stretch 1.7 ease | hold 0.25',
  trace: 'rope',
  camera: { yaw: [55, 100], pitch: 10 },
  still: 'stretch',
};
