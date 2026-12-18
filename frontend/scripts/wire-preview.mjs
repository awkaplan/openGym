#!/usr/bin/env node
// A contact sheet of a wireframe script (src/lib/wire), to check a movement by eye without running
// the app: one row per camera angle (front, the figure's left side, the script's own camera), one
// column per moment of the loop: the start, then halfway through and the end of each "to" step
// (--frames N samples the loop evenly instead). Prints what each column shows.
//
//   node scripts/wire-preview.mjs <catalogue id | script id | path/to/script.ts> [out.png] [--frames N] [--size 220]
//
// Node 22.18+ runs the TypeScript directly. Writes /tmp/wire-preview-<script id>.png by default.
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { deflateSync } from 'node:zlib'
import { EXERCISES } from '../src/lib/wire/catalog.ts'
import { encodePNG, rasterStill } from '../src/lib/wire/raster.ts'
import { sceneFor } from '../src/lib/wire/scene.ts'

const args = process.argv.slice(2)
const flag = (name, dflt) => { const i = args.indexOf(name); if (i < 0) return dflt; const v = Number(args[i + 1]); args.splice(i, 2); return v }
const FRAMES = flag('--frames', 0), SIZE = flag('--size', 220)
const [which, outArg] = args
if (!which) { console.error('usage: node scripts/wire-preview.mjs <catalogue id | script id | script.ts> [out.png] [--frames N] [--size 220]'); process.exit(2) }

async function load(w) {
  if (/\.ts$/.test(w)) {
    const mod = await import(pathToFileURL(path.resolve(w)).href)
    const s = Object.values(mod).find(v => v && typeof v === 'object' && typeof v.timeline === 'string' && v.poses)
    if (!s) throw new Error(`${w} exports no exercise script`)
    return s
  }
  const s = EXERCISES[w] ?? Object.values(EXERCISES).find(x => x.id === w)
  if (!s) throw new Error(`no script "${w}" in src/lib/wire/catalog.ts`)
  return s
}

const script = await load(which)
const scene = sceneFor(script)
const { duration } = scene.timeline
const deg = r => Math.round((r * 180) / Math.PI)
const [c0, c1] = scene.camera.yaw
const rows = [['front', 0], ['left side', 90], ['script camera', deg((c0 + c1) / 2)]]
const stepOf = t => scene.timeline.steps.find(x => t < x.start + x.dur) ?? scene.timeline.steps.at(-1)
const label = t => { const s = stepOf(t); return s.from === s.to ? `hold ${s.toName}` : `to ${s.toName}` }
const cols = FRAMES > 0
  ? Array.from({ length: FRAMES }, (_, i) => { const t = (duration * i) / FRAMES; return [t, label(t)] })
  : [[0, `start ${script.timeline.match(/start\s+(\S+)/)?.[1] ?? ''}`],
     ...scene.timeline.steps.filter(s => s.from !== s.to).flatMap(s => [
       [s.start + s.dur / 2, `halfway to ${s.toName}`], [Math.min(s.start + s.dur, duration - 1e-3), `at ${s.toName}`]])]

const N = cols.length, gap = 4, W = N * SIZE + (N - 1) * gap, H = rows.length * SIZE + (rows.length - 1) * gap
const sheet = new Uint8Array(W * H * 4).fill(40)
rows.forEach(([, yaw], r) => cols.forEach(([time], c) => {
  const px = rasterStill(script, { size: SIZE, time, yaw, trace: true })
  for (let y = 0; y < SIZE; y++) {
    const dst = ((r * (SIZE + gap) + y) * W + c * (SIZE + gap)) * 4
    sheet.set(px.subarray(y * SIZE * 4, (y + 1) * SIZE * 4), dst)
  }
}))

const out = outArg || `/tmp/wire-preview-${script.id}.png`
fs.writeFileSync(out, encodePNG(sheet, W, H, raw => deflateSync(raw)))
console.log(`${script.id}: ${duration.toFixed(2)} s loop, still at ${scene.stillTime.toFixed(2)} s`)
console.log(`rows: ${rows.map(([n, y]) => `${n} (${y}°)`).join(', ')}`)
console.log(`columns: ${cols.map(([t, l], i) => `${i + 1}. ${l} (${t.toFixed(2)} s)`).join(' | ')}`)
console.log(out)
