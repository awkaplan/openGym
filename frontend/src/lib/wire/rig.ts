// The figure's skeleton, its joints and the solver that turns a pose (joint angles in degrees)
// into bone and equipment transforms: the body supported on its feet, knees, hands or a fixed
// point, hands on their grips, and the load kept in balance. Nothing here draws; see mesh.ts for
// the geometry, draw.ts and paint-canvas.ts for the pixels.

import { propPoints } from './equipment.ts';
import {
  type Mat3, type Vec3, DEG, IDENT, add, apply, clamp, cross, dot, fromAxes, limbFrame, mul, norm, rotX,
  rotY, transpose, rotZ, scale, sub, twoBone,
} from './math.ts';
import type { ExerciseScript, Grip, Pose, PropSpec, Support } from './types.ts';

export interface BoneDef { name: string; parent: number; at: Vec3 }

/** Rest pose: standing straight, arms hanging, feet forward. `at` is the joint in rest world space. */
export const BONES: readonly BoneDef[] = [
  { name: 'pelvis', parent: -1, at: [0, 0.97, 0] },
  { name: 'spine', parent: 0, at: [0, 1.06, 0] },
  { name: 'chest', parent: 1, at: [0, 1.26, 0] },
  { name: 'neck', parent: 2, at: [0, 1.5, 0] },
  { name: 'head', parent: 3, at: [0, 1.6, 0] },
  { name: 'thighL', parent: 0, at: [0.1, 0.97, 0] },
  { name: 'shinL', parent: 5, at: [0.1, 0.52, 0] },
  { name: 'footL', parent: 6, at: [0.1, 0.09, 0] },
  { name: 'thighR', parent: 0, at: [-0.1, 0.97, 0] },
  { name: 'shinR', parent: 8, at: [-0.1, 0.52, 0] },
  { name: 'footR', parent: 9, at: [-0.1, 0.09, 0] },
  { name: 'upperArmL', parent: 2, at: [0.2, 1.45, 0] },
  { name: 'forearmL', parent: 11, at: [0.2, 1.15, 0] },
  { name: 'handL', parent: 12, at: [0.2, 0.88, 0] },
  { name: 'upperArmR', parent: 2, at: [-0.2, 1.45, 0] },
  { name: 'forearmR', parent: 14, at: [-0.2, 1.15, 0] },
  { name: 'handR', parent: 15, at: [-0.2, 0.88, 0] },
];

export const BONE: Readonly<Record<string, number>> = Object.fromEntries(BONES.map((b, i) => [b.name, i]));

export const bone = (name: string): number => {
  const i = BONE[name];
  if (i === undefined) throw new Error(`wire: no bone "${name}"`);
  return i;
};
const restAt = (i: number): Vec3 => (BONES[i] as BoneDef).at;

export const THIGH = 0.45, SHIN = 0.43, UPPER_ARM = 0.3, FOREARM = 0.27;
/** From the wrist joint to the middle of the grip. */
export const PALM = 0.06;
/** How far in front of the ankle joint the middle of the foot is. */
export const MIDFOOT = 0.05;
/** Height of the knee joint when kneeling. */
export const KNEE_Y = 0.055;

/**
 * Joints a pose can set, and their degrees of freedom. A bilateral joint (hip, knee, ankle,
 * shoulder, elbow, wrist) takes `hip.flex` for both sides or `hipL.flex` / `hipR.flex` for one;
 * abduction and rotation mirror, so a positive value means "away from the midline" on either side.
 */
export const JOINTS = {
  pelvis: ['pitch', 'yaw', 'roll'],
  spine: ['flex', 'bend', 'twist'],
  chest: ['flex', 'bend', 'twist'],
  neck: ['flex', 'twist'],
  head: ['flex', 'twist', 'bend'],
  hip: ['flex', 'abd', 'rot'],
  knee: ['flex'],
  ankle: ['flex'],
  shoulder: ['flex', 'abd', 'rot'],
  elbow: ['flex'],
  wrist: ['flex'],
} as const;

/** Channels a pose can set on a prop: metres along its frame, degrees about it. */
export const PROP_CHANNELS = ['x', 'y', 'z', 'pitch', 'yaw', 'roll'] as const;

const SIDED = new Set(['hip', 'knee', 'ankle', 'shoulder', 'elbow', 'wrist']);
const KEY = /^(pelvis|spine|chest|neck|head|hip|knee|ankle|shoulder|elbow|wrist)([LR])?\.([a-z]+)$/;
const CHANNEL = /^([A-Za-z][A-Za-z0-9]*)\.(x|y|z|pitch|yaw|roll)$/;

/** The prop ids of a script, for pose keys that move them. */
export const propIds = (script: ExerciseScript): string[] => (script.props ?? []).map((p) => p.id);

/**
 * Expand `hip.flex` into `hipL.flex` and `hipR.flex`; a sided key wins over the bilateral one.
 * `root.x|y|z` and `<prop>.<channel>` pass through for the props named in `props`.
 */
export function expandPose(p: Pose, props: readonly string[] = []): Pose {
  const out: Pose = {};
  const sided: [string, number][] = [];
  for (const [k, v] of Object.entries(p)) {
    const m = KEY.exec(k);
    if (!m) {
      const c = CHANNEL.exec(k);
      if (c && c[1] === 'root' && ['x', 'y', 'z'].includes(c[2] as string)) { out[k] = v; continue; }
      if (c && props.includes(c[1] as string)) { out[k] = v; continue; }
      throw new Error(`wire: unknown pose key "${k}"`);
    }
    const [, joint = '', side, dof = ''] = m;
    if (!(JOINTS[joint as keyof typeof JOINTS] as readonly string[]).includes(dof)) throw new Error(`wire: "${joint}" has no "${dof}"`);
    if (SIDED.has(joint) && !side) { out[`${joint}L.${dof}`] = v; out[`${joint}R.${dof}`] = v; }
    else if (!SIDED.has(joint) && side) throw new Error(`wire: "${joint}" has no sides`);
    else sided.push([k, v]);
  }
  for (const [k, v] of sided) out[k] = v;
  return out;
}

const g = (p: Pose, k: string): number => (p[k] ?? 0) * DEG;
const n0 = (p: Pose, k: string): number => p[k] ?? 0;

/** Each bone's rotation relative to its parent, from an expanded pose. */
function localRotation(i: number, p: Pose): Mat3 {
  const name = (BONES[i] as BoneDef).name;
  const sideOf = name.endsWith('L') ? 'L' : 'R';
  const s = sideOf === 'L' ? 1 : -1;
  // Limbs: twist about the bone, then abduction, then flexion (so a flexed hip that is also abducted turns the knee out).
  const limb = (j: string, flexSign: number) =>
    mul(rotX(flexSign * g(p, `${j}${sideOf}.flex`)), mul(rotZ(s * g(p, `${j}${sideOf}.abd`)), rotY(s * g(p, `${j}${sideOf}.rot`))));
  const trunk = (j: string) => mul(rotY(g(p, `${j}.twist`)), mul(rotX(g(p, `${j}.flex`)), rotZ(-g(p, `${j}.bend`))));
  switch (name) {
    case 'pelvis': return mul(rotY(g(p, 'pelvis.yaw')), mul(rotX(g(p, 'pelvis.pitch')), rotZ(-g(p, 'pelvis.roll'))));
    case 'spine': return trunk('spine');
    case 'chest': return trunk('chest');
    case 'neck': return trunk('neck');
    case 'head': return trunk('head');
    case 'thighL': case 'thighR': return limb('hip', -1);
    case 'shinL': case 'shinR': return rotX(g(p, `knee${sideOf}.flex`));
    case 'footL': case 'footR': return rotX(-g(p, `ankle${sideOf}.flex`));
    case 'upperArmL': case 'upperArmR': return limb('shoulder', -1);
    case 'forearmL': case 'forearmR': return rotX(-g(p, `elbow${sideOf}.flex`));
    case 'handL': case 'handR': return rotX(-g(p, `wrist${sideOf}.flex`));
    default: return IDENT;
  }
}

export interface Xform { R: Mat3; p: Vec3 }

/** World rotation and joint position of every bone, and each prop's transform. */
export interface Solved {
  R: Mat3[];
  p: Vec3[];
  /** Prop transforms in the order of the script's props. */
  props: Xform[];
}

interface ResolvedGrip { k: number; local: Vec3; pole: Vec3 }

interface Ctx {
  script: ExerciseScript;
  support: Support;
  anchors: Vec3[] | null;
  specs: PropSpec[];
  grips: [ResolvedGrip | null, ResolvedGrip | null];
}

function fk(p: Pose, root: Vec3): { R: Mat3[]; p: Vec3[] } {
  const R: Mat3[] = [], P: Vec3[] = [];
  BONES.forEach((b, i) => {
    const local = localRotation(i, p);
    if (b.parent < 0) { R.push(local); P.push(root); return; }
    const pr = R[b.parent] as Mat3;
    R.push(mul(pr, local));
    P.push(add(P[b.parent] as Vec3, apply(pr, sub(b.at, restAt(b.parent)))));
  });
  return { R, p: P };
}

export function supportOf(script: ExerciseScript): Support {
  return script.support ?? (script.stance ? 'feet' : 'fixed');
}

/** Where the feet (or the knees, when kneeling) are planted, left then right. */
export function anchorsFor(script: ExerciseScript): Vec3[] | null {
  const st = script.stance;
  if (!st) return null;
  const half = st.width / 2, z = st.z ?? 0, sg = (st.stagger ?? 0) / 2;
  const y = supportOf(script) === 'knees' ? KNEE_Y : restAt(bone('footL'))[1];
  return [[half, y, z + sg], [-half, y, z - sg]];
}

/** Split `name.point@x,y,z` into its parts. */
function parseRef(ref: string): { name: string; point: string; offset: Vec3 } {
  const [head = '', off] = ref.split('@');
  const [name = '', point = ''] = head.split('.');
  let offset: Vec3 = [0, 0, 0];
  if (off) {
    const v = off.split(',').map(Number);
    if (v.length !== 3 || v.some((x) => !Number.isFinite(x))) throw new Error(`wire: bad offset in "${ref}"`);
    offset = v as Vec3;
  }
  return { name, point, offset };
}

/** A point of a prop in its own frame. */
export function propPoint(spec: PropSpec, point: string): Vec3 {
  if (point === '' || point === 'center') return propPoints(spec).center ?? [0, 0, 0];
  const p = propPoints(spec)[point];
  if (!p) throw new Error(`wire: prop "${spec.id}" (${spec.kind}) has no point "${point}"`);
  return p;
}

/**
 * Where a reference points to, as a transform index (bone, or bones + prop index) and a position
 * in that transform's rest frame. Used by the mesh to hang cables and by the solver for points.
 */
export function resolveRef(script: ExerciseScript, ref: string): { t: number; local: Vec3; prop: boolean } {
  const { name, point, offset } = parseRef(ref);
  if (BONE[name] !== undefined) {
    if (point) throw new Error(`wire: bone "${name}" has no points, use @x,y,z`);
    const i = bone(name);
    return { t: i, local: add(restAt(i), offset), prop: false };
  }
  const specs = script.props ?? [];
  const k = specs.findIndex((s) => s.id === name);
  if (k < 0) throw new Error(`wire: "${ref}" names no bone or prop`);
  return { t: BONES.length + k, local: add(propPoint(specs[k] as PropSpec, point), offset), prop: true };
}

function resolveGrips(script: ExerciseScript): [ResolvedGrip | null, ResolvedGrip | null] {
  const specs = script.props ?? [];
  const one = (gr: Grip | undefined): ResolvedGrip | null => {
    if (!gr) return null;
    const k = specs.findIndex((s) => s.id === gr.prop);
    const spec = specs[k];
    if (!spec) throw new Error(`wire: no prop "${gr.prop}" to grip`);
    if (['hands', 'handL', 'handR'].includes(spec.on)) throw new Error(`wire: "${gr.prop}" is held, so it cannot be gripped`);
    const local = add(gr.point ? propPoint(spec, gr.point) : [0, 0, 0], gr.offset ?? [0, 0, 0]);
    return { k, local, pole: gr.pole ?? [0, -1, -0.8] };
  };
  const h = script.hands;
  const pole = h?.pole ?? [0, -1, -0.8];
  const both = (s: number): Grip | undefined =>
    h ? { prop: h.grip, offset: [s * h.width / 2, 0, 0], pole: [s * pole[0], pole[1], pole[2]] } : undefined;
  return [one(script.grips?.L ?? both(1)), one(script.grips?.R ?? both(-1))];
}

function channels(pose: Pose, id: string): { off: Vec3; turn: Mat3 } {
  return {
    off: [n0(pose, `${id}.x`), n0(pose, `${id}.y`), n0(pose, `${id}.z`)],
    turn: mul(rotY(g(pose, `${id}.yaw`)), mul(rotX(g(pose, `${id}.pitch`)), rotZ(g(pose, `${id}.roll`)))),
  };
}

const HELD = new Set(['hands', 'handL', 'handR']);

/** Solve one expanded pose. */
function solveOnce(ctx: Ctx, pose: Pose): Solved {
  const { script, anchors, specs, support } = ctx;
  let { R, p: P } = fk(pose, script.root ?? restAt(0));
  const shiftAll = (d: Vec3) => { if (d[0] || d[1] || d[2]) P = P.map((v) => add(v, d)); };
  const rootMove: Vec3 = [n0(pose, 'root.x'), n0(pose, 'root.y'), n0(pose, 'root.z')];
  const props: Xform[] = specs.map(() => ({ R: IDENT, p: [0, 0, 0] as Vec3 }));

  // Fixed equipment first: hands hang from it.
  specs.forEach((spec, k) => {
    if (spec.on !== 'world') return;
    const c = channels(pose, spec.id);
    const Rw = rotY((spec.turn ?? 0) * DEG);
    props[k] = { R: mul(Rw, c.turn), p: add(spec.at ?? [0, 0, 0], apply(Rw, c.off)) };
  });
  const gripTarget = (gr: ResolvedGrip): Vec3 => {
    const t = props[gr.k] as Xform;
    return add(t.p, apply(t.R, gr.local));
  };

  const legIK = (an: Vec3[]) => {
    const turn = (script.stance?.turnout ?? 0) * DEG;
    for (const [side, s, anchor] of [['L', 1, an[0]], ['R', -1, an[1]]] as const) {
      const th = bone(`thigh${side}`), sh = bone(`shin${side}`), ft = bone(`foot${side}`);
      const hip = P[th] as Vec3, kneeFk = P[sh] as Vec3, a = anchor as Vec3;
      const toes: Vec3 = [Math.sin(s * turn), 0, Math.cos(s * turn)];
      // Bend the knee the way the joint angles bent it, falling back to over the toes when straight.
      const pole = add(sub(kneeFk, scale(add(hip, a), 0.5)), scale(toes, 0.02));
      const knee = twoBone(hip, a, THIGH, SHIN, pole);
      const front = norm(pole);
      R[th] = limbFrame(sub(knee, hip), front);
      R[sh] = limbFrame(sub(a, knee), front);
      R[ft] = rotY(s * turn);
      P[sh] = knee;
      P[ft] = a;
    }
  };
  const mean2 = (a: Vec3, b: Vec3): Vec3 => scale(add(a, b), 0.5);

  if (support === 'feet' && anchors) {
    const al = anchors[0] as Vec3, ar = anchors[1] as Vec3;
    shiftAll(sub(mean2(al, ar), mean2(P[bone('footL')] as Vec3, P[bone('footR')] as Vec3)));
    shiftAll(rootMove);
    // A straight leg on a wide stance can come up short: lower the hips until both feet reach.
    const reach = THIGH + SHIN - 0.002;
    let drop = 0;
    for (const [hipBone, anchor] of [[bone('thighL'), al], [bone('thighR'), ar]] as const) {
      const hip = P[hipBone] as Vec3;
      const flat = Math.hypot(hip[0] - anchor[0], hip[2] - anchor[2]);
      if (flat < reach) drop = Math.max(drop, hip[1] - anchor[1] - Math.sqrt(reach * reach - flat * flat));
    }
    shiftAll([0, -drop, 0]);
    legIK(anchors);
  } else if (support === 'knees' && anchors) {
    shiftAll(sub(mean2(anchors[0] as Vec3, anchors[1] as Vec3), mean2(P[bone('shinL')] as Vec3, P[bone('shinR')] as Vec3)));
    shiftAll(rootMove);
    // The shins lie flat on the floor behind the knees, whatever the hips do; the ankles keep
    // their angle to the shin.
    for (const side of ['L', 'R'] as const) {
      const sh = bone(`shin${side}`), ft = bone(`foot${side}`);
      const ankle = mul(transpose(R[sh] as Mat3), R[ft] as Mat3);
      const knee = P[sh] as Vec3;
      R[sh] = limbFrame([0, 0, -1], [0, -1, 0]);
      R[ft] = mul(R[sh] as Mat3, ankle);
      P[ft] = [knee[0], knee[1], knee[2] - SHIN];
    }
  } else if (support === 'hands') {
    // Hang the body so its hands meet the grips, then let the arms take up the difference.
    const sides = ctx.grips.map((gr, i) => (gr ? { gr, h: bone(i ? 'handR' : 'handL') } : null)).filter((x) => x !== null);
    if (!sides.length) throw new Error(`wire: ${script.id}: hanging needs grips`);
    let d: Vec3 = [0, 0, 0];
    for (const { gr, h } of sides) {
      const held = add(P[h] as Vec3, apply(R[h] as Mat3, [0, -PALM / 2, 0]));
      d = add(d, sub(gripTarget(gr), held));
    }
    shiftAll(scale(d, 1 / sides.length));
    shiftAll(rootMove);
  } else {
    shiftAll(rootMove);
    if (anchors) legIK(anchors);
  }

  // Equipment on the body.
  specs.forEach((spec, k) => {
    if (spec.on === 'world' || HELD.has(spec.on)) return;
    const b = bone(spec.on);
    const Rb = R[b] as Mat3, base = spec.level ? IDENT : Rb;
    const c = channels(pose, spec.id);
    props[k] = { R: mul(base, c.turn), p: add(P[b] as Vec3, apply(Rb, add(spec.at ?? [0, 0, 0], c.off))) };
  });

  // Hands onto their grips, elbows toward the pole (given in the chest's frame).
  const chest = R[bone('chest')] as Mat3;
  ctx.grips.forEach((gr, i) => {
    if (!gr) return;
    const side = i ? 'R' : 'L';
    const ua = bone(`upperArm${side}`), fa = bone(`forearm${side}`), hd = bone(`hand${side}`);
    const target = gripTarget(gr);
    const pole = apply(chest, gr.pole);
    // The wrist sits half a palm from the grip, toward the shoulder.
    const sho = P[ua] as Vec3;
    const wrist = add(target, scale(norm(sub(sho, target)), PALM * 0.5));
    const elbow = twoBone(sho, wrist, UPPER_ARM, FOREARM, pole);
    const back = scale(norm(pole), -1);
    R[ua] = limbFrame(sub(elbow, sho), back);
    R[fa] = limbFrame(sub(wrist, elbow), back);
    R[hd] = R[fa] as Mat3;
    P[fa] = elbow;
    P[hd] = wrist;
  });

  // Equipment in the hands, turned toward its cable if it has one.
  const solved: Solved = { R, p: P, props };
  const gripPoint = (h: number): Vec3 => add(P[h] as Vec3, apply(R[h] as Mat3, [0, -PALM, 0]));
  specs.forEach((spec, k) => {
    if (!HELD.has(spec.on)) return;
    const c = channels(pose, spec.id);
    let base: Mat3, at: Vec3;
    const toward = spec.toward ? pointOf(script, solved, spec.toward) : null;
    if (spec.on === 'hands') {
      const l = gripPoint(bone('handL')), r = gripPoint(bone('handR'));
      at = mean2(l, r);
      const x = norm(sub(l, r));
      base = frameFrom(x, toward ? sub(toward, at) : [0, 1, 0]);
    } else {
      const h = bone(spec.on);
      at = gripPoint(h);
      const Rh = R[h] as Mat3;
      if (toward) {
        const y = norm(sub(toward, at));
        const x0: Vec3 = [Rh[0], Rh[3], Rh[6]];
        let x = sub(x0, scale(y, dot(x0, y)));
        if (Math.hypot(x[0], x[1], x[2]) < 1e-6) x = [1, 0, 0];
        x = norm(x);
        base = fromAxes(x, y, cross(x, y));
      } else base = Rh;
    }
    props[k] = { R: mul(base, c.turn), p: add(at, apply(base, add(spec.at ?? [0, 0, 0], c.off))) };
  });

  return solved;
}

/** A rotation with x along `x` and y as close to `up` as that allows. */
function frameFrom(x: Vec3, up: Vec3): Mat3 {
  let y = sub(up, scale(x, dot(up, x)));
  if (Math.hypot(y[0], y[1], y[2]) < 1e-6) y = Math.abs(x[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
  y = norm(y);
  return fromAxes(x, y, cross(x, y));
}

const SEGMENT_MASS: [string, number][] = [
  ['pelvis', 0.14], ['spine', 0.16], ['chest', 0.2], ['head', 0.08],
  ['thighL', 0.1], ['thighR', 0.1], ['shinL', 0.045], ['shinR', 0.045],
  ['upperArmL', 0.028], ['upperArmR', 0.028], ['forearmL', 0.022], ['forearmR', 0.022],
];

/** Approximate centre of mass of the body (props excluded). */
export function centreOfMass(s: Solved): Vec3 {
  let c: Vec3 = [0, 0, 0], m = 0;
  for (const [name, w] of SEGMENT_MASS) {
    const i = bone(name);
    // Half way down the segment, in its own frame.
    const child = BONES.findIndex((b) => b.parent === i);
    const off: Vec3 = child >= 0 ? scale(sub(restAt(child), restAt(i)), 0.5) : [0, 0.1, 0];
    c = add(c, scale(add(s.p[i] as Vec3, apply(s.R[i] as Mat3, off)), w));
    m += w;
  }
  return scale(c, 1 / m);
}

/**
 * The world position of a named point: `com`, a bone's joint (`head`, `handR`), a prop (`bar`),
 * or a prop point (`bar.plateL`), any of them with `@x,y,z` for an offset in its frame.
 */
export function pointOf(script: ExerciseScript, s: Solved, ref: string): Vec3 {
  if (ref === 'com') return centreOfMass(s);
  const { name, point, offset } = parseRef(ref);
  if (BONE[name] !== undefined) {
    const i = bone(name);
    return add(s.p[i] as Vec3, apply(s.R[i] as Mat3, offset));
  }
  const specs = script.props ?? [];
  const k = specs.findIndex((p) => p.id === name);
  const spec = specs[k];
  if (!spec) throw new Error(`wire: "${ref}" names no bone or prop`);
  const t = s.props[k] as Xform;
  return add(t.p, apply(t.R, add(propPoint(spec, point), offset)));
}

export function createSolver(script: ExerciseScript) {
  const ctx: Ctx = {
    script,
    support: supportOf(script),
    anchors: anchorsFor(script),
    specs: script.props ?? [],
    grips: resolveGrips(script),
  };
  const bal = script.balance;
  const adjust = bal ? Object.entries(expandPose(bal.adjust, propIds(script))) : [];

  const over = (): number => {
    const a = ctx.anchors;
    if (!a) return 0;
    return ((a[0] as Vec3)[2] + (a[1] as Vec3)[2]) / 2 + MIDFOOT;
  };
  const withDelta = (pose: Pose, d: number): Pose => {
    if (!d) return pose;
    const q = { ...pose };
    for (const [k, gain] of adjust) q[k] = (q[k] ?? 0) + gain * d;
    return q;
  };

  /** Solve an expanded pose. With `balance`, the adjusted joints move until the point is over mid-foot. */
  return function solve(pose: Pose): Solved {
    if (!bal || !ctx.anchors || ctx.support !== 'feet') return solveOnce(ctx, pose);
    const target = over();
    const err = (d: number) => pointOf(script, solveOnce(ctx, withDelta(pose, d)), bal.keep)[2] - target;
    // Secant steps from no correction: the error is smooth in the angle, so a few steps do,
    // and starting from the same place every time keeps stills and tests repeatable.
    let d0 = 0, e0 = err(d0);
    let d1 = d0 + 4, e1 = err(d1);
    for (let i = 0; i < 12 && Math.abs(e1) > 5e-4; i++) {
      const slope = (e1 - e0) / (d1 - d0);
      if (!Number.isFinite(slope) || Math.abs(slope) < 1e-9) break;
      const d2 = clamp(d1 - e1 / slope, -80, 80);
      d0 = d1; e0 = e1; d1 = d2; e1 = err(d1);
    }
    return solveOnce(ctx, withDelta(pose, Math.abs(e1) < Math.abs(e0) ? d1 : d0));
  };
}
