// A still as pixels, for the places that need a picture file rather than a canvas: the workout's
// card on the lock screen (Live Activity, the Android notification) and the printout. The same
// layers as the canvas and the SVG (draw.ts), drawn at twice the size and averaged down, so the
// lines are smooth without a graphics library. The build writes these as PNG (scripts/wire-stills.mjs).

import { GLOWS, LAYER, LAYERS, LAYER_ALPHA, createFrameBuffers, emitFrame } from './draw.ts';
import { sceneFor } from './scene.ts';
import type { ExerciseScript } from './types.ts';

export interface RasterOptions {
  size?: number;
  /** Line colour, `#rrggbb`. */
  color?: string;
  /** Filled behind the figure, `#rrggbb`. */
  background?: string;
  floor?: boolean;
  trace?: boolean;
  glow?: boolean;
  /** Seconds into the loop; the script's still by default. */
  time?: number;
  /** Camera turn in degrees (0 in front, 90 the figure's left); the middle of the script's sweep by default. */
  yaw?: number;
}

const rgb = (hex: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`wire: "${hex}" is not a #rrggbb colour`);
  const n = parseInt(m[1] as string, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** The still of a script as opaque RGBA pixels, `size` × `size`. */
export function rasterStill(script: ExerciseScript, opts: RasterOptions = {}): Uint8Array {
  const size = opts.size ?? 180, ss = 2, W = size * ss;
  const scene = sceneFor(script);
  const { yaw: [y0, y1], pitch } = scene.camera;
  const f = emitFrame(scene, scene.solve(opts.time ?? scene.stillTime), {
    width: W, height: W, yaw: opts.yaw != null ? (opts.yaw * Math.PI) / 180 : (y0 + y1) / 2, pitch,
    floor: opts.floor ?? true, trace: opts.trace ?? false, joints: false,
  }, createFrameBuffers(scene));

  // Coverage of the line colour per supersampled pixel, laid on with "over".
  const cover = new Float32Array(W * W);
  const lw = Math.max(0.75, Math.min(1.4, size / 460)) * ss;
  const stroke = (x0: number, y0_: number, x1: number, y1_: number, width: number, alpha: number) => {
    const hw = width / 2, dx = x1 - x0, dy = y1_ - y0_, l2 = dx * dx + dy * dy;
    const thin = Math.min(1, width);
    const xa = Math.max(0, Math.floor(Math.min(x0, x1) - hw - 1)), xb = Math.min(W - 1, Math.ceil(Math.max(x0, x1) + hw + 1));
    const ya = Math.max(0, Math.floor(Math.min(y0_, y1_) - hw - 1)), yb = Math.min(W - 1, Math.ceil(Math.max(y0_, y1_) + hw + 1));
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      const px = x + 0.5 - x0, py = y + 0.5 - y0_;
      const t = l2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
      const ex = px - t * dx, ey = py - t * dy;
      const c = Math.max(0, Math.min(1, hw + 0.5 - Math.sqrt(ex * ex + ey * ey))) * thin * alpha;
      if (c > 0) { const i = y * W + x; cover[i] = cover[i]! + c * (1 - cover[i]!); }
    }
  };
  for (let layer = 0; layer < LAYERS; layer++) {
    const n = f.count[layer]!, seg = f.seg[layer]!, a = LAYER_ALPHA[layer]!;
    const glows = GLOWS(layer);
    for (let i = 0; i < n; i++) {
      const x0 = seg[i * 4]!, y0 = seg[i * 4 + 1]!, x1 = seg[i * 4 + 2]!, y1 = seg[i * 4 + 3]!;
      if (layer === LAYER.trace) { stroke(x0, y0, x1, y1, Math.max(0.75 * ss, lw * 0.8), a); continue; }
      if (glows && opts.glow !== false) stroke(x0, y0, x1, y1, lw * 4, a * 0.16);
      stroke(x0, y0, x1, y1, glows ? lw : Math.max(0.6 * ss, lw * 0.7), glows ? a * 0.9 : a);
    }
  }

  const [lr, lg, lb] = rgb(opts.color ?? '#a3e635'), [br, bg, bb] = rgb(opts.background ?? '#08090c');
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * ss * W + x * ss;
    const c = (cover[i]! + cover[i + 1]! + cover[i + W]! + cover[i + W + 1]!) / 4;
    const o = (y * size + x) * 4;
    out[o] = Math.round(br + (lr - br) * c);
    out[o + 1] = Math.round(bg + (lg - bg) * c);
    out[o + 2] = Math.round(bb + (lb - bb) * c);
    out[o + 3] = 255;
  }
  return out;
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (b: Uint8Array): number => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** RGBA pixels as a PNG file; `deflate` is zlib's (node:zlib deflateSync in the build). */
export function encodePNG(rgba: Uint8Array, width: number, height: number, deflate: (raw: Uint8Array) => Uint8Array): Uint8Array {
  // RGB is enough: the stills are opaque. Each row starts with filter type 0.
  const raw = new Uint8Array(height * (width * 3 + 1));
  for (let y = 0; y < height; y++) {
    const r = y * (width * 3 + 1);
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 4, d = r + 1 + x * 3;
      raw[d] = rgba[s]!; raw[d + 1] = rgba[s + 1]!; raw[d + 2] = rgba[s + 2]!;
    }
  }
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer);
    v.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13), hv = new DataView(ihdr.buffer);
  hv.setUint32(0, width); hv.setUint32(4, height);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflate(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
