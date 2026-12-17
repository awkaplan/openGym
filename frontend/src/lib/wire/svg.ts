// A frame as an SVG document: the same layers the canvas paints, as vector paths. For places that
// cannot run the player (widgets, watches, docs) and for stills that should be one small file.

import { GLOWS, LAYER, LAYERS, LAYER_ALPHA, createFrameBuffers, emitFrame } from './draw.ts';
import { DEG } from './math.ts';
import { sceneFor } from './scene.ts';
import type { ExerciseScript } from './types.ts';

export interface SvgOptions {
  size?: number;
  color?: string;
  /** Filled behind the figure; none leaves it transparent. */
  background?: string;
  /** Seconds into the loop; defaults to the still. */
  time?: number;
  /** Degrees; defaults to the middle of the script's orbit. */
  yaw?: number;
  floor?: boolean;
  trace?: boolean;
  joints?: boolean;
  glow?: boolean;
}

const n1 = (x: number): string => (Math.round(x * 10) / 10).toString();
const esc = (s: string): string => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function toSVG(script: ExerciseScript, opts: SvgOptions = {}): string {
  const scene = sceneFor(script);
  const size = opts.size ?? 180, color = esc(opts.color ?? '#a3e635');
  const { yaw: [y0, y1], pitch } = scene.camera;
  const yaw = opts.yaw === undefined ? (y0 + y1) / 2 : opts.yaw * DEG;
  const s = scene.solve(opts.time ?? scene.stillTime);
  const f = emitFrame(scene, s, {
    width: size, height: size, yaw, pitch,
    floor: opts.floor ?? true, trace: opts.trace ?? true, joints: opts.joints ?? true,
  }, createFrameBuffers(scene));
  const lw = Math.max(0.75, Math.min(1.4, size / 460));
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${esc(script.name)}">`,
  ];
  if (opts.background) out.push(`<rect width="100%" height="100%" fill="${esc(opts.background)}"/>`);
  out.push(`<g fill="none" stroke="${color}" stroke-linecap="round">`);
  for (let layer = 0; layer < LAYERS; layer++) {
    const n = f.count[layer]!, seg = f.seg[layer]!;
    if (!n) continue;
    let d = '';
    for (let i = 0; i < n; i++) d += `M${n1(seg[i * 4]!)} ${n1(seg[i * 4 + 1]!)}L${n1(seg[i * 4 + 2]!)} ${n1(seg[i * 4 + 3]!)}`;
    const a = LAYER_ALPHA[layer]!;
    if (layer === LAYER.trace) {
      out.push(`<path d="${d}" stroke-opacity="${a}" stroke-width="${n1(Math.max(0.75, lw * 0.8))}" stroke-dasharray="3 5"/>`);
      continue;
    }
    if (GLOWS(layer) && opts.glow !== false) out.push(`<path d="${d}" stroke-opacity="${Math.round(a * 160) / 1000}" stroke-width="${n1(lw * 4)}"/>`);
    out.push(`<path d="${d}" stroke-opacity="${GLOWS(layer) ? Math.round(a * 90) / 100 : a}" stroke-width="${n1(GLOWS(layer) ? lw : Math.max(0.6, lw * 0.7))}"/>`);
  }
  out.push('</g>');
  if (f.dotCount) {
    out.push(`<g fill="${color}">`);
    const r = n1(Math.max(1.2, lw * 1.8));
    for (let i = 0; i < f.dotCount; i++) {
      out.push(`<circle cx="${n1(f.dots[i * 3]!)}" cy="${n1(f.dots[i * 3 + 1]!)}" r="${r}" fill-opacity="${Math.round(LAYER_ALPHA[f.dots[i * 3 + 2]!]! * 95) / 100}"/>`);
    }
    out.push('</g>');
  }
  out.push('</svg>');
  return out.join('');
}
