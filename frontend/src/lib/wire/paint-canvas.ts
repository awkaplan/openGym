// Paints a projected frame onto a 2D canvas: one path per layer, stroked twice for the glow.

import { type Frame, GLOWS, LAYERS, LAYER, LAYER_ALPHA } from './draw.ts';

export interface PaintStyle { color: string; lineWidth: number; glow: boolean }

export function paintCanvas(ctx: CanvasRenderingContext2D, f: Frame, st: PaintStyle): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = st.color;
  ctx.fillStyle = st.color;
  const lw = st.lineWidth;
  for (let layer = 0; layer < LAYERS; layer++) {
    const n = f.count[layer]!, s = f.seg[layer]!;
    if (!n) continue;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      ctx.moveTo(s[i * 4]!, s[i * 4 + 1]!);
      ctx.lineTo(s[i * 4 + 2]!, s[i * 4 + 3]!);
    }
    const alpha = LAYER_ALPHA[layer]!;
    if (layer === LAYER.trace) {
      ctx.setLineDash([3, 5]);
      ctx.globalAlpha = alpha;
      ctx.lineWidth = Math.max(0.75, lw * 0.8);
      ctx.stroke();
      ctx.setLineDash([]);
      continue;
    }
    if (GLOWS(layer) && st.glow) {
      ctx.globalAlpha = alpha * 0.16;
      ctx.lineWidth = lw * 4;
      ctx.stroke();
    }
    ctx.globalAlpha = GLOWS(layer) ? alpha * 0.9 : alpha;
    ctx.lineWidth = GLOWS(layer) ? lw : Math.max(0.6, lw * 0.7);
    ctx.stroke();
  }
  if (f.dotCount) {
    const r = Math.max(1.2, lw * 1.8);
    for (const layer of [LAYER.far, LAYER.mid, LAYER.near]) {
      ctx.beginPath();
      for (let i = 0; i < f.dotCount; i++) {
        if (f.dots[i * 3 + 2] !== layer) continue;
        const x = f.dots[i * 3]!, y = f.dots[i * 3 + 1]!;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
      ctx.globalAlpha = LAYER_ALPHA[layer]! * 0.95;
      ctx.fill();
    }
  }
  ctx.restore();
}
