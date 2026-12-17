// The wireframe geometry, built once. Body vertices sit in rest-pose world space and follow one bone,
// or blend two at a joint (knee, elbow, waist) so the lines bend instead of breaking. Equipment
// vertices sit in the prop's own space and follow the prop. Cables and bands join a vertex on one
// transform to a vertex on another, so they stretch as both ends move. Each frame only moves the
// transforms.

import { buildProp } from './equipment.ts';
import { type Builder, type Mesh, builder } from './geometry.ts';
import { type Mat3, type Vec3, cross, len, norm, scale, sub } from './math.ts';
import { BONE, BONES, PALM, type Solved, pointOf, resolveRef } from './rig.ts';
import type { ExerciseScript } from './types.ts';

export type { Mesh } from './geometry.ts';

const X: Vec3 = [1, 0, 0], Y: Vec3 = [0, 1, 0], Z: Vec3 = [0, 0, 1];
const bi = (name: string): number => BONE[name] as number;

function body(b: Builder): void {
  // Torso: [height, half width, half depth, forward offset, bone, blend bone, weight].
  const torso: [number, number, number, number, string, string, number][] = [
    [0.88, 0.15, 0.1, 0, 'pelvis', 'pelvis', 1],
    [0.98, 0.165, 0.108, 0, 'pelvis', 'pelvis', 1],
    [1.08, 0.145, 0.098, 0, 'spine', 'pelvis', 0.5],
    [1.17, 0.135, 0.094, 0.005, 'spine', 'spine', 1],
    [1.27, 0.16, 0.108, 0.01, 'chest', 'spine', 0.5],
    [1.37, 0.192, 0.116, 0.01, 'chest', 'chest', 1],
    [1.46, 0.2, 0.1, 0, 'chest', 'chest', 1],
    [1.52, 0.15, 0.07, -0.005, 'chest', 'chest', 1],
  ];
  b.loft(torso.map(([y, hw, hd, z, a, bb, w]) => b.ring([0, y, z], X, Z, hw, hd, 14, bi(a), bi(bb), w)));

  b.loft([
    b.ring([0, 1.5, 0], X, Z, 0.05, 0.05, 8, bi('neck'), bi('chest'), 0.5),
    b.ring([0, 1.56, 0.005], X, Z, 0.046, 0.046, 8, bi('neck')),
    b.ring([0, 1.62, 0.01], X, Z, 0.045, 0.045, 8, bi('head'), bi('neck'), 0.5),
  ]);

  // Head: an ellipsoid of latitude rings and meridians.
  const hc: Vec3 = [0, 1.71, 0.015], head = bi('head'), cols = 12, lats = [-60, -30, 0, 30, 60];
  const south = b.vert([hc[0], hc[1] - 0.118, hc[2]], head), north = b.vert([hc[0], hc[1] + 0.118, hc[2]], head);
  const rows = lats.map((deg) => {
    const ph = (deg * Math.PI) / 180, c = Math.cos(ph);
    return b.ring([hc[0], hc[1] + Math.sin(ph) * 0.118, hc[2]], X, Z, 0.092 * c, 0.105 * c, cols, head);
  });
  rows.forEach((r) => r.forEach((i, k) => b.edge(i, r[(k + 1) % cols] as number)));
  for (let k = 0; k < cols; k++) {
    let prev = south;
    for (const r of rows) { b.edge(prev, r[k] as number); prev = r[k] as number; }
    b.edge(prev, north);
  }

  for (const [side, s] of [['L', 1], ['R', -1]] as const) {
    const thigh = bi(`thigh${side}`), shin = bi(`shin${side}`), foot = bi(`foot${side}`);
    const x = 0.1 * s;
    // Leg: [height, radius, forward offset, bone, blend bone, weight].
    const leg: [number, number, number, number, number, number][] = [
      [0.95, 0.08, 0, thigh, thigh, 1],
      [0.86, 0.086, 0.005, thigh, thigh, 1],
      [0.7, 0.073, 0.005, thigh, thigh, 1],
      [0.58, 0.06, 0, thigh, thigh, 1],
      [0.52, 0.055, 0, thigh, shin, 0.5],
      [0.46, 0.053, 0, shin, shin, 1],
      [0.36, 0.058, -0.012, shin, shin, 1],
      [0.22, 0.045, -0.005, shin, shin, 1],
      [0.12, 0.036, 0, shin, shin, 1],
    ];
    b.loft(leg.map(([y, r, z, a, bb, w]) => b.ring([x, y, z], X, Z, r, r, 10, a, bb, w)));
    // Foot: [forward, half width, half height, centre height].
    const ft: [number, number, number, number][] = [[-0.07, 0.035, 0.04, 0.05], [0, 0.045, 0.045, 0.05], [0.1, 0.045, 0.03, 0.035], [0.18, 0.038, 0.02, 0.025]];
    b.loft(ft.map(([z, hw, hh, y]) => b.ring([x, y, z], X, Y, hw, hh, 8, foot)));

    const ua = bi(`upperArm${side}`), fa = bi(`forearm${side}`), hand = bi(`hand${side}`);
    const ax = 0.2 * s;
    // Arm and hand: [height, radius across, radius front to back, bone, blend bone, weight].
    const arm: [number, number, number, number, number, number][] = [
      [1.48, 0.056, 0.056, ua, ua, 1],
      [1.37, 0.053, 0.053, ua, ua, 1],
      [1.24, 0.045, 0.045, ua, ua, 1],
      [1.15, 0.04, 0.04, ua, fa, 0.5],
      [1.07, 0.041, 0.041, fa, fa, 1],
      [0.97, 0.034, 0.034, fa, fa, 1],
      [0.9, 0.029, 0.029, fa, fa, 1],
      [0.87, 0.016, 0.03, hand, hand, 1],
      [0.82, 0.018, 0.034, hand, hand, 1],
      [0.77, 0.014, 0.024, hand, hand, 1],
    ];
    b.loft(arm.map(([y, ru, rv, a, bb, w]) => b.ring([ax, y, 0], X, Z, ru, rv, 8, a, bb, w)));
  }
}

/** The body, each prop (as transforms after the bones), and the cables and bands between them. */
/**
 * The geometry for a script. `first`, the solved first frame, lets a band lay its two strands side
 * by side across the way it runs; without it they are spaced along x.
 */
export function buildMesh(script: ExerciseScript, first?: Solved): Mesh {
  const b = builder();
  body(b);
  const props = script.props ?? [];
  props.forEach((p, k) => {
    const t = BONES.length + k;
    buildProp(b, p, t);
    if (p.kind === 'rope') {
      // Two strands from the rope's hook to each hand's grip: they follow the hands.
      const hook = b.vert([0, 0.16, 0], t);
      for (const h of ['handL', 'handR']) {
        const at = (BONES[bi(h)] as { at: Vec3 }).at;
        b.edge(hook, b.vert([at[0], at[1] - PALM, at[2]], bi(h)));
      }
    }
  });
  for (const link of script.links ?? []) {
    const a = resolveRef(script, link.from), c = resolveRef(script, link.to);
    if (link.kind === 'band') {
      // A band is a loop: two strands a finger apart, side by side across the way it runs.
      let side: Vec3 = X;
      if (first) {
        const run = sub(pointOf(script, first, link.to), pointOf(script, first, link.from));
        const across = cross(run, Y);
        side = len(across) > 1e-6 * len(run) && len(run) > 1e-9 ? norm(across) : X;
      }
      const inFrame = (t: number, v: Vec3): Vec3 => {
        if (!first) return v;
        const R = (t < BONES.length ? first.R[t] : first.props[t - BONES.length]?.R) as Mat3;
        return [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];
      };
      for (const s of [-1, 1]) {
        const o = scale(side, s * 0.012);
        const oa = inFrame(a.t, o), oc = inFrame(c.t, o);
        b.edge(b.vert([a.local[0] + oa[0], a.local[1] + oa[1], a.local[2] + oa[2]], a.t), b.vert([c.local[0] + oc[0], c.local[1] + oc[1], c.local[2] + oc[2]], c.t));
      }
    } else {
      b.edge(b.vert(a.local, a.t), b.vert(c.local, c.t));
    }
  }
  return b.done();
}
