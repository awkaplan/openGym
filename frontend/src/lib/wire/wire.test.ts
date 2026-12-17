import { describe, expect, it } from 'vitest';
import { barbellBackSquat } from './exercises/barbell-back-squat.ts';
import { bodyweightSquat } from './exercises/bodyweight-squat.ts';
import { barbellBenchPress } from './exercises/barbell-bench-press.ts';
import { cableKneelingCrunch } from './exercises/cable-kneeling-crunch.ts';
import { pullUp } from './exercises/pull-up.ts';
import { EXERCISES, toSVG } from './index.ts';
import { type Mat3, type Vec3, dot, len, norm, sub } from './math.ts';
import { BONE, MIDFOOT, anchorsFor, centreOfMass, expandPose, pointOf } from './rig.ts';
import { buildMesh } from './mesh.ts';
import { createScene } from './scene.ts';
import { parseTimeline } from './timeline.ts';
import type { ExerciseScript } from './types.ts';

const b = (name: string): number => BONE[name] as number;
const dist = (a: Vec3, c: Vec3): number => len(sub(a, c));
const samples = (s: ExerciseScript, n = 40) => {
  const scene = createScene(s);
  return Array.from({ length: n }, (_, i) => scene.solve((scene.timeline.duration * i) / n));
};

describe('poses', () => {
  it('expands a bilateral key to both sides and lets a sided key win', () => {
    expect(expandPose({ 'knee.flex': 90, 'kneeR.flex': 10, 'pelvis.pitch': 5 })).toEqual({
      'kneeL.flex': 90, 'kneeR.flex': 10, 'pelvis.pitch': 5,
    });
  });
  it('refuses keys the rig does not have', () => {
    expect(() => expandPose({ 'knee.abd': 5 })).toThrow(/no "abd"/);
    expect(() => expandPose({ 'spineL.flex': 5 })).toThrow(/no sides/);
    expect(() => expandPose({ 'tail.wag': 5 })).toThrow(/unknown pose key/);
  });
});

describe('timeline', () => {
  const script: ExerciseScript = { id: 't', name: 't', poses: { a: { 'knee.flex': 0 }, b: { 'knee.flex': 100 } }, timeline: 'start a | hold 0.5 | to b 1 linear | to a 0.5 in' };
  it('adds up the steps and loops', () => {
    const tl = parseTimeline(script);
    expect(tl.duration).toBe(2);
    expect(tl.at(0.25)['kneeL.flex']).toBe(0);
    expect(tl.at(1)['kneeL.flex']).toBeCloseTo(50);
    expect(tl.at(1.5)['kneeL.flex']).toBeCloseTo(100);
    expect(tl.at(2.25)['kneeL.flex']).toBe(0);
    expect(tl.timeOf('b')).toBe(1.5);
  });
  it('names the problem in a bad timeline', () => {
    expect(() => parseTimeline({ ...script, timeline: 'hold 1' })).toThrow(/before "start"/);
    expect(() => parseTimeline({ ...script, timeline: 'start a | to c 1' })).toThrow(/no pose "c"/);
    expect(() => parseTimeline({ ...script, timeline: 'start a | jump 1' })).toThrow(/unknown command/);
    expect(() => parseTimeline({ ...script, timeline: 'start a | to b 1 bouncy' })).toThrow(/unknown easing/);
  });
});

describe('barbell back squat', () => {
  const frames = samples(barbellBackSquat);
  const anchors = anchorsFor(barbellBackSquat) as Vec3[];

  it('keeps both feet planted on their anchors', () => {
    for (const s of frames) {
      expect(dist(s.p[b('footL')] as Vec3, anchors[0] as Vec3)).toBeLessThan(1e-6);
      expect(dist(s.p[b('footR')] as Vec3, anchors[1] as Vec3)).toBeLessThan(1e-6);
    }
  });

  it('keeps every limb its own length', () => {
    for (const s of frames) {
      for (const [a, c, l] of [['thighL', 'shinL', 0.45], ['shinR', 'footR', 0.43], ['upperArmL', 'forearmL', 0.3], ['forearmR', 'handR', 0.27]] as const) {
        expect(dist(s.p[b(a)] as Vec3, s.p[b(c)] as Vec3)).toBeCloseTo(l, 3);
      }
    }
  });

  it('keeps the bar over mid-foot through the whole rep', () => {
    for (const s of frames) expect(Math.abs(pointOf(barbellBackSquat, s, 'bar')[2] - MIDFOOT)).toBeLessThan(0.01);
  });

  it('keeps the hands on the bar', () => {
    for (const s of frames) {
      const bar = pointOf(barbellBackSquat, s, 'bar');
      expect(dist(s.p[b('handL')] as Vec3, [bar[0] + 0.41, bar[1], bar[2]])).toBeLessThan(0.05);
    }
  });

  it('goes below parallel at the bottom and stands tall at the top', () => {
    const scene = createScene(barbellBackSquat);
    const bottom = scene.solve(scene.timeline.timeOf('bottom'));
    expect((bottom.p[b('thighL')] as Vec3)[1]).toBeLessThan((bottom.p[b('shinL')] as Vec3)[1]);
    const top = scene.solve(0);
    expect((top.p[b('pelvis')] as Vec3)[1]).toBeGreaterThan(0.9);
  });
});

describe('bodyweight squat', () => {
  it('keeps the centre of mass over mid-foot', () => {
    for (const s of samples(bodyweightSquat)) expect(Math.abs(centreOfMass(s)[2] - MIDFOOT)).toBeLessThan(0.01);
  });
});

describe('pull-up (hanging from the hands)', () => {
  const frames = samples(pullUp);
  it('keeps both hands on the bar and the feet off the floor', () => {
    for (const s of frames) {
      expect(dist(s.p[b('handL')] as Vec3, [0.45, 2.25, 0])).toBeLessThan(0.06);
      expect(dist(s.p[b('handR')] as Vec3, [-0.45, 2.25, 0])).toBeLessThan(0.06);
      expect(Math.min((s.p[b('footL')] as Vec3)[1], (s.p[b('footR')] as Vec3)[1])).toBeGreaterThan(0.05);
    }
  });
  it('pulls the head up to the bar', () => {
    const scene = createScene(pullUp);
    const hang = scene.solve(0), top = scene.solve(scene.timeline.timeOf('top'));
    expect((top.p[b('head')] as Vec3)[1] - (hang.p[b('head')] as Vec3)[1]).toBeGreaterThan(0.4);
    expect((top.p[b('head')] as Vec3)[1]).toBeGreaterThan(2.0);
  });
});

describe('bench press (fixed support)', () => {
  const frames = samples(barbellBenchPress);
  it('keeps the hips where the script puts them and the hands on the bar', () => {
    for (const s of frames) {
      expect(dist(s.p[b('pelvis')] as Vec3, [0, 0.57, 0.3])).toBeLessThan(1e-9);
      const bar = pointOf(barbellBenchPress, s, 'bar');
      expect(dist(s.p[b('handL')] as Vec3, [bar[0] + 0.42, bar[1], bar[2]])).toBeLessThan(0.06);
    }
  });
  it('lowers the bar to the chest', () => {
    const scene = createScene(barbellBenchPress);
    const top = pointOf(barbellBenchPress, scene.solve(0), 'bar');
    const bottom = pointOf(barbellBenchPress, scene.solve(scene.timeline.timeOf('bottom')), 'bar');
    expect(top[1] - bottom[1]).toBeCloseTo(0.36, 3);
  });
});

describe('kneeling', () => {
  it('keeps the knees on their spots and the shins flat on the floor', () => {
    const anchors = anchorsFor(cableKneelingCrunch) as Vec3[];
    for (const s of samples(cableKneelingCrunch)) {
      for (const [side, i] of [['L', 0], ['R', 1]] as const) {
        const knee = s.p[b(`shin${side}`)] as Vec3, ankle = s.p[b(`foot${side}`)] as Vec3;
        expect(Math.abs(knee[1] - (anchors[i] as Vec3)[1])).toBeLessThan(0.02);
        expect(Math.abs(ankle[1] - knee[1])).toBeLessThan(1e-9);
        expect(dist(knee, ankle)).toBeCloseTo(0.43, 6);
      }
    }
  });
});

describe('cables and held equipment', () => {
  const base: ExerciseScript = {
    id: 'cable-test', name: 'cable test', stance: { width: 0.3 },
    props: [
      { id: 'station', kind: 'station', on: 'world', at: [0, 0, -0.8], params: { pulleyL: 0.3, pulleyR: 0.3 } },
      { id: 'handle', kind: 'dHandle', on: 'handR', toward: 'station.pulleyR' },
    ],
    grips: { R: { prop: 'station', offset: [-0.3, 1.1, 0.4] } },
    poses: { a: {} }, timeline: 'start a | hold 1',
  };
  it('turns a held handle to face its pulley', () => {
    const s = createScene(base).solve(0);
    const t = s.props[1] as { R: Mat3; p: Vec3 };
    const up: Vec3 = [t.R[1], t.R[4], t.R[7]];
    const toPulley = norm(sub(pointOf(base, s, 'station.pulleyR'), t.p));
    expect(dot(up, toPulley)).toBeGreaterThan(0.999);
  });
  it('draws a cable as one line and a band as two', () => {
    const edges = (links: ExerciseScript['links']) => buildMesh({ ...base, links }).edges.length / 2;
    const none = edges([]);
    expect(edges([{ from: 'station.pulleyR', to: 'handle.hook' }])).toBe(none + 1);
    expect(edges([{ from: 'station.pulleyR', to: 'handle.hook', kind: 'band' }])).toBe(none + 2);
  });
});

describe('every script', () => {
  for (const [id, script] of Object.entries(EXERCISES)) {
    it(`${id} builds, solves and draws`, () => {
      const scene = createScene(script);
      const { edges, vertices } = scene.mesh;
      expect(Math.max(...edges)).toBeLessThan(vertices);
      const pos = new Float32Array(vertices * 3);
      scene.place(scene.solve(scene.timeline.duration * 0.37), pos);
      expect(pos.every(Number.isFinite)).toBe(true);
      expect(scene.fit.ex).toBeGreaterThan(0);
      const svg = toSVG(script, { size: 180 });
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg).not.toMatch(/NaN|Infinity/);
      expect(toSVG(script, { size: 180 })).toBe(svg);
    });
  }
});
