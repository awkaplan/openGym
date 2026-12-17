import type { ExerciseScript } from '../types.ts';

export const bandPallofPress: ExerciseScript = {
  id: 'band-pallof-press',
  name: 'Pallof press',
  stance: { width: 0.42, turnout: 8 },
  props: [
    // The band anchored at chest height to the figure's left.
    { id: 'post', kind: 'post', on: 'world', at: [0.95, 0, 0], params: { height: 1.2 } },
    // A handle held in both hands at the sternum, its hook toward the post.
    { id: 'handle', kind: 'dHandle', on: 'world', at: [0, 1.18, 0.2] },
  ],
  hands: { grip: 'handle', width: 0.05, pole: [0.5, -1, -0.3] },
  links: [{ from: 'post.anchor', to: 'handle.hook', kind: 'band' }],
  defaults: { 'knee.flex': 14, 'hip.flex': 10, 'handle.roll': -90 },
  poses: {
    chest: {},
    press: { 'handle.z': 0.33 },
  },
  timeline: 'start chest | hold 0.3 | to press 0.9 ease | hold 1.2 | to chest 0.9 ease | hold 0.3',
  trace: 'handle',
  camera: { yaw: [-70, -15], pitch: 10 },
  still: 'press',
};
