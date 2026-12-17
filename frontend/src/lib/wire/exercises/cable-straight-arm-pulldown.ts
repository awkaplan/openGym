import type { ExerciseScript } from '../types.ts';

export const cableStraightArmPulldown: ExerciseScript = {
  id: 'cable-straight-arm-pulldown',
  name: 'Straight-arm cable pulldown',
  stance: { width: 0.3, turnout: 8 },
  props: [
    // The left column's high pulley straight in front.
    { id: 'station', kind: 'station', on: 'world', at: [-0.67, 0, 0.9], params: { pulleyL: 2.0, pulleyR: 2.0 } },
    { id: 'rope', kind: 'rope', on: 'hands', toward: 'station.pulleyL' },
  ],
  links: [{ from: 'station.pulleyL', to: 'rope.hook', kind: 'cable' }],
  // A slight hip hinge held still, soft knees; the arms sweep from eye height to the thighs.
  defaults: {
    'pelvis.pitch': 22, 'hip.flex': 30, 'knee.flex': 18, 'neck.flex': -12,
    'shoulder.abd': -6, 'shoulder.rot': -10, 'elbow.flex': 14,
  },
  balance: { keep: 'com', adjust: { 'root.z': 0.004 } },
  poses: {
    top: { 'shoulder.flex': 122 },
    bottom: { 'shoulder.flex': 20, 'shoulder.abd': -10 },
  },
  timeline: 'start top | hold 0.3 | to bottom 1.1 ease | hold 0.3 | to top 1.6 ease | hold 0.2',
  trace: 'handL',
  camera: { yaw: [40, 90], pitch: 8 },
  still: 'bottom',
};
