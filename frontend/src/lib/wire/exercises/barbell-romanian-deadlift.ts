import type { ExerciseScript } from '../types.ts';

export const barbellRomanianDeadlift: ExerciseScript = {
  id: 'barbell-romanian-deadlift',
  name: 'Barbell Romanian deadlift',
  stance: { width: 0.28, turnout: 5 },
  props: [{ id: 'bar', kind: 'barbell', on: 'hands' }],
  // The hips travel back and forth so the bar stays over mid-foot.
  balance: { keep: 'bar', adjust: { 'root.z': 0.01 } },
  defaults: { 'shoulder.abd': 5 },
  poses: {
    top: { 'knee.flex': 6, 'hip.flex': 6, 'shoulder.flex': 8, 'neck.flex': -3 },
    bottom: {
      'pelvis.pitch': 68, 'spine.flex': 6, 'hip.flex': 80, 'knee.flex': 22,
      'shoulder.flex': 70, 'neck.flex': -22,
    },
  },
  timeline: 'start top | hold 0.3 | to bottom 3.0 ease | hold 0.15 | to top 1.1 ease | hold 0.3',
  trace: 'bar.plateL',
  camera: { yaw: [35, 80], pitch: 10 },
  still: 'bottom',
};
