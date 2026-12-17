import type { ExerciseScript } from '../types.ts';

export const barbellBackSquat: ExerciseScript = {
  id: 'barbell-back-squat',
  name: 'Barbell back squat',
  stance: { width: 0.36, turnout: 15 },
  props: [{ id: 'bar', kind: 'barbell', on: 'chest', at: [0, 0.23, -0.085], level: true }],
  hands: { grip: 'bar', width: 0.82, pole: [0, -1, -0.7] },
  balance: { keep: 'bar', adjust: { 'pelvis.pitch': 1, 'hip.flex': 1 } },
  trace: 'bar.plateL',
  poses: {
    top: { 'hip.flex': 2, 'hip.abd': 4, 'knee.flex': 4, 'neck.flex': -3 },
    bottom: { 'hip.flex': 100, 'hip.abd': 14, 'hip.rot': 10, 'knee.flex': 135, 'spine.flex': 4, 'neck.flex': -20 },
  },
  timeline: 'start top | hold 0.3 | to bottom 1.5 ease | hold 0.25 | to top 1.0 ease | hold 0.35',
  still: 'bottom',
};
