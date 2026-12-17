// Small 3D maths for the wireframe figure. World space: y up, the figure faces +z, its left is +x.
// Vectors are tuples so the solver reads plainly; the per-frame vertex work uses typed arrays.

export type Vec3 = [number, number, number];
/** Row-major 3x3 rotation. */
export type Mat3 = [number, number, number, number, number, number, number, number, number];

export const DEG = Math.PI / 180;

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const madd = (a: Vec3, b: Vec3, s: number): Vec3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: Vec3): Vec3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);

export const IDENT: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function rotX(t: number): Mat3 {
  const c = Math.cos(t), s = Math.sin(t);
  return [1, 0, 0, 0, c, -s, 0, s, c];
}
export function rotY(t: number): Mat3 {
  const c = Math.cos(t), s = Math.sin(t);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
}
export function rotZ(t: number): Mat3 {
  const c = Math.cos(t), s = Math.sin(t);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

export function mul(a: Mat3, b: Mat3): Mat3 {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

export const transpose = (m: Mat3): Mat3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

export function apply(m: Mat3, v: Vec3): Vec3 {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

/** The rotation whose columns are the given axes. */
export function fromAxes(x: Vec3, y: Vec3, z: Vec3): Mat3 {
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

/**
 * The rotation of a limb bone that hangs along local -y at rest, so that it points along `dir`
 * with its local +z as close to `front` as the direction allows.
 */
export function limbFrame(dir: Vec3, front: Vec3): Mat3 {
  const y = norm(scale(dir, -1));
  let z = sub(front, scale(y, dot(front, y)));
  if (len(z) < 1e-6) z = Math.abs(y[2]) < 0.9 ? sub([0, 0, 1], scale(y, y[2])) : sub([1, 0, 0], scale(y, y[0]));
  z = norm(z);
  return fromAxes(cross(y, z), y, z);
}

/**
 * Two-bone IK: the middle joint for a chain from `a` reaching `target`, bending toward `pole`.
 * A target out of reach straightens the chain toward it.
 */
export function twoBone(a: Vec3, target: Vec3, l1: number, l2: number, pole: Vec3): Vec3 {
  const v = sub(target, a);
  const c = clamp(len(v), Math.abs(l1 - l2) + 1e-4, l1 + l2 - 1e-4);
  const d = norm(v);
  let p = sub(pole, scale(d, dot(pole, d)));
  if (len(p) < 1e-6) p = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
  p = norm(p);
  const cosA = clamp((l1 * l1 + c * c - l2 * l2) / (2 * l1 * c), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  return add(a, add(scale(d, l1 * cosA), scale(p, l1 * sinA)));
}
