// A load carried through cardio: a weighted vest on a walk, a ruck on a hike, a vest on the
// stairs. Planned on the slot as `weight` (in the profile's unit, like every planned load) and
// logged on each cardio row as `w`. It is not tonnage: a cardio row has no reps, so volume
// (workout-model completedVolumeOf, w × r) never counts it, and nothing progresses it. Pure.
import type { SetRow } from '../types/model.ts'

/** The heaviest load a person might carry, in the unit given: a stout ruck, not a typo. */
export const carriedMax = (unit: string): number => (unit === 'lb' ? 220 : 100)

/** A load from a plan or a typed field: a number in 0..carriedMax, to a tenth, or 0 for none. */
export function cleanCarried(v: unknown, unit: string): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.min(carriedMax(unit), Math.round(n * 10) / 10)
}

/** What a new cardio row carries: last time's load when it had one, else the plan's. `{}` for none,
 *  so a row without a vest keeps the shape it always had. */
export function carriedFrom(prev: { w?: unknown } | null | undefined, cfg: { weight?: unknown } | null | undefined): { w?: number } {
  const last = Number(prev?.w) || 0
  const planned = Number(cfg?.weight) || 0
  const w = last > 0 ? last : planned
  return w > 0 ? { w } : {}
}

/** The load an exercise's cardio rows carry, for its tag: the heaviest row's, else the plan's. */
export function carriedOf(rows: readonly Pick<SetRow, 'w'>[] | null | undefined, cfg: { weight?: unknown } | null | undefined): number {
  const most = Math.max(0, ...(rows || []).map(s => Number(s?.w) || 0))
  return most > 0 ? most : Math.max(0, Number(cfg?.weight) || 0)
}
