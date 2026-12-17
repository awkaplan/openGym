// One exercise, ready to play: the parsed timeline, the solver, the geometry, the traced path and
// the camera framing. Built once per script and shared by every player showing it.

import { type Mat3, type Vec3, DEG, apply, sub } from './math.ts';
import { type Mesh, buildMesh } from './mesh.ts';
import { BONE, BONES, type Solved, anchorsFor, createSolver, pointOf, supportOf } from './rig.ts';
import { type Timeline, parseTimeline } from './timeline.ts';
import type { ExerciseScript } from './types.ts';

export interface Camera { yaw: [number, number]; pitch: number; period: number }

export interface Scene {
  script: ExerciseScript;
  timeline: Timeline;
  mesh: Mesh;
  camera: Camera;
  /** Seconds into the loop shown as the still. */
  stillTime: number;
  /** Where the floor grid is centred. */
  floor: Vec3;
  /** Points of the traced path over one loop, xyz, or null. */
  trace: Float32Array | null;
  /** Framing: the point the camera looks at and how far the figure reaches from it, per unit of focal length. */
  fit: { target: Vec3; ex: number; ey: number };
  solve(t: number): Solved;
  /** World positions of every vertex for a solved pose, xyz into `out`. */
  place(s: Solved, out: Float32Array): void;
}

/** Bones whose joints get a dot: hips, knees, ankles, shoulders, elbows, wrists. */
export const JOINT_DOTS: readonly number[] = [
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
  'upperArmL', 'forearmL', 'handL', 'upperArmR', 'forearmR', 'handR',
].map((n) => BONE[n] as number);

export const CAMERA_DISTANCE = 3.7;

export function createScene(script: ExerciseScript): Scene {
  const timeline = parseTimeline(script);
  const solver = createSolver(script);
  const props = script.props ?? [];
  const mesh = buildMesh(script, solver(timeline.at(0)));
  const nT = BONES.length + props.length;
  // Per transform: rotation (9) and translation (3), translation already net of the rest joint.
  const M = new Float32Array(nT * 12);

  const camera: Camera = {
    yaw: [(script.camera?.yaw?.[0] ?? 26) * DEG, (script.camera?.yaw?.[1] ?? 83) * DEG],
    pitch: (script.camera?.pitch ?? 11.5) * DEG,
    period: script.camera?.period ?? 28,
  };

  const solve = (t: number) => solver(timeline.at(t));

  const place = (s: Solved, out: Float32Array) => {
    const put = (k: number, R: Mat3, p: Vec3, rest: Vec3) => {
      const o = k * 12;
      for (let i = 0; i < 9; i++) M[o + i] = R[i] as number;
      const r = apply(R, rest);
      M[o + 9] = p[0] - r[0]; M[o + 10] = p[1] - r[1]; M[o + 11] = p[2] - r[2];
    };
    BONES.forEach((b, i) => put(i, s.R[i] as Mat3, s.p[i] as Vec3, b.at));
    s.props.forEach((t, k) => put(BONES.length + k, t.R, t.p, [0, 0, 0]));
    const { rest, ta, tb, wa, vertices } = mesh;
    for (let v = 0; v < vertices; v++) {
      const x = rest[v * 3]!, y = rest[v * 3 + 1]!, z = rest[v * 3 + 2]!;
      const a = ta[v]! * 12, w = wa[v]!;
      let ox = M[a]! * x + M[a + 1]! * y + M[a + 2]! * z + M[a + 9]!;
      let oy = M[a + 3]! * x + M[a + 4]! * y + M[a + 5]! * z + M[a + 10]!;
      let oz = M[a + 6]! * x + M[a + 7]! * y + M[a + 8]! * z + M[a + 11]!;
      if (w < 1) {
        const c = tb[v]! * 12, u = 1 - w;
        ox = ox * w + (M[c]! * x + M[c + 1]! * y + M[c + 2]! * z + M[c + 9]!) * u;
        oy = oy * w + (M[c + 3]! * x + M[c + 4]! * y + M[c + 5]! * z + M[c + 10]!) * u;
        oz = oz * w + (M[c + 6]! * x + M[c + 7]! * y + M[c + 8]! * z + M[c + 11]!) * u;
      }
      out[v * 3] = ox; out[v * 3 + 1] = oy; out[v * 3 + 2] = oz;
    }
  };

  const anchors = anchorsFor(script);
  // The floor centres under the feet (or knees); with a fixed pelvis, between it and the feet.
  const feet: Vec3 | null = anchors
    ? [((anchors[0] as Vec3)[0] + (anchors[1] as Vec3)[0]) / 2, 0, ((anchors[0] as Vec3)[2] + (anchors[1] as Vec3)[2]) / 2 + 0.05]
    : null;
  const root: Vec3 | null = script.root ? [script.root[0], 0, script.root[2]] : null;
  const floor: Vec3 = feet && root && supportOf(script) === 'fixed'
    ? [(feet[0] + root[0]) / 2, 0, (feet[2] + root[2]) / 2]
    : feet ?? root ?? [0, 0, 0];

  // Sample the loop once: the traced path and the framing.
  const N = 48;
  const traceOut = script.trace ? new Float32Array((N + 1) * 3) : null;
  const pos = new Float32Array(mesh.vertices * 3);
  const samples: Float32Array[] = [];
  // The framing fits the figure, what it holds and its cables; large fixed equipment (a station,
  // a wall) may widen it by a quarter at most, so the figure stays big beside a 2 m machine.
  const solid = new Uint8Array(mesh.vertices);
  for (let i = 0; i < mesh.edges.length; i += 2) if (!mesh.faint[i / 2]) { solid[mesh.edges[i]!] = 1; solid[mesh.edges[i + 1]!] = 1; }
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i <= N; i++) {
    const s = solve((timeline.duration * i) / N);
    if (traceOut && script.trace) traceOut.set(pointOf(script, s, script.trace), i * 3);
    if (i % 4 === 0) {
      place(s, pos);
      samples.push(pos.slice());
      for (let v = 0; v < mesh.vertices; v++) if (solid[v]) for (let a = 0; a < 3; a++) {
        const x = pos[v * 3 + a]!;
        if (x < lo[a]!) lo[a] = x;
        if (x > hi[a]!) hi[a] = x;
      }
    }
  }
  const target: Vec3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  // ex, ey over the figure; gx, gy over everything, gear included.
  let ex = 0, ey = 0, gx = 0, gy = 0;
  for (let k = 0; k <= 6; k++) {
    const yaw = camera.yaw[0] + ((camera.yaw[1] - camera.yaw[0]) * k) / 6;
    const cam = basis(target, yaw, camera.pitch);
    for (const s of samples) for (let v = 0; v < mesh.vertices; v++) {
      const q = sub([s[v * 3]!, s[v * 3 + 1]!, s[v * 3 + 2]!], cam.c);
      const z = q[0] * cam.f[0] + q[1] * cam.f[1] + q[2] * cam.f[2];
      if (z <= 0.05) continue;
      const x = Math.abs((q[0] * cam.r[0] + q[1] * cam.r[1] + q[2] * cam.r[2]) / z);
      const y = Math.abs((q[0] * cam.u[0] + q[1] * cam.u[1] + q[2] * cam.u[2]) / z);
      if (x > gx) gx = x;
      if (y > gy) gy = y;
      if (solid[v]) { if (x > ex) ex = x; if (y > ey) ey = y; }
    }
  }
  ex = Math.min(gx, ex * 1.25);
  ey = Math.min(gy, ey * 1.25);

  const still = script.still ?? Object.keys(script.poses)[1] ?? Object.keys(script.poses)[0] ?? 0;
  const stillTime = typeof still === 'number' ? still : timeline.timeOf(still);

  return { script, timeline, mesh, camera, stillTime, floor, trace: traceOut, fit: { target, ex, ey }, solve, place };
}

const cache = new WeakMap<ExerciseScript, Scene>();

/** The scene for a script, built on first use and shared after that. */
export function sceneFor(script: ExerciseScript): Scene {
  let s = cache.get(script);
  if (!s) { s = createScene(script); cache.set(script, s); }
  return s;
}

/** Camera position and axes looking at `target` from `yaw` (0 = in front) and `pitch` above. */
export function basis(target: Vec3, yaw: number, pitch: number) {
  const cp = Math.cos(pitch);
  const c: Vec3 = [
    target[0] + CAMERA_DISTANCE * Math.sin(yaw) * cp,
    target[1] + CAMERA_DISTANCE * Math.sin(pitch),
    target[2] + CAMERA_DISTANCE * Math.cos(yaw) * cp,
  ];
  const f: Vec3 = [-Math.sin(yaw) * cp, -Math.sin(pitch), -Math.cos(yaw) * cp];
  const r: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)];
  // up = r x f
  const u: Vec3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { c, f, r, u };
}
