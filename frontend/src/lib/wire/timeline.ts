// The timeline language: `start top | hold 0.3 | to bottom 1.5 ease | hold 0.25 | to top 1 ease`.

import { expandPose, propIds } from './rig.ts';
import type { ExerciseScript, Pose } from './types.ts';

export type Ease = 'linear' | 'ease' | 'in' | 'out';

export interface Step { from: Pose; to: Pose; start: number; dur: number; ease: Ease; toName: string }

export interface Timeline {
  steps: Step[];
  duration: number;
  /** The pose at `t` seconds; the timeline loops. */
  at(t: number): Pose;
  /** The time the named pose is first reached, for stills. */
  timeOf(pose: string): number;
}

const EASES: Record<Ease, (x: number) => number> = {
  linear: (x) => x,
  ease: (x) => (1 - Math.cos(Math.PI * x)) / 2,
  in: (x) => x * x,
  out: (x) => 1 - (1 - x) * (1 - x),
};

export function parseTimeline(script: ExerciseScript): Timeline {
  const ids = propIds(script);
  const base = expandPose(script.defaults ?? {}, ids);
  const resolved = new Map<string, Pose>();
  const poseNamed = (name: string): Pose => {
    const hit = resolved.get(name);
    if (hit) return hit;
    const p = script.poses[name];
    if (!p) throw new Error(`wire: ${script.id}: no pose "${name}"`);
    const full = { ...base, ...expandPose(p, ids) };
    resolved.set(name, full);
    return full;
  };

  const steps: Step[] = [];
  let cur: Pose | null = null, curName = '', t = 0;
  const words = script.timeline.split(/[|\n;]/).map((s) => s.trim()).filter(Boolean);
  for (const line of words) {
    const [cmd, ...args] = line.split(/\s+/);
    const num = (s: string | undefined): number => {
      const n = Number(s);
      if (!Number.isFinite(n) || n < 0) throw new Error(`wire: ${script.id}: bad seconds in "${line}"`);
      return n;
    };
    if (cmd === 'start') {
      curName = args[0] ?? '';
      cur = poseNamed(curName);
    } else if (cmd === 'hold') {
      if (!cur) throw new Error(`wire: ${script.id}: "hold" before "start"`);
      const dur = num(args[0]);
      steps.push({ from: cur, to: cur, start: t, dur, ease: 'linear', toName: curName });
      t += dur;
    } else if (cmd === 'to') {
      if (!cur) throw new Error(`wire: ${script.id}: "to" before "start"`);
      const name = args[0] ?? '', dur = num(args[1]);
      const ease = (args[2] ?? 'ease') as Ease;
      if (!(ease in EASES)) throw new Error(`wire: ${script.id}: unknown easing "${ease}"`);
      const to = poseNamed(name);
      steps.push({ from: cur, to, start: t, dur, ease, toName: name });
      cur = to; curName = name; t += dur;
    } else {
      throw new Error(`wire: ${script.id}: unknown command "${cmd}"`);
    }
  }
  if (!steps.length || t <= 0) throw new Error(`wire: ${script.id}: the timeline is empty`);

  const keys = [...new Set(steps.flatMap((s) => [...Object.keys(s.from), ...Object.keys(s.to)]))];
  const duration = t;

  return {
    steps,
    duration,
    at(time: number): Pose {
      const tt = ((time % duration) + duration) % duration;
      const s = steps.find((x) => tt < x.start + x.dur) ?? (steps[steps.length - 1] as Step);
      const k = s.dur > 0 ? EASES[s.ease](Math.min(1, (tt - s.start) / s.dur)) : 1;
      const out: Pose = {};
      for (const key of keys) {
        const a = s.from[key] ?? 0, b = s.to[key] ?? 0;
        out[key] = a + (b - a) * k;
      }
      return out;
    },
    timeOf(pose: string): number {
      const s = steps.find((x) => x.toName === pose && x.from !== x.to) ?? steps.find((x) => x.toName === pose);
      if (!s) throw new Error(`wire: ${script.id}: the timeline never reaches "${pose}"`);
      return s.from === s.to ? s.start : s.start + s.dur;
    },
  };
}
