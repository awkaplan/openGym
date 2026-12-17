// Plays an exercise on a canvas. Every player on the page shares one animation loop, sleeps while
// its canvas is off screen or the tab is hidden, redraws on resize, shows the still when the
// person asks for reduced motion, and drops the glow pass if drawing is slow on this device.

import { createFrameBuffers, emitFrame } from './draw.ts';
import { paintCanvas } from './paint-canvas.ts';
import { sceneFor } from './scene.ts';
import type { ExerciseScript } from './types.ts';

export interface PlayerOptions {
  color?: string;
  /** Playback speed, 1 is the script's tempo. */
  speed?: number;
  /** Sweep the camera; off holds it in the middle of the script's range. */
  orbit?: boolean;
  /** Show the still instead of playing. */
  still?: boolean;
  /** Hold the current frame; playing on resumes from it. */
  paused?: boolean;
  /** Play even when the system asks for reduced motion (the person chose to, with a tap). */
  ignoreReducedMotion?: boolean;
  floor?: boolean;
  trace?: boolean;
  joints?: boolean;
  /** `auto` drops the glow when frames are slow. */
  detail?: 'auto' | 'high' | 'low';
  /** Cap on frames per second, for rows of thumbnails. 0 is no cap. */
  maxFps?: number;
}

export interface Player {
  update(opts: PlayerOptions): void;
  destroy(): void;
}

const DEFAULTS: Required<PlayerOptions> = {
  color: '#a3e635', speed: 1, orbit: true, still: false, paused: false, ignoreReducedMotion: false,
  floor: true, trace: true, joints: true, detail: 'auto', maxFps: 0,
};

interface Live { tick(now: number): boolean; mark(): void; visible: boolean; canvas: HTMLCanvasElement }

const live = new Set<Live>();
let raf = 0;
let reduced = false;
let reducedQuery: MediaQueryList | null = null;
let seen: IntersectionObserver | null = null;
let sized: ResizeObserver | null = null;
const byCanvas = new WeakMap<Element, Live>();

function loop(now: number): void {
  raf = 0;
  let again = false;
  for (const p of live) if (p.tick(now)) again = true;
  if (again) raf = requestAnimationFrame(loop);
}
function wake(): void {
  if (!raf && live.size) raf = requestAnimationFrame(loop);
}

function setupShared(): void {
  if (!reducedQuery && typeof matchMedia === 'function') {
    reducedQuery = matchMedia('(prefers-reduced-motion: reduce)');
    reduced = reducedQuery.matches;
    const onChange = () => { reduced = !!reducedQuery?.matches; for (const p of live) p.mark(); wake(); };
    if (reducedQuery.addEventListener) reducedQuery.addEventListener('change', onChange);
    else reducedQuery.addListener(onChange);
  }
  if (!seen && typeof IntersectionObserver === 'function') {
    seen = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const p = byCanvas.get(e.target);
        if (p) { p.visible = e.isIntersecting; p.mark(); }
      }
      wake();
    }, { rootMargin: '100px' });
  }
  if (!sized && typeof ResizeObserver === 'function') {
    sized = new ResizeObserver((entries) => {
      for (const e of entries) byCanvas.get(e.target)?.mark();
      wake();
    });
  }
}

export function mount(canvas: HTMLCanvasElement, script: ExerciseScript, options: PlayerOptions = {}): Player {
  setupShared();
  const scene = sceneFor(script);
  const buf = createFrameBuffers(scene);
  const ctx = canvas.getContext('2d');
  let o: Required<PlayerOptions> = { ...DEFAULTS, ...options };
  let clock = 0, last = 0, lastDraw = 0, dirty = true;
  let cost = 0, frames = 0, glow = o.detail !== 'low';

  const draw = (): boolean => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!ctx || !w || !h) return false;
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    const t0 = performance.now();
    const still = o.still || (reduced && !o.ignoreReducedMotion);
    const { yaw: [y0, y1], pitch, period } = scene.camera;
    const mid = (y0 + y1) / 2, amp = (y1 - y0) / 2;
    const yaw = still || !o.orbit ? mid : mid + amp * Math.sin((clock * Math.PI * 2) / period);
    const s = scene.solve(still ? scene.stillTime : clock * o.speed);
    const frame = emitFrame(scene, s, { width: w, height: h, yaw, pitch, floor: o.floor, trace: o.trace, joints: o.joints }, buf);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    paintCanvas(ctx, frame, { color: o.color, lineWidth: Math.max(0.75, Math.min(1.4, Math.min(w, h) / 460)), glow: glow && o.detail !== 'low' });
    // One way only: once a device proves slow, it stays on the light drawing.
    cost = cost * 0.9 + (performance.now() - t0) * 0.1;
    if (o.detail === 'auto' && ++frames > 30 && cost > 7) glow = false;
    return true;
  };

  const p: Live = {
    canvas,
    visible: true,
    mark() { dirty = true; },
    tick(now) {
      const animating = p.visible && !o.still && !o.paused && (!reduced || o.ignoreReducedMotion);
      if (!animating) {
        last = 0;
        if (dirty && draw()) dirty = false;
        return false;
      }
      const dt = last ? Math.min(now - last, 100) / 1000 : 0;
      last = now;
      clock += dt;
      if (o.maxFps > 0 && now - lastDraw < 1000 / o.maxFps - 2) return true;
      lastDraw = now;
      draw();
      dirty = false;
      return true;
    },
  };
  live.add(p);
  byCanvas.set(canvas, p);
  seen?.observe(canvas);
  sized?.observe(canvas);
  wake();

  return {
    update(next) {
      o = { ...o, ...next };
      if (next.detail) glow = next.detail !== 'low';
      dirty = true;
      wake();
    },
    destroy() {
      live.delete(p);
      seen?.unobserve(canvas);
      sized?.unobserve(canvas);
      byCanvas.delete(canvas);
    },
  };
}
