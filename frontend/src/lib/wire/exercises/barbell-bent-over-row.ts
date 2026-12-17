import type { ExerciseScript } from '../types.ts';

export const barbellBentOverRow: ExerciseScript = {
  id: 'barbell-bent-over-row',
  name: 'Bent-over barbell row',
  stance: { width: 0.32, turnout: 8 },
  // The bar is placed in the chest's frame (straight down from the shoulders, then up to the
  // belly) and the hands follow it; the hips shift so it stays over mid-foot.
  props: [{ id: 'bar', kind: 'barbell', on: 'chest', at: [0, -0.15, 0.47], level: true }],
  hands: { grip: 'bar', width: 0.56, pole: [0.3, 0.3, -1] },
  balance: { keep: 'bar', adjust: { 'root.z': 0.01 } },
  defaults: { 'pelvis.pitch': 50, 'spine.flex': 4, 'hip.flex': 66, 'knee.flex': 25, 'neck.flex': -20 },
  poses: {
    hang: {},
    row: { 'bar.y': 0.07, 'bar.z': -0.33, 'pelvis.pitch': 46, 'hip.flex': 62, 'neck.flex': -18 },
  },
  timeline: 'start hang | hold 0.3 | to row 1.0 ease | hold 0.3 | to hang 1.6 ease | hold 0.2',
  trace: 'bar.plateL',
  camera: { yaw: [35, 80], pitch: 10 },
  still: 'row',
};
