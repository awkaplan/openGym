import type { ExerciseScript } from '../types.ts';

// Side-on to the left column (the station runs back from it): the right hand takes the low cable across the front of the body
// and raises it out to the side, the left hand steadies on the column.
export const cableSingleArmLateralRaise: ExerciseScript = {
  id: 'cable-single-arm-lateral-raise',
  name: 'Single-arm cable lateral raise',
  stance: { width: 0.3, turnout: 8 },
  props: [
    { id: 'station', kind: 'station', on: 'world', at: [0.58, 0, -0.67], turn: -90, params: { pulleyL: 0.3, pulleyR: 0.3, stacks: 2 } },
    { id: 'handle', kind: 'dHandle', on: 'handR', toward: 'station.pulleyL' },
  ],
  grips: { L: { prop: 'station', point: 'columnL', pole: [0.3, -1, -0.6] } },
  links: [{ from: 'station.pulleyL', to: 'handle.hook', kind: 'cable' }],
  defaults: { 'pelvis.roll': -4, 'knee.flex': 6, 'hip.flex': 4, 'neck.flex': -3 },
  poses: {
    low: { 'shoulderR.abd': -22, 'shoulderR.flex': 22, 'shoulderR.rot': 0, 'elbowR.flex': 12 },
    top: { 'shoulderR.abd': 95, 'shoulderR.flex': 18, 'shoulderR.rot': -10, 'elbowR.flex': 15 },
  },
  timeline: 'start low | hold 0.3 | to top 1.1 ease | hold 0.35 | to low 1.8 ease | hold 0.2',
  trace: 'handle',
  camera: { yaw: [-40, 15], pitch: 10 },
  still: 'top',
};
