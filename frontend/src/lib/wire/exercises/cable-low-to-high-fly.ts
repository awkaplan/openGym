import type { ExerciseScript } from '../types.ts';

// Standing between the columns, a handle from each low pulley: the arms sweep from low at the
// sides up and in to upper-chest height, the elbows keeping the same slight bend throughout.
export const cableLowToHighFly: ExerciseScript = {
  id: 'cable-low-to-high-fly',
  name: 'Low-to-high cable fly',
  stance: { width: 0.3, turnout: 8, stagger: 0.3, z: 0.45 },
  props: [
    { id: 'station', kind: 'station', on: 'world', at: [0, 0, -0.05], params: { pulleyL: 0.3, pulleyR: 0.3 } },
    { id: 'handleL', kind: 'dHandle', on: 'handL', toward: 'station.pulleyL' },
    { id: 'handleR', kind: 'dHandle', on: 'handR', toward: 'station.pulleyR' },
  ],
  links: [
    { from: 'station.pulleyL', to: 'handleL.hook', kind: 'cable' },
    { from: 'station.pulleyR', to: 'handleR.hook', kind: 'cable' },
  ],
  defaults: {
    'pelvis.pitch': 6, 'spine.flex': 2, 'hip.flex': 6, 'hipL.flex': 18, 'kneeL.flex': 14, 'knee.flex': 5,
    'neck.flex': -6, 'elbow.flex': 18,
  },
  poses: {
    low: { 'shoulder.flex': -4, 'shoulder.abd': 30, 'shoulder.rot': 35 },
    high: { 'shoulder.flex': 82, 'shoulder.abd': -8, 'shoulder.rot': 35 },
  },
  timeline: 'start low | hold 0.3 | to high 1.0 ease | hold 0.35 | to low 1.8 ease | hold 0.2',
  trace: 'handleR',
  camera: { yaw: [-10, 55], pitch: 12 },
  still: 'high',
};
