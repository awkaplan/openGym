// Follow-along (views/FollowAlong.jsx): the workout one thing at a time, for a phone stuck to the
// rack. This works out what that one thing is from the running session alone, so the screen holds
// nothing of its own that a tick on the watch or another layout could leave stale.
//
// A step is one set row, or one side of a per-side row. A row can hold more than one go at the bar:
// a drop set's drops come straight after its main set, and a rest-pause row is an activation set
// (when planned with one) and its bursts, each burst after a short rest of its own. Those are the
// step's parts. The row is ticked once, after its last part, through the same toggle every layout
// uses, so rest, sound, records and the superset order are the workout's own.
import type { Entry, SetMode, SetRow } from '../types/model.ts'
import { supersetUnits, unitOf } from './history/supersets.ts'
import { modeOf } from './history/modes.ts'
import {
  clustersOf, dropsOf, isClusterSet, isSideSet, isWarmupRow, setClusterAt, setDropAt, setSideClusterAt,
  setSideDropAt, setSideField,
} from './workout-model.ts'

export type Side = 'L' | 'R'
export type PartKind = 'main' | 'activation' | 'drop' | 'burst'

/** One go at the bar inside a step. `k` is the drop's or burst's index in its row. */
export interface Part {
  kind: PartKind
  k: number
  /** Weight for this part, when it has its own (a drop); null reads the row's. */
  w: number | null
  /** Seconds of rest in front of it (a burst's short rest); 0 for none. */
  restBefore: number
}

export interface Step {
  /** Entry index in the session. */
  idx: number
  /** Set index in the entry. */
  i: number
  side: Side | null
  mode: SetMode
  warmup: boolean
  /** Which work set this is and how many the exercise has (warm-ups: which warm-up of how many). */
  no: number
  of: number
  /** A superset's round and member, or null for an exercise on its own. */
  round: { no: number; of: number; member: number; members: number } | null
  /** A rest-pause row planned as mini-sets (a cluster set). */
  cluster: boolean
  parts: Part[]
}

interface ActiveLike { entries: Entry[]; cur?: number | null }

const rowOf = (entry: Entry | undefined, i: number): SetRow | undefined => entry?.sets?.[i]

/** The row, or for a per-side step that side's own row. */
export function partRow(set: SetRow | undefined, side: Side | null): SetRow | undefined {
  if (!set) return undefined
  return side && isSideSet(set) ? (set.sides?.[side] ?? undefined) || undefined : set
}

/** A row's parts in the order they are done. */
export function partsOf(set: SetRow | undefined, side: Side | null): Part[] {
  const row = partRow(set, side)
  if (!row) return [{ kind: 'main', k: 0, w: null, restBefore: 0 }]
  const drops = dropsOf(row)
  if (drops.length) {
    return [{ kind: 'main', k: 0, w: null, restBefore: 0 },
      ...drops.map((d, k) => ({ kind: 'drop' as const, k, w: Number(d?.w) || 0, restBefore: 0 }))]
  }
  const bursts = clustersOf(row)
  if (bursts.length) {
    // Planned with an activation set in front (#1252): its reps are what the bursts leave of `r`.
    // Without one, the first burst is the opening go and has no rest before it.
    const act = row.act === true
    const parts: Part[] = act ? [{ kind: 'activation', k: 0, w: null, restBefore: 0 }] : []
    bursts.forEach((b, k) => parts.push({ kind: 'burst', k, w: null, restBefore: act || k > 0 ? Math.max(0, Number(b?.restSec) || 0) : 0 }))
    return parts
  }
  return [{ kind: 'main', k: 0, w: null, restBefore: 0 }]
}

const burstSum = (row: SetRow): number => clustersOf(row).reduce((n, b) => n + (Number(b?.r) || 0), 0)

/** The count a part's counter shows: reps, or for the main part of other modes its own measure. */
export function partValue(set: SetRow | undefined, side: Side | null, part: Part, mode: SetMode): number {
  const row = partRow(set, side)
  if (!row) return 0
  if (part.kind === 'drop') return Number(dropsOf(row)[part.k]?.r) || 0
  if (part.kind === 'burst') return Number(clustersOf(row)[part.k]?.r) || 0
  if (part.kind === 'activation') return Math.max(0, (Number(row.r) || 0) - burstSum(row))
  const field = counterField(mode)
  return Number(row[field]) || 0
}

/** Which field of the row the counter edits for a main part. A timed hold's is the clock's. */
export function counterField(mode: SetMode): 'r' | 'sec' | 'min' | 'm' {
  return mode === 'time' ? 'sec' : mode === 'cardio' ? 'min' : mode === 'distance' ? 'm' : 'r'
}

/** How far one tap of − or + moves the counter. */
export const counterStep = (mode: SetMode): number => (mode === 'distance' ? 5 : 1)

/**
 * The row with a part's count set to `value`. Keeps the rules the other layouts keep: a rest-pause
 * row's `r` stays the total of everything in it, and a per-side row's summary follows its sides.
 */
export function withPartValue(set: SetRow, side: Side | null, part: Part, mode: SetMode, value: number): SetRow {
  const v = Math.max(0, Math.round(Number(value) || 0))
  const sided = !!side && isSideSet(set)
  if (part.kind === 'drop') return (sided ? setSideDropAt(set, side, part.k, { r: v }) : setDropAt(set, part.k, { r: v })) as SetRow
  if (part.kind === 'burst') {
    if (sided) return setSideClusterAt(set, side, part.k, v)
    const before = Number(clustersOf(set)[part.k]?.r) || 0
    return { ...(setClusterAt(set, part.k, { r: v }) as SetRow), r: Math.max(0, (Number(set.r) || 0) + v - before) }
  }
  if (part.kind === 'activation') {
    const row = partRow(set, side) || set
    const total = burstSum(row) + v
    return sided ? setSideField(set, side, 'r', total) : { ...set, r: total }
  }
  const field = counterField(mode)
  return sided ? setSideField(set, side, field, v) : { ...set, [field]: v }
}

const openSide = (set: SetRow): Side | null => {
  if (!isSideSet(set)) return null
  return set.sides.L?.done ? 'R' : 'L'
}

function stepAt(entries: Entry[], unit: number[], idx: number, i: number): Step | null {
  const entry = entries[idx]
  const set = rowOf(entry, i)
  if (!entry || !set || set.done) return null
  const warmup = isWarmupRow(set)
  const same = entry.sets.filter(s => isWarmupRow(s) === warmup)
  const side = openSide(set) ?? (set.side === 'L' || set.side === 'R' ? set.side : null)
  const rounds = Math.max(0, ...unit.map(u => entries[u]?.sets?.length || 0))
  return {
    idx, i, side,
    mode: modeOf({ ...(entry.target || {}), id: entry.id } as Parameters<typeof modeOf>[0]),
    warmup,
    no: same.indexOf(set) + 1,
    of: same.length,
    round: unit.length > 1 ? { no: i + 1, of: rounds, member: unit.indexOf(idx) + 1, members: unit.length } : null,
    cluster: isClusterSet(partRow(set, side) || set),
    parts: partsOf(set, side),
  }
}

/** A unit's open steps in the order they are done: set by set, a superset round by round. */
function unitSteps(entries: Entry[], unit: number[]): Step[] {
  const rounds = Math.max(0, ...unit.map(u => entries[u]?.sets?.length || 0))
  const out: Step[] = []
  for (let i = 0; i < rounds; i++) {
    for (const idx of unit) {
      const step = stepAt(entries, unit, idx, i)
      if (step) out.push(step)
    }
  }
  return out
}

/** The units in the order Follow-along takes them: the current one, then on, then round again. */
function unitsFromCurrent(active: ActiveLike): number[][] {
  const units = supersetUnits(active.entries)
  if (!units.length) return []
  const cur = Number.isInteger(active.cur) ? (active.cur as number) : 0
  const at = units.indexOf(unitOf(units, cur))
  return at < 0 ? units : [...units.slice(at), ...units.slice(0, at)]
}

/** What to do now, or null when every set is done. */
export function currentStep(active: ActiveLike | null | undefined): Step | null {
  if (!active?.entries?.length) return null
  for (const unit of unitsFromCurrent(active)) {
    const steps = unitSteps(active.entries, unit)
    if (steps.length) return steps[0]!
  }
  return null
}

/** A key that changes whenever the step on screen does, to reset the part pointer. */
export const stepKey = (s: Step | null): string => (s ? `${s.idx}:${s.i}:${s.side || ''}` : '')

/** Share of the session done, 0 to 1, by set rows (a per-side row's sides count half each). */
export function progressOf(entries: Entry[] | null | undefined): number {
  let done = 0, all = 0
  for (const e of entries || []) {
    for (const s of e.sets || []) {
      all++
      if (s.done) done++
      else if (isSideSet(s)) done += (s.sides.L?.done ? 0.5 : 0) + (s.sides.R?.done ? 0.5 : 0)
    }
  }
  return all ? done / all : 0
}
