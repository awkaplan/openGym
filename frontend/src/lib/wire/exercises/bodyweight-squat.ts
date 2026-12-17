import type { ExerciseScript } from '../types.ts';

export const bodyweightSquat: ExerciseScript = {
  id: 'bodyweight-squat',
  name: 'Bodyweight squat',
  stance: { width: 0.36, turnout: 15 },
  balance: { keep: 'com', adjust: { 'pelvis.pitch': 1, 'hip.flex': 1 } },
  defaults: { 'shoulder.abd': 6, 'elbow.flex': 8 },
  poses: {
    top: { 'hip.flex': 2, 'hip.abd': 4, 'knee.flex': 4 },
    bottom: { 'hip.flex': 100, 'hip.abd': 14, 'hip.rot': 10, 'knee.flex': 135, 'shoulder.flex': 90, 'shoulder.abd': 0, 'neck.flex': -15 },
  },
  timeline: 'start top | hold 0.3 | to bottom 1.4 ease | hold 0.2 | to top 1.0 ease | hold 0.35',
  still: 'bottom',
};
