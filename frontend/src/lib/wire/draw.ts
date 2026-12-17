// Projects a frame into 2D line layers, without touching the DOM. The canvas painter and the SVG
// export both draw these layers, so a still and the animation always match. Buffers are reused
// from frame to frame: nothing is allocated per vertex or per edge.

import { CAMERA_DISTANCE, JOINT_DOTS, type Scene, basis } from './scene.ts';
import type { Solved } from './rig.ts';
import type { Vec3 } from './math.ts';

/**
 * Layer order, back to front. Floor fades, the platform ring, the traced path, large fixed
 * equipment, then the figure and what it holds by depth.
 */
export const LAYER = { floor: 0, platform: 4, trace: 5, gear: 6, far: 7, mid: 8, near: 9 } as const;
export const LAYERS = 10;
/** Opacity of each layer. */
export const LAYER_ALPHA: readonly number[] = [0.05, 0.095, 0.14, 0.185, 0.3, 0.5, 0.3, 0.28, 0.6, 1];
/** Body layers get the glow pass. */
export const GLOWS = (layer: number): boolean => layer >= LAYER.far;

export interface Frame {
  /** Segments per layer: x0, y0, x1, y1. */
  seg: Float32Array[];
  count: Int32Array;
  /** Joint dots: x, y, depth layer. */
  dots: Float32Array;
  dotCount: number;
}

export interface View { width: number; height: number; yaw: number; pitch: number; floor: boolean; trace: boolean; joints: boolean }

export function createFrameBuffers(scene: Scene): { frame: Frame; world: Float32Array; screen: Float32Array; depth: Float32Array; floor: Float32Array; floorLayer: Uint8Array } {
  const edges = scene.mesh.edges.length / 2;
  const floor = floorGeometry(scene.floor);
  const sizes = [0, 1, 2, 3].map((i) => floor.layer.filter((l) => l === i).length);
  const traceSegs = scene.trace ? scene.trace.length / 3 : 0;
  const seg = [...sizes, 64, traceSegs, edges, edges, edges, edges].map((n) => new Float32Array(Math.max(1, n) * 4));
  return {
    frame: { seg, count: new Int32Array(LAYERS), dots: new Float32Array(JOINT_DOTS.length * 3), dotCount: 0 },
    world: new Float32Array(scene.mesh.vertices * 3),
    screen: new Float32Array(scene.mesh.vertices * 2),
    depth: new Float32Array(scene.mesh.vertices),
    floor: floor.seg,
    floorLayer: floor.layer,
  };
}

/** The floor grid around `c`, cut into short pieces that fade with distance, and the platform ring. */
function floorGeometry(c: Vec3): { seg: Float32Array; layer: Uint8Array } {
  const seg: number[] = [], layer: number[] = [];
  const ext = 1.5, step = 0.3, pieces = 10;
  for (let gx = -ext; gx <= ext + 1e-6; gx += step) {
    for (let i = 0; i < pieces; i++) {
      const t0 = -ext + (2 * ext * i) / pieces, t1 = -ext + (2 * ext * (i + 1)) / pieces, tm = (t0 + t1) / 2;
      for (const [x0, z0, x1, z1, mx, mz] of [[gx, t0, gx, t1, gx, tm], [t0, gx, t1, gx, tm, gx]] as const) {
        const fade = 1 - Math.hypot(mx, mz) / 1.7;
        if (fade <= 0) continue;
        seg.push(c[0] + x0, c[2] + z0, c[0] + x1, c[2] + z1);
        layer.push(Math.min(3, Math.floor(fade * 4)));
      }
    }
  }
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2, b = ((i + 1) / 64) * Math.PI * 2;
    seg.push(c[0] + Math.cos(a) * 0.62, c[2] + Math.sin(a) * 0.62, c[0] + Math.cos(b) * 0.62, c[2] + Math.sin(b) * 0.62);
    layer.push(LAYER.platform);
  }
  return { seg: new Float32Array(seg), layer: new Uint8Array(layer) };
}

/** Fill `buf.frame` with the projected frame for a solved pose. */
export function emitFrame(scene: Scene, s: Solved, view: View, buf: ReturnType<typeof createFrameBuffers>): Frame {
  const { frame, world, screen, depth } = buf;
  const { width: w, height: h } = view;
  const { target, ex, ey } = scene.fit;
  const cam = basis(target, view.yaw, view.pitch);
  // Leave 8% of each side free.
  const focal = Math.min((w * 0.42) / ex, (h * 0.42) / ey);
  const cx = w / 2, cy = h / 2;
  const [c0, c1, c2] = cam.c, [f0, f1, f2] = cam.f, [r0, r1, r2] = cam.r, [u0, u1, u2] = cam.u;
  const near = CAMERA_DISTANCE - 0.12, far = CAMERA_DISTANCE + 0.12;
  frame.count.fill(0);

  const push = (layer: number, x0: number, y0: number, x1: number, y1: number) => {
    const n = frame.count[layer]!, a = frame.seg[layer]!;
    if ((n + 1) * 4 > a.length) return;
    a[n * 4] = x0; a[n * 4 + 1] = y0; a[n * 4 + 2] = x1; a[n * 4 + 3] = y1;
    frame.count[layer] = n + 1;
  };
  // Projects into px, py; returns depth, or 0 behind the camera.
  let px = 0, py = 0;
  const proj = (x: number, y: number, z: number): number => {
    const qx = x - c0, qy = y - c1, qz = z - c2;
    const d = qx * f0 + qy * f1 + qz * f2;
    if (d < 0.05) return 0;
    px = cx + ((qx * r0 + qy * r1 + qz * r2) / d) * focal;
    py = cy - ((qx * u0 + qy * u1 + qz * u2) / d) * focal;
    return d;
  };

  if (view.floor) {
    const fl = buf.floor, layer = buf.floorLayer;
    for (let i = 0; i < layer.length; i++) {
      if (!proj(fl[i * 4]!, 0, fl[i * 4 + 1]!)) continue;
      const ax = px, ay = py;
      if (!proj(fl[i * 4 + 2]!, 0, fl[i * 4 + 3]!)) continue;
      push(layer[i]!, ax, ay, px, py);
    }
  }

  if (view.trace && scene.trace) {
    const t = scene.trace, n = t.length / 3;
    for (let i = 0; i + 1 < n; i++) {
      if (!proj(t[i * 3]!, t[i * 3 + 1]!, t[i * 3 + 2]!)) continue;
      const ax = px, ay = py;
      if (!proj(t[i * 3 + 3]!, t[i * 3 + 4]!, t[i * 3 + 5]!)) continue;
      push(LAYER.trace, ax, ay, px, py);
    }
  }

  scene.place(s, world);
  for (let v = 0; v < scene.mesh.vertices; v++) {
    depth[v] = proj(world[v * 3]!, world[v * 3 + 1]!, world[v * 3 + 2]!);
    screen[v * 2] = px; screen[v * 2 + 1] = py;
  }
  const e = scene.mesh.edges, faint = scene.mesh.faint;
  for (let i = 0; i < e.length; i += 2) {
    const a = e[i]!, b = e[i + 1]!, da = depth[a]!, db = depth[b]!;
    if (!da || !db) continue;
    const d = (da + db) / 2;
    const layer = faint[i / 2] ? LAYER.gear : d < near ? LAYER.near : d < far ? LAYER.mid : LAYER.far;
    push(layer, screen[a * 2]!, screen[a * 2 + 1]!, screen[b * 2]!, screen[b * 2 + 1]!);
  }

  frame.dotCount = 0;
  if (view.joints) {
    for (const j of JOINT_DOTS) {
      const p = s.p[j]!;
      const d = proj(p[0], p[1], p[2]);
      if (!d) continue;
      const k = frame.dotCount++;
      frame.dots[k * 3] = px; frame.dots[k * 3 + 1] = py;
      frame.dots[k * 3 + 2] = d < near ? LAYER.near : d < far ? LAYER.mid : LAYER.far;
    }
  }
  return frame;
}
