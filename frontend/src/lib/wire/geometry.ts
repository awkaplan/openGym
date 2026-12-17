// Builds wireframe geometry: vertices that follow one transform (or blend two), and edges between them.

import { type Mat3, type Vec3, IDENT, apply } from './math.ts';

export interface Mesh {
  /** Rest positions, xyz per vertex. */
  rest: Float32Array;
  /** First and second transform of each vertex, and the first one's weight. */
  ta: Uint8Array;
  tb: Uint8Array;
  wa: Float32Array;
  /** Vertex index pairs. */
  edges: Uint16Array;
  /** Per edge: 1 for large fixed equipment, drawn fainter so the figure stays the subject. */
  faint: Uint8Array;
  vertices: number;
}

export interface Builder {
  /** Edges added while this is set are faint. */
  faint: boolean;
  vert(p: Vec3, a: number, b?: number, w?: number): number;
  edge(i: number, j: number): void;
  line(p: Vec3, q: Vec3, a: number): void;
  ring(c: Vec3, u: Vec3, v: Vec3, ru: number, rv: number, n: number, a: number, b?: number, w?: number): number[];
  loft(rings: number[][]): void;
  /** A box centred on `c`, `half` its half sizes along the axes of `R`. */
  box(c: Vec3, half: Vec3, a: number, R?: Mat3): void;
  /** A cylinder from `p` to `q` along x, y or z. */
  rod(p: Vec3, q: Vec3, r: number, n: number, a: number): void;
}

export function builder(): Builder & { done(): Mesh } {
  const pos: number[] = [], ta: number[] = [], tb: number[] = [], wa: number[] = [], edges: number[] = [], faint: number[] = [];
  const b: Builder = {
    faint: false,
    vert(p, a, bb = a, w = 1) {
      pos.push(p[0], p[1], p[2]); ta.push(a); tb.push(bb); wa.push(w);
      return ta.length - 1;
    },
    edge(i, j) { edges.push(i, j); faint.push(b.faint ? 1 : 0); },
    line(p, q, a) { b.edge(b.vert(p, a), b.vert(q, a)); },
    ring(c, u, v, ru, rv, n, a, bb, w) {
      const out: number[] = [];
      for (let k = 0; k < n; k++) {
        const t = (k / n) * Math.PI * 2, cu = Math.cos(t) * ru, sv = Math.sin(t) * rv;
        out.push(b.vert([c[0] + u[0] * cu + v[0] * sv, c[1] + u[1] * cu + v[1] * sv, c[2] + u[2] * cu + v[2] * sv], a, bb, w));
      }
      return out;
    },
    loft(rings) {
      rings.forEach((r) => r.forEach((i, k) => b.edge(i, r[(k + 1) % r.length] as number)));
      for (let i = 0; i + 1 < rings.length; i++) {
        const r0 = rings[i] as number[], r1 = rings[i + 1] as number[];
        r0.forEach((v, k) => b.edge(v, r1[k] as number));
      }
    },
    box(c, h, a, R = IDENT) {
      const v: number[] = [];
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        const o = apply(R, [sx * h[0], sy * h[1], sz * h[2]]);
        v.push(b.vert([c[0] + o[0], c[1] + o[1], c[2] + o[2]], a));
      }
      for (const [i, j] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const) b.edge(v[i] as number, v[j] as number);
    },
    rod(p, q, r, n, a) {
      const d = [Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1]), Math.abs(q[2] - p[2])];
      const axis = d[0]! >= d[1]! && d[0]! >= d[2]! ? 0 : d[1]! >= d[2]! ? 1 : 2;
      const u: Vec3 = axis === 1 ? [1, 0, 0] : [0, 1, 0];
      const v: Vec3 = axis === 2 ? [1, 0, 0] : [0, 0, 1];
      b.loft([b.ring(p, u, v, r, r, n, a), b.ring(q, u, v, r, r, n, a)]);
    },
  };
  return Object.assign(b, {
    done: (): Mesh => ({
      rest: new Float32Array(pos),
      ta: new Uint8Array(ta),
      tb: new Uint8Array(tb),
      wa: new Float32Array(wa),
      edges: new Uint16Array(edges),
      faint: new Uint8Array(faint),
      vertices: ta.length,
    }),
  });
}
