import type { ExerciseScript } from '../types.ts';

export const dumbbellRomanianDeadlift: ExerciseScript = {
  id: 'dumbbell-romanian-deadlift',
  name: 'Dumbbell Romanian deadlift',
  stance: { width: 0.28, turnout: 5 },
  props: [
    { id: 'dbL', kind: 'dumbbell', on: 'handL' },
    { id: 'dbR', kind: 'dumbbell', on: 'handR' },
  ],
  // The hips travel back and forth so the dumbbells stay just in front of mid-foot, clear of the legs.
  balance: { keep: 'dbL@0,0,-0.06', adjust: { 'root.z': 0.01 } },
  defaults: { 'shoulder.abd': 1 },
  poses: {
    top: { 'knee.flex': 6, 'hip.flex': 6, 'shoulder.flex': 8, 'neck.flex': -3 },
    bottom: {
      'pelvis.pitch': 68, 'spine.flex': 6, 'hip.flex': 80, 'knee.flex': 22,
      'shoulder.flex': 70, 'neck.flex': -22,
    },
  },
  timeline: 'start top | hold 0.3 | to bottom 3.0 ease | hold 0.15 | to top 1.1 ease | hold 0.3',
  trace: 'dbL',
  camera: { yaw: [30, 85], pitch: 10 },
  still: 'bottom',
};
