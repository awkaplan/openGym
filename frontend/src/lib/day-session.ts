// Planned days, one date at a time: this week's seven dates as they stand (the Plan screen's "This
// week"), which dates ahead hold a session ("Coming up"), and the rows set for one routine on one date (a session target, lib/session-targets.js),
// written and taken away here so the app's day editor and the MCP's plan_day write them alike.
//
// A date's routines come from effectiveRoutineIds, the rule Home's week strip and the month
// calendar read, so the three can never disagree about what a day holds. A target never touches
// the routine: it is the numbers for that one day, and the routine stays the template.
//
// One target per routine and date is the app's own: writing one switches off any other unused
// target for that routine on that day (an outside planner's included), so exactly one applies.
// Taking one away writes `off: true` with a fresh stamp, never a delete, so the sync carries the
// removal to every device (sessionTargets is a stamped map, lib/sync-merge.ts STAMPED_MAPS).
import type { ISODate, Millis, Routine, SessionTarget, SessionTargetEx, SessionTargetRow, State, WeightUnit, Workout } from '../types/model.ts'
import { effectiveRoutineIds, modeOf, isPerSide } from './history.ts'
import { workoutDay } from './history/volume.ts'
import { isoOf, weekKey, weekStartOf } from './format.ts'
import { dayNoteOf } from './day-notes.js'
import { convertExact, EXACT_STORE } from './units.js'
import { targetsFor, checkTarget, targetNote } from './session-targets.js'

/** How far "Coming up" looks ahead, and how many dates it lists at most. */
export const UPCOMING_DAYS = 14
export const UPCOMING_MAX = 7

const HELPERS = { modeOf, isPerSide }
type TargetMap = Record<string, SessionTarget>
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const mapOf = (S: Pick<State, 'sessionTargets'> | null | undefined): TargetMap => (isMap(S?.sessionTargets) ? S!.sessionTargets! : {})

const addDays = (iso: ISODate, n: number): ISODate => {
  const d = new Date(iso + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return isoOf(d)
}

/** The app's own id for routine `rid`'s target on `iso`. */
export const dayTargetId = (iso: ISODate, rid: string): string => `day-${iso}-${rid}`

/** The target that applies to routine `rid` on `iso` (the newest unused one), with its id, or null. */
export function targetFor(S: Pick<State, 'sessionTargets'> | null | undefined, rid: string, iso: ISODate): (SessionTarget & { id: string }) | null {
  return (targetsFor(S, rid, iso)[0] as (SessionTarget & { id: string }) | undefined) ?? null
}

/** Whether `target` would be applied to `routine` (it fits; one that does not is refused whole). */
export function targetFits(target: SessionTarget | null | undefined, routine: Routine | null | undefined): boolean {
  return !!target && !!routine && checkTarget(target, routine, HELPERS).ok === true
}

/** What a date of this week holds: a workout logged, a session still to come, one that went by
 *  without a workout, a day off with a note on it, or nothing. */
export type WeekDayState = 'done' | 'planned' | 'missed' | 'noted' | 'rest'
export interface WeekDay {
  iso: ISODate
  weekday: number
  state: WeekDayState
  /** The routines the date holds (effectiveRoutineIds), whatever planned them. */
  ids: string[]
  /** The workouts logged on the date, in the order they were logged. */
  workouts: Workout[]
  /** Whether a routine of the date has its own numbers for it (a session target). */
  set: boolean
  note: { tag?: string, text?: string } | null
}

/**
 * The seven dates of the week `today` falls in (the profile's own first day), each as it stands:
 * logged workouts first, whether or not the day was planned, then what is planned for it, the
 * dates you picked, the weekly days and the loop alike (effectiveRoutineIds, as Home's week strip
 * and the month calendar read them). A planned day gone by with nothing logged is missed, unless
 * a note excuses it, as the month calendar has it.
 */
export function weekDays(S: State, today: ISODate): WeekDay[] {
  const start = weekKey(today, weekStartOf(S))
  const routines = S.routines || []
  return Array.from({ length: 7 }, (_, i) => {
    const iso = addDays(start, i)
    const workouts = (S.workouts || []).filter(w => workoutDay(w) === iso)
    const ids = effectiveRoutineIds(S, iso, today)
    const note = (dayNoteOf(S, iso) as WeekDay['note']) ?? null
    const state: WeekDayState = workouts.length ? 'done'
      : note && iso <= today ? 'noted'
        : !ids.length ? 'rest'
          : iso < today ? 'missed' : 'planned'
    const set = state === 'planned' && ids.some(id => targetFits(targetFor(S, id, iso), routines.find(r => r.id === id)))
    return { iso, weekday: new Date(iso + 'T12:00:00').getDay(), state, ids, workouts, set, note }
  })
}

export interface UpcomingDay { iso: ISODate; ids: string[]; set: boolean }

/**
 * The dates from `today` on, `span` of them, that hold a session, at most `max`: each with its
 * routines and whether any of them has its own numbers for the day (`set`). Today drops out once a
 * workout is logged on it: what is coming up is what is still to do.
 */
export function upcomingDays(S: State, today: ISODate, { span = UPCOMING_DAYS, max = UPCOMING_MAX }: { span?: number, max?: number } = {}): UpcomingDay[] {
  const out: UpcomingDay[] = []
  const trainedToday = (S.workouts || []).some(w => workoutDay(w) === today)
  for (let i = 0; i < span && out.length < max; i++) {
    const iso = addDays(today, i)
    if (i === 0 && trainedToday) continue
    const ids = effectiveRoutineIds(S, iso, today)
    if (!ids.length) continue
    const routines = S.routines || []
    out.push({ iso, ids, set: ids.some(id => targetFits(targetFor(S, id, iso), routines.find(r => r.id === id))) })
  }
  return out
}

export type TargetProblem = { ok: false, errors: string[] }
export type TargetDone = { ok: true, id: string | null }

/** Switches off every unused target on `iso` (routine `rid`'s only, when given) but `keep`. */
function switchOff(map: TargetMap, iso: ISODate, rid: string | null, now: Millis, keep: string | null = null): TargetMap {
  const out = { ...map }
  for (const [id, x] of Object.entries(map)) {
    if (id === keep || !isMap(x) || x.d !== iso || x.used || x.off) continue
    if (rid != null && x.rid !== rid) continue
    out[id] = { ...x, off: true, _ts: now }
  }
  return out
}

/**
 * Sets the numbers for routine `rid` on `iso` (S mutated): `ex` in `unit`, an optional day note,
 * who set them. The target is checked as the session start checks it, and refused whole with the
 * reasons when it would not apply. Any other unused target for that routine on that day goes off.
 */
export function setDayTarget(S: State, rid: string, iso: ISODate, input: { unit: WeightUnit, ex: SessionTargetEx[], note?: string, by?: string }, now: Millis = Date.now()): TargetProblem | TargetDone {
  const routine = (S.routines || []).find(r => r && r.id === rid)
  if (!routine) return { ok: false, errors: ['there is no such routine'] }
  const note = targetNote(input.note)
  const by = typeof input.by === 'string' ? input.by.trim().slice(0, 40) : ''
  const ex = (input.ex || []).map(e => ({
    id: e.id,
    ...(e.slot != null ? { slot: e.slot } : {}),
    rows: (e.rows || []).map(cleanRow),
    ...(targetNote(e.note) ? { note: targetNote(e.note) } : {}),
  }))
  const target: SessionTarget = { rid, d: iso, unit: input.unit, ...(by ? { by } : {}), ...(note ? { note } : {}), ex, _ts: now }
  const checked = checkTarget(target, routine, HELPERS)
  if (!checked.ok) return { ok: false, errors: checked.errors || [] }
  const id = dayTargetId(iso, rid)
  S.sessionTargets = { ...switchOff(mapOf(S), iso, rid, now, id), [id]: target }
  return { ok: true, id }
}

/** Takes the numbers set for `iso` away (routine `rid`'s only, when given). → how many went. */
export function clearDayTargets(S: State, iso: ISODate, rid: string | null = null, now: Millis = Date.now()): number {
  const before = mapOf(S)
  const after = switchOff(before, iso, rid, now)
  const gone = Object.keys(after).filter(id => after[id] !== before[id]).length
  if (gone) S.sessionTargets = after
  return gone
}

function cleanRow(r: SessionTargetRow): SessionTargetRow {
  const out: SessionTargetRow = {}
  if (r.w != null) out.w = r.w
  if (r.r != null) out.r = r.r
  if (r.L != null) out.L = r.L
  if (r.R != null) out.R = r.R
  if (r.sec != null) out.sec = r.sec
  if (r.rest != null) out.rest = r.rest
  if (r.warmup === true) out.warmup = true
  // A working row's own Set type and its numbers (session-targets.js typedRows).
  if (r.type != null) out.type = r.type
  for (const k of ['total', 'extra', 'burstRest', 'drops', 'pct'] as const) if (r[k] != null) out[k] = r[k]
  return out
}

/**
 * One exercise's rows for the day, as the app's day editor saves them (S mutated): `rows` in the
 * profile's unit replace that exercise's (null gives it back to the routine), `note` its note for
 * the day. The rest of the routine's target for the date stays, converted to the profile's unit
 * when it was written in the other one. Nothing left (no rows, no note) takes the target away.
 */
export function setDayExercise(S: State, rid: string, iso: ISODate, slot: number, change: { rows: SessionTargetRow[] | null, note?: string }, now: Millis = Date.now()): TargetProblem | TargetDone {
  const routine = (S.routines || []).find(r => r && r.id === rid)
  const cfg = routine?.ex?.[slot]
  if (!routine || !cfg) return { ok: false, errors: ['there is no such exercise in this routine'] }
  const unit: WeightUnit = S.unit === 'lb' ? 'lb' : 'kg'
  const cur = targetFor(S, rid, iso)
  const fits = targetFits(cur, routine)
  const conv = (w: number | undefined): number | undefined => (w == null || !cur || cur.unit === unit ? w : convertExact(w, cur.unit, unit, EXACT_STORE))
  // The other exercises the day already sets, read where they sit in the routine.
  const others = (fits && cur ? cur.ex : []).filter(e => slotOf(routine, e) !== slot).map(e => ({ ...e, slot: slotOf(routine, e), rows: e.rows.map(r => ({ ...r, w: conv(r.w) })) }))
  const note = targetNote(change.note)
  const mine = change.rows && change.rows.length ? [{ id: cfg.id, slot, rows: change.rows, ...(note ? { note } : {}) }] : []
  const ex = [...others, ...mine].sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0))
  const dayNote = fits && cur ? targetNote(cur.note) : ''
  if (!ex.length && !dayNote) { clearDayTargets(S, iso, rid, now); return { ok: true, id: null } }
  return setDayTarget(S, rid, iso, { unit, ex, note: dayNote, ...(fits && cur?.by ? { by: cur.by } : {}) }, now)
}

/** The day's note for routine `rid` on `iso` (S mutated); '' takes it away. Its rows stay. */
export function setDayNote(S: State, rid: string, iso: ISODate, note: string, now: Millis = Date.now()): TargetProblem | TargetDone {
  const routine = (S.routines || []).find(r => r && r.id === rid)
  if (!routine) return { ok: false, errors: ['there is no such routine'] }
  const cur = targetFor(S, rid, iso)
  const fits = targetFits(cur, routine)
  const ex = fits && cur ? cur.ex.map(e => ({ ...e, slot: slotOf(routine, e) })) : []
  if (!ex.length && !targetNote(note)) { clearDayTargets(S, iso, rid, now); return { ok: true, id: null } }
  return setDayTarget(S, rid, iso, { unit: fits && cur ? cur.unit : (S.unit === 'lb' ? 'lb' : 'kg'), ex, note, ...(fits && cur?.by ? { by: cur.by } : {}) }, now)
}

/** Where a target's exercise sits in the routine: its `slot`, else the first with its id. */
export function slotOf(routine: Routine, e: SessionTargetEx): number {
  return e.slot != null ? e.slot : (routine.ex || []).findIndex(x => x && x.id === e.id)
}

export interface DayNote { id: string; rid: string; name: string; note: string; by?: string }

/**
 * The notes for the day of the routines a workout holds (each entry's `rid`), once per routine:
 * the target its entries were built from, else the one for the workout's day. Read while the
 * workout runs, from the targets, so a note is not copied into every entry.
 */
export function sessionDayNotes(S: State, workout: Pick<Workout, 'entries' | 'd'> | null | undefined): DayNote[] {
  const out: DayNote[] = []
  const seen = new Set<string>()
  const map = mapOf(S)
  const day = workout?.d
  for (const e of workout?.entries || []) {
    const rid = typeof e?.rid === 'string' ? e.rid : null
    if (!rid || seen.has(rid)) continue
    seen.add(rid)
    const routine = (S.routines || []).find(r => r.id === rid)
    if (!routine) continue
    const used = (workout?.entries || []).map(x => x?.rid === rid ? (x as { sessionTarget?: { id?: string } }).sessionTarget?.id : null).find(id => typeof id === 'string' && map[id])
    const t = used ? { ...map[used]!, id: used } : day ? targetFor(S, rid, day) : null
    const note = t && targetFits(t, routine) ? targetNote(t.note) : ''
    if (t && note) out.push({ id: t.id, rid, name: routine.name, note, ...(t.by ? { by: t.by } : {}) })
  }
  return out
}

/** Consecutive equal rows as one ({ label, count }), for a short line: "3 × 188 lb × 12". */
export function groupRows<T>(rows: T[], labelOf: (row: T) => string): { label: string, count: number }[] {
  const out: { label: string, count: number }[] = []
  for (const r of rows) {
    const label = labelOf(r)
    const last = out[out.length - 1]
    if (last && last.label === label) last.count++
    else out.push({ label, count: 1 })
  }
  return out
}
