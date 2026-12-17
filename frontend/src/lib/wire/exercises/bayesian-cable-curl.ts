import type { ExerciseScript } from '../types.ts';

// Both arms at once: facing away from the two low pulleys, a step forward, the cables pull each
// arm back behind the body and the curl starts from there with the elbows staying back.
export const bayesianCableCurl: ExerciseScript = {
  id: 'bayesian-cable-curl',
  name: 'Bayesian cable curl',
  aliases: ['Bayesian curl', 'Cable Bayesian curl', 'Bayesian curls', 'Bayesian cable curls'],
  stance: { width: 0.26, turnout: 8, stagger: 0.36 },
  props: [
    { id: 'station', kind: 'station', on: 'world', at: [0, 0, -0.75], params: { width: 1.3, pulleyL: 0.3, pulleyR: 0.3 } },
    { id: 'handleL', kind: 'dHandle', on: 'handL', toward: 'station.pulleyL' },
    { id: 'handleR', kind: 'dHandle', on: 'handR', toward: 'station.pulleyR' },
  ],
  links: [
    { from: 'station.pulleyL', to: 'handleL.hook', kind: 'cable' },
    { from: 'station.pulleyR', to: 'handleR.hook', kind: 'cable' },
  ],
  defaults: {
    'pelvis.pitch': 8, 'spine.flex': 4, 'hip.flex': 8, 'hipL.flex': 22, 'kneeL.flex': 18, 'knee.flex': 6,
    'neck.flex': -8, 'shoulder.abd': 10, 'shoulder.rot': 15,
  },
  poses: {
    stretch: { 'shoulder.flex': -32, 'elbow.flex': 8 },
    top: { 'shoulder.flex': -18, 'elbow.flex': 135 },
  },
  timeline: 'start stretch | hold 0.3 | to top 1.0 ease | hold 0.3 | to stretch 1.8 ease | hold 0.25',
  trace: 'handleR',
  camera: { yaw: [50, 100], pitch: 10 },
  still: 'top',
};
