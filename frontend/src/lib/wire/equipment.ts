// The equipment: each kind's shape, in its own frame, and its named points (where a cable hooks
// on, where a hand goes). Pieces are added as exercises need them.

import type { Builder } from './geometry.ts';
import { type Vec3, DEG, add, rotX, scale } from './math.ts';
import type { PropKind, PropSpec } from './types.ts';

const X: Vec3 = [1, 0, 0], Y: Vec3 = [0, 1, 0], Z: Vec3 = [0, 0, 1];

/** Large fixed pieces, drawn fainter than the figure and what it holds. */
export const FAINT_KINDS: ReadonlySet<PropKind> = new Set(['bench', 'pullupBar', 'station', 'post', 'wall']);

const param = (spec: PropSpec, k: string, d: number): number => spec.params?.[k] ?? d;

/** Bench geometry shared by its shape and its points. */
function benchFrame(spec: PropSpec) {
  const a = param(spec, 'incline', 0) * DEG;
  const top = 0.465;
  const hinge: Vec3 = [0, top, 0.02];
  const dir: Vec3 = [0, Math.sin(a), -Math.cos(a)];
  return { a, top, hinge, dir };
}

/** Named points of a prop, in its own frame. */
export function propPoints(spec: PropSpec): Record<string, Vec3> {
  switch (spec.kind) {
    case 'barbell': return { center: [0, 0, 0], plateL: [0.69, 0, 0], plateR: [-0.69, 0, 0] };
    case 'dumbbell': return { center: [0, 0, 0] };
    case 'bench': {
      const { a, top, hinge, dir } = benchFrame(spec);
      if (!a) return { seat: [0, top, 0.25], back: [0, top, -0.25], foot: [0, top, 0.55], head: [0, top, -0.55] };
      return { seat: [0, top, 0.22], back: add(hinge, scale(dir, 0.42)), head: add(hinge, scale(dir, 0.84)), foot: [0, top, 0.42] };
    }
    case 'pullupBar': return { center: [0, 0, 0] };
    case 'station': {
      const w = param(spec, 'width', 1.5);
      return {
        pulleyL: [w / 2 - 0.08, param(spec, 'pulleyL', 0.3), 0],
        pulleyR: [-(w / 2 - 0.08), param(spec, 'pulleyR', 0.3), 0],
        columnL: [w / 2 - 0.05, 1.05, 0],
        columnR: [-(w / 2 - 0.05), 1.05, 0],
      };
    }
    case 'dHandle': return { hook: [0, 0.1, 0] };
    case 'rope': return { hook: [0, 0.16, 0] };
    case 'latBar': return { hook: [0, 0.03, 0] };
    case 'post': return { anchor: [0, param(spec, 'height', 1.2), 0.05] };
    case 'wall': return {};
  }
}

/** Build a prop's shape, following transform `t`. */
export function buildProp(b: Builder, spec: PropSpec, t: number): void {
  b.faint = FAINT_KINDS.has(spec.kind);
  const pts = propPoints(spec);
  switch (spec.kind) {
    case 'barbell': {
      b.rod([-0.6, 0, 0], [0.6, 0, 0], 0.014, 6, t);
      for (const s of [-1, 1]) {
        b.rod([s * 0.6, 0, 0], [s * 0.645, 0, 0], 0.04, 8, t);
        b.rod([s * 0.645, 0, 0], [s * 1.05, 0, 0], 0.026, 8, t);
        const inner = b.ring([s * 0.665, 0, 0], Y, Z, 0.225, 0.225, 24, t);
        const outer = b.ring([s * 0.725, 0, 0], Y, Z, 0.225, 0.225, 24, t);
        b.loft([inner, outer]);
        const hub = b.ring([s * 0.725, 0, 0], Y, Z, 0.16, 0.16, 24, t);
        b.loft([hub]);
        for (let k = 0; k < 24; k += 3) b.edge(hub[k] as number, outer[k] as number);
      }
      break;
    }
    case 'dumbbell': {
      b.rod([-0.065, 0, 0], [0.065, 0, 0], 0.016, 6, t);
      for (const s of [-1, 1]) b.rod([s * 0.065, 0, 0], [s * 0.125, 0, 0], 0.055, 6, t);
      break;
    }
    case 'bench': {
      const { a, hinge, dir } = benchFrame(spec);
      if (!a) {
        b.box([0, 0.43, 0], [0.14, 0.035, 0.6], t);
        for (const z of [-0.48, 0.48]) {
          b.box([0, 0.2, z], [0.03, 0.19, 0.025], t);
          b.box([0, 0.015, z], [0.2, 0.015, 0.04], t);
        }
      } else {
        b.box([0, 0.43, 0.22], [0.14, 0.035, 0.2], t);
        const R = rotX(a);
        const n: Vec3 = [0, Math.cos(a), Math.sin(a)];
        b.box(add(add(hinge, scale(dir, 0.42)), scale(n, -0.035)), [0.14, 0.035, 0.42], t, R);
        for (const z of [0.35, -0.45]) {
          b.box([0, 0.2, z], [0.03, 0.19, 0.025], t);
          b.box([0, 0.015, z], [0.2, 0.015, 0.04], t);
        }
        b.line([0, 0.39, -0.45], add(add(hinge, scale(dir, 0.55)), scale(n, -0.07)), t);
      }
      break;
    }
    case 'pullupBar': {
      const h = param(spec, 'height', 2.25), w = param(spec, 'width', 1.2);
      b.faint = false;
      b.rod([-w / 2, 0, 0], [w / 2, 0, 0], 0.016, 6, t);
      b.faint = true;
      for (const s of [-1, 1]) {
        b.box([s * w / 2, -h / 2, 0], [0.03, h / 2, 0.03], t);
        b.box([s * w / 2, -h + 0.015, 0], [0.04, 0.015, 0.35], t);
      }
      break;
    }
    case 'station': {
      const w = param(spec, 'width', 1.5), h = param(spec, 'height', 2.2);
      // Weight stacks: 1 outside each column (the default), 2 behind them, 0 none.
      const stacks = param(spec, 'stacks', 1);
      for (const s of [-1, 1]) {
        b.box([s * w / 2, h / 2, 0], [0.04, h / 2, 0.04], t);
        b.box([s * w / 2, 0.015, 0], [0.06, 0.015, 0.35], t);
        if (stacks === 1) b.box([s * (w / 2 + 0.17), 0.45, 0], [0.1, 0.4, 0.07], t);
        else if (stacks === 2) b.box([s * w / 2, 0.45, -0.2], [0.1, 0.4, 0.07], t);
        const pulley = (s > 0 ? pts.pulleyL : pts.pulleyR) as Vec3;
        b.box([s * (w / 2 - 0.04), pulley[1], 0], [0.025, 0.06, 0.04], t);
        b.faint = false;
        b.loft([b.ring(pulley, Y, Z, 0.04, 0.04, 10, t)]);
        b.faint = true;
      }
      b.box([0, h, 0], [w / 2, 0.03, 0.03], t);
      break;
    }
    case 'dHandle': {
      b.rod([-0.06, 0, 0], [0.06, 0, 0], 0.014, 6, t);
      const hook = pts.hook as Vec3;
      b.line([-0.065, 0, 0], hook, t);
      b.line([0.065, 0, 0], hook, t);
      b.loft([b.ring(hook, X, Y, 0.012, 0.012, 6, t)]);
      break;
    }
    case 'rope': {
      // The strands to the hands are built with the body (mesh.ts): they follow the hands, not the rope.
      b.loft([b.ring(pts.hook as Vec3, X, Y, 0.015, 0.015, 6, t)]);
      break;
    }
    case 'latBar': {
      const l = param(spec, 'length', 1.0) / 2;
      b.rod([-l, 0, 0], [l, 0, 0], 0.014, 6, t);
      for (const s of [-1, 1]) b.line([s * l, 0, 0], [s * (l + 0.08), -0.05, 0], t);
      b.loft([b.ring(pts.hook as Vec3, X, Y, 0.012, 0.012, 6, t)]);
      break;
    }
    case 'post': {
      b.box([0, 1.0, 0], [0.035, 1.0, 0.035], t);
      b.box([0, 0.015, 0], [0.25, 0.015, 0.25], t);
      b.faint = false;
      b.loft([b.ring(pts.anchor as Vec3, X, Y, 0.02, 0.02, 6, t)]);
      break;
    }
    case 'wall': {
      const w = param(spec, 'width', 2.4), h = param(spec, 'height', 2.2), step = 0.4;
      for (let x = -w / 2; x <= w / 2 + 1e-6; x += step) b.line([x, 0, 0], [x, h, 0], t);
      for (let y = 0; y <= h + 1e-6; y += step) b.line([-w / 2, y, 0], [w / 2, y, 0], t);
      break;
    }
  }
  b.faint = false;
}
