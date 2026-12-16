// How hard the work sets should feel, planned on the exercise: "~2 RIR", "RPE 7 to 9", "1-3 in
// reserve". Programmes already plan an effort per week (programmes.js `rpe`); this is the same on
// one routine's exercise, for plans that autoregulate the load against effort.
//
// Stored on the slot (and so on a session's `target`) as RPE, `rpeMin` and, for a range, `rpeMax`,
// on the app's RPE scale (EFFORT.rpe: 6 to 10 in half steps). RPE is the one stored scale because
// a profile can switch between logging RIR and RPE (Settings): the plan reads in whichever it logs,
// RIR being 10 - RPE (programmes.js rpeAs), so RPE 7 to 9 shows as RIR 1 to 3. 0 or absent is no
// target; a cleared one is written as 0, since an MCP write cannot delete a key the server keeps
// (routine-write.ts emptyKey). Pure.
import { EFFORT } from './history/effort.ts'

export interface EffortTarget { rpeMin: number; rpeMax: number }
type Bag = { rpeMin?: unknown; rpeMax?: unknown } | null | undefined

const RPE = EFFORT.rpe
const snap = (v: number): number => Math.round(v / RPE.step) * RPE.step

/** An RPE number on the app's scale, snapped to its half steps, or null when it is none. */
export function cleanRpe(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  if (!Number.isFinite(n) || n < RPE.min || n > RPE.max) return null
  return snap(n)
}

/** The slot's target, lowest RPE first, or null when it has none. A lone rpeMax counts as both ends. */
export function effortTargetOf(cfg: Bag): EffortTarget | null {
  const lo = cleanRpe(cfg?.rpeMin), hi = cleanRpe(cfg?.rpeMax)
  if (lo == null && hi == null) return null
  const a = lo ?? hi!, b = hi ?? lo!
  return { rpeMin: Math.min(a, b), rpeMax: Math.max(a, b) }
}

/** The fields a slot stores for a target (a single value has no rpeMax), or the cleared values. */
export function effortTargetFields(target: EffortTarget | null): { rpeMin: number; rpeMax: number } {
  if (!target) return { rpeMin: 0, rpeMax: 0 }
  return { rpeMin: target.rpeMin, rpeMax: target.rpeMax > target.rpeMin ? target.rpeMax : 0 }
}

/** RIR (reps in reserve) as RPE: 2 RIR is RPE 8. */
export const rirToRpe = (rir: number): number => 10 - rir

/** The target in the scale a profile logs ('rir', or RPE for anything else): { k, lo, hi }. */
export function effortTargetIn(target: EffortTarget, scale: string): { k: string; lo: number; hi: number } {
  if (scale === 'rir') return { k: EFFORT.rir.hd, lo: 10 - target.rpeMax, hi: 10 - target.rpeMin }
  return { k: RPE.hd, lo: target.rpeMin, hi: target.rpeMax }
}

const fmt = (n: number): string => String(Math.round(n * 10) / 10)

/** "RIR 1–3", "RIR 2", "RPE 8": the target as the workout and the editor show it, '' for none. */
export function effortTargetLabel(cfg: Bag, scale: string): string {
  const target = effortTargetOf(cfg)
  if (!target) return ''
  const { k, lo, hi } = effortTargetIn(target, scale)
  return hi > lo ? `${k} ${fmt(lo)}–${fmt(hi)}` : `${k} ${fmt(lo)}`
}

/** What the editor offers, in RIR as plans write it (RIR 0 is failure): single values and the usual ranges. */
export const EFFORT_TARGET_PRESETS: [number, number][] = [
  [0, 0], [1, 1], [2, 2], [3, 3], [4, 4],
  [0, 1], [1, 2], [2, 3], [3, 4], [1, 3], [2, 4],
].map(([lo, hi]) => [rirToRpe(hi!), rirToRpe(lo!)] as [number, number])
