// Correcting or deleting a workout already in the history from a description, for the MCP server's
// update_workout and delete_workout. Kept here, pure and beside its test, because it rewrites what
// the history holds, and it does that with the app's own edits rather than rules of its own:
//
//   - delete: History's Delete (sheets.jsx deleteWorkout): the record taken out of S.workouts,
//     nothing else. The sync records the removal (stampDeletions in the app; api/sync-stamps.js for
//     a writer like the MCP server, which does not stamp), so other devices drop it too.
//   - name, note, an exercise's sets or the exercise list: the workout editor (session-edit.js),
//     opened on the record, changed, and saved: the volume and the badges worked out again, a kept
//     working weight this session set lowered when the edit took it away, the record stamped.
//   - duration: the detail sheet's Change duration (workout-date.ts setWorkoutDuration).
//   - date and start: its Change date & time (moveWorkout): filed again in date order, the length
//     kept, the badges of what it trained rebuilt.
//
// The sets come from the same description log_workout reads (log-workout.ts describeEntries).
import { editCompletedSession, saveWorkoutEdit } from './session-edit.js'
import { sameWorkout, legacySyncKey, moveWorkout, setWorkoutDuration, startTimeOf, durationMinOf, endsInFuture, MAX_DURATION_MIN } from './workout-date.ts'
import { describeEntries, resolveExercise, routineSessionEntries, LOG_LIMITS } from './log-workout.ts'
import type { CustomExercise, DescribedEntries, LoggedExerciseInput, LoggedSetInput, LogProblem, LogProfile, ResolvedExercise } from './log-workout.ts'
import { modeOf, isPerSide, NOTE_MAX } from './history.ts'
import { isDropSet, isRestPauseSet, isSideSet } from './workout-model.ts'
import { canonicalExId, EXIDX } from './exercises.ts'
import { mergedInto } from './exercise-merge.js'
import { deviceZone } from './finish-workout.ts'
import { exerciseMuscleSnapshot } from './muscles.ts'
import { stampWorkout } from './sync-merge.ts'
import type { Entry, ISODate, SetRow, Workout } from '../types/model.ts'

/** One exercise's sets restated (update_workout's replace_sets): which one, by name or id, or by
 *  its place in the workout (get_workout's entries, from 0) when it is in there twice. */
export interface ReplaceSetsInput {
  exercise?: unknown
  index?: unknown
  note?: unknown
  sets: LoggedSetInput[]
}

/** What update_workout changes; anything not given stays as it is. */
export interface WorkoutChanges {
  date?: unknown
  start?: unknown
  durationMin?: unknown
  name?: unknown
  note?: unknown
  unit?: unknown
  speedUnit?: unknown
  /** The whole exercise list, in order: one already in the workout keeps its place in a routine and its note. */
  exercises?: LoggedExerciseInput[]
  /** Only these exercises' sets; the rest of the workout as it is. */
  replaceSets?: ReplaceSetsInput[]
  /** The routine it was a session of (linkWorkoutToRoutine); '' for none. */
  routineId?: unknown
}

export interface WorkoutEditResult {
  workout: Workout
  /** What changed, in the order it was applied: 'routine', 'sets', 'name', 'note', 'duration', 'date'. */
  changed: string[]
  customEx: CustomExercise[]
  resolved: ResolvedExercise[]
  problems?: undefined
}

const ISO = /^\d{4}-\d{2}-\d{2}$/
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/
const localIso = (t: number | Date): ISODate => {
  const d = new Date(t)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}
const keyOf = (w: Workout): string => (w.id != null ? w.id : legacySyncKey(w))
const list = <T>(v: T[] | null | undefined): T[] => (Array.isArray(v) ? v : [])
const norm = (S: LogProfile, id: unknown): string => mergedInto(S, canonicalExId(String(id))) as string
const nameOf = (S: LogProfile, id: string): string => (S.customEx || []).find(c => c?.id === id)?.n || (EXIDX as Record<string, { n?: string } | undefined>)[id]?.n || id

/** The logged workout `ref` names: its id, or the day|start key of a workout from before ids. */
export function findLoggedWorkout(S: LogProfile, ref: unknown): Workout | null {
  if (typeof ref !== 'string' || !ref) return null
  return list(S.workouts).find(w => w && sameWorkout(w, { id: ref })) || null
}

const notFound = (S: LogProfile): LogProblem => ({
  field: 'workout_id',
  problem: 'no workout with this id; list_workouts has them',
  // The latest few, so the assistant can ask "this one?" instead of guessing.
  candidates: list(S.workouts).slice(-5).reverse().map(w => ({ id: keyOf(w), date: w.d, name: w.name || '' })),
})

/**
 * History's Delete: the workout taken out of `S.workouts` (mutated), and nothing else, as the app
 * does it. → { workout } (the record removed) or { problems }.
 */
export function deleteLoggedWorkout(S: LogProfile, ref: unknown): { workout: Workout; problems?: undefined } | { problems: LogProblem[]; workout?: undefined } {
  const current = findLoggedWorkout(S, ref)
  if (!current) return { problems: [notFound(S)] }
  S.workouts = list(S.workouts).filter(w => !sameWorkout(w, current))
  return { workout: current }
}

// The row keys a restated set says for itself. Anything else a set at the same place had (when it
// was ticked, its heart rate, its colour tag, its note, its form video) stays with it, as editing
// the numbers of a set in the app leaves them.
const RESTATED = new Set(['w', 'r', 'sec', 'min', 'speed', 'km', 'dist', 'incline', 'phase', 'warmup', 'failure', 'rir', 'rpe',
  'sides', 'side', 'done', 'type', 'drops', 'clusters', 'cluster', 'act', 'planSec', 'weightOrigin'])

/**
 * The sets an exercise takes when it is restated: the new rows, each keeping what the row at its
 * place had beyond the numbers, when there are as many as before. What a row stops being (a
 * warm-up, a set to failure, an incline) is written as its off value rather than left out: the
 * server puts back a key an older writer leaves out (api/sync-stamps.js keepKeys), and these three
 * are not among those it lets one drop. With a different count, the rows are new.
 */
export function restatedRows(before: SetRow[] | null | undefined, rows: SetRow[]): SetRow[] {
  const old = list(before)
  if (old.length !== rows.length) return rows
  return rows.map((row, i) => {
    const was = old[i] || {}
    const out: SetRow = { ...row }
    for (const [k, v] of Object.entries(was)) if (!(k in out) && !RESTATED.has(k)) out[k] = v
    if (was.phase != null && out.phase == null) out.phase = 'work'
    if (was.failure === true && out.failure == null) out.failure = false
    if (was.incline != null && out.incline == null) out.incline = 0
    // A vest a cardio row no longer carries (lib/carried-load.ts): 0, for the same reason.
    if (was.w != null && out.w == null) out.w = 0
    return out
  })
}

// Sets the description cannot say (a drop set, rest-pause or a cluster, a carry's distance): an
// exercise holding them is corrected in the app, rather than flattened into plain sets here.
function unsayable(e: Entry): string | null {
  const shaped = (s: SetRow) => isDropSet(s) || isRestPauseSet(s) || (isSideSet(s) && [s.sides.L, s.sides.R].some(x => isDropSet(x) || isRestPauseSet(x)))
  if (modeOf({ ...(e.target || {}), id: e.id }) === 'distance') return 'is logged as a distance, which only the app edits'
  if (list(e.sets).some(shaped)) return 'has drop, rest-pause or cluster sets, which only the app edits'
  return null
}

// A described exercise held against the entry it restates: the same kind of sets, per side where
// the entry is. Done per side where it was not, the entry's settings say per side from now on.
function fits(e: Entry, r: ResolvedExercise): string | null {
  const mode = modeOf({ ...(e.target || {}), id: e.id })
  if (mode !== r.mode) return `this exercise was logged as ${({ reps: 'reps', time: 'seconds', cardio: 'minutes' } as Record<string, string>)[mode] || mode}: give its sets that way`
  if (isPerSide(e.target) && !r.perSide) return 'this exercise is logged per side: give left and right for every set'
  return null
}

// A described exercise read back as the entry it restated: that entry's id, and what a dumbbell
// weight means there (its target's own stamp, which the restated sets keep).
function asKept(r: ResolvedExercise, e: Entry): ResolvedExercise {
  const meant = (e.target as { dbLoad?: unknown } | null)?.dbLoad
  const out: ResolvedExercise = { ...r, id: e.id }
  if (meant === 'each' || meant === 'total') out.weightMeans = meant
  else delete out.weightMeans
  return out
}

const at = (field: string, from: string, to: string): string => (field.startsWith(from) ? to + field.slice(from.length) : field)

// An exercise's note as given: undefined leaves it, '' clears it (and its pin), text sets it.
function withNote(e: Entry, note: unknown): Entry {
  if (note === undefined || note === null) return e
  const text = String(note).trim().slice(0, NOTE_MAX)
  const out = { ...e }
  if (text) out.note = text
  else { delete out.note; delete out.notePin }
  return out
}

/**
 * Files a logged workout as a session of routine `rid` after the fact (S mutated), as if it had been
 * started from it, or as no routine's with `rid` ''. History's "Session of" and update_workout's
 * routine_id. Every exercise the routine holds takes its slot there, with the target and plan the
 * routine would have opened it at that day, so the routine's progression reads it as its own; the
 * others stay in it beside them, as a routine's session holds an exercise added to it. The sets,
 * notes and everything else logged stay as they are. A workout logged without its routine counted
 * for the exercise's whole history but not for the routine, so the routine took its first session
 * for a first time: this is how to say which routine it was.
 * → { workout } or { problems }.
 */
export function linkWorkoutToRoutine(S: LogProfile, ref: unknown, rid: unknown, { now = Date.now() }: { now?: number } = {}): { workout: Workout; problems?: undefined } | { problems: LogProblem[]; workout?: undefined } {
  const current = findLoggedWorkout(S, ref)
  if (!current) return { problems: [notFound(S)] }
  const key = keyOf(current)
  const entries = list(current.entries).filter((e): e is Entry => !!e)
  let next: Workout
  if (rid === '' || rid === null) {
    if (!list(current.routineIds).length && !entries.some(e => e.rid)) return { problems: [{ field: 'routine_id', problem: 'the workout is not a session of any routine already' }] }
    // Freestyle: no routine, and no slot of one on its exercises. Each keeps what it was built with.
    next = { ...current, routineIds: [], entries: entries.map(e => { const { rid: _r, planned: _p, sg: _g, ...rest } = e; return rest as Entry }) }
  } else {
    const routine = list(S.routines).find(r => r?.id === rid)
    if (!routine) return { problems: [{ field: 'routine_id', problem: 'no routine with this id', candidates: list(S.routines).filter(Boolean).map(r => ({ id: r.id, name: r.name || '' })) }] }
    if (list(current.routineIds).length === 1 && current.routineIds![0] === rid && entries.every(e => !e.rid || e.rid === rid)) return { problems: [{ field: 'routine_id', problem: `it is already a session of ${routine.name || 'this routine'}` }] }
    // The workout as a description of itself: its own exercises and sets, read the way it was logged.
    const described: DescribedEntries = {
      entries: entries.map(e => ({ id: e.id, sets: e.sets, target: { ...(isPerSide(e.target) ? { side: true } : {}) } as Entry['target'] })),
      customEx: [],
      resolved: entries.map(e => ({ input: e.id, id: e.id, name: nameOf(S, e.id), mode: modeOf({ ...(e.target || {}), id: e.id }), ...(isPerSide(e.target) ? { perSide: true as const } : {}) })),
    }
    // What a dumbbell weight meant in it stays what it means.
    const meanings = Object.fromEntries(entries.map(e => [e.id, String((e.target as { dbLoad?: unknown } | null)?.dbLoad || 'as')]))
    const made = routineSessionEntries(S, String(rid), described, { d: current.d, start: Number(current.start) || 0, replaceId: key, meanings })
    if (made.problems) return { problems: made.problems.map(p => ({ ...p, field: p.field.replace(/^exercises\[(\d+)\]/, (_, j) => `entries[${j}] (${nameOf(S, entries[Number(j)]!.id)})`) })) }
    next = {
      ...current,
      routineIds: [String(rid)],
      // The slot's target, plan and routine on the entry; its sets and the rest as logged.
      entries: entries.map((e, i) => {
        const m = made.entries[i]!
        const { rid: _r, planned: _p, sg: _g, noProg: _n, ...rest } = e
        return { ...rest, target: m.target, ...(m.planned ? { planned: m.planned } : {}), rid: m.rid, ...(m.sg != null ? { sg: m.sg } : {}), ...(m.noProg === true || e.noProg === true ? { noProg: true } : {}) } as Entry
      }),
    }
  }
  const stamped = stampWorkout(next, now)
  S.workouts = list(S.workouts).map(w => (sameWorkout(w, current) ? stamped : w))
  S._ts = Math.max(now, (Number(S._ts) || 0) + 1)
  return { workout: stamped }
}

/**
 * update_workout: the workout `ref` names, changed as `changes` say, in `S` (mutated only when it
 * all works). `unit` and `meanings` are log_workout's (buildLoggedWorkout): what a weight without
 * its own unit is in, and what each dumbbell weight means, fixed by the caller across attempts.
 * `zone`: the time zone a new start time was given in (the app's moveWorkout stamps the device's).
 *
 * → { workout, changed, customEx, resolved } or { problems }, every problem at once. A change to
 * exactly what the workout already holds is a problem too: there is nothing to save.
 */
export function updateLoggedWorkout(S: LogProfile, ref: unknown, changes: WorkoutChanges | null | undefined, { now = Date.now(), unit, meanings = null, zone = deviceZone() }: { now?: number; unit?: unknown; meanings?: Record<string, string> | null; zone?: string | null } = {}): WorkoutEditResult | { problems: LogProblem[] } {
  const current = findLoggedWorkout(S, ref)
  if (!current) return { problems: [notFound(S)] }
  const c = changes || {}
  const problems: LogProblem[] = []
  const today = localIso(now)
  if (c.date != null && (typeof c.date !== 'string' || !ISO.test(c.date) || localIso(new Date(c.date + 'T12:00:00')) !== c.date)) problems.push({ field: 'date', problem: 'must be a real YYYY-MM-DD date' })
  else if (typeof c.date === 'string' && c.date > today) problems.push({ field: 'date', problem: 'is in the future' })
  if (c.start != null && !HHMM.test(String(c.start))) problems.push({ field: 'start', problem: 'must be HH:MM (24 h)' })
  const minutes = c.durationMin == null ? null : Math.round(Number(c.durationMin))
  if (minutes != null && !(minutes >= 1 && minutes <= MAX_DURATION_MIN)) problems.push({ field: 'durationMin', problem: `must be 1–${MAX_DURATION_MIN} minutes` })
  const name = c.name == null ? null : String(c.name).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80)
  if (name === '') problems.push({ field: 'name', problem: 'a workout keeps a name' })
  const note = c.note == null ? null : String(c.note).trim().slice(0, NOTE_MAX)
  if (c.exercises != null && c.replaceSets != null) problems.push({ field: 'exercises', problem: 'pass the whole exercise list (exercises) or the sets of some (replace_sets), not both' })
  const anything = c.date != null || c.start != null || minutes != null || name != null || note != null || c.exercises != null || c.replaceSets != null || c.routineId != null
  if (!anything) problems.push({ field: 'workout', problem: 'nothing to change: pass date, start, duration, name, note, routine_id, exercises or replace_sets' })
  if (problems.length) return { problems }

  const key = keyOf(current)
  const changed: string[] = []
  const customEx: CustomExercise[] = []
  const resolved: ResolvedExercise[] = []
  // The editor works on a copy of what it changes, so a problem found halfway leaves S as it was,
  // and a session running on another device (S.active) is not the editor's to close.
  const work: LogProfile = { ...S, active: null, workouts: [...list(S.workouts)], ...(S.exWeights ? { exWeights: { ...S.exWeights } } : {}) }
  // The routine first, so exercises added below take the routine's slots as in its session.
  if (c.routineId != null) {
    const linked = linkWorkoutToRoutine(work, key, c.routineId, { now })
    if (linked.problems) return { problems: linked.problems }
    changed.push('routine')
  }
  const edits = name != null || note != null || c.exercises != null || c.replaceSets != null
  if (edits) {
    const active = editCompletedSession(work, key) as Workout & { noProg?: boolean; customName?: boolean; entries: Entry[] }
    const described = (exercises: LoggedExerciseInput[]) => describeEntries(S, { unit: c.unit as string | null | undefined, speedUnit: c.speedUnit as string | null | undefined, exercises }, { unit, meanings })
    if (c.replaceSets != null) {
      const items = Array.isArray(c.replaceSets) ? c.replaceSets : []
      if (!items.length) problems.push({ field: 'replace_sets', problem: 'at least one exercise' })
      const seen = new Set<number>()
      items.forEach((item, i) => {
        const where = `replace_sets[${i}]`
        let k = -1
        if (item?.index != null) {
          k = Number(item.index)
          if (!Number.isInteger(k) || k < 0 || k >= active.entries.length) { problems.push({ field: where + '.index', problem: `0 to ${active.entries.length - 1}, the exercise's place in get_workout's entries` }); return }
          if (item.exercise != null) {
            const hit = resolveExercise(S, item.exercise)
            if (!hit.id || norm(S, hit.id) !== norm(S, active.entries[k]!.id)) { problems.push({ field: where + '.exercise', problem: `the exercise at index ${k} is ${nameOf(S, active.entries[k]!.id)}` }); return }
          }
        } else {
          const hit = resolveExercise(S, item?.exercise)
          const here = active.entries.map((e, j) => ({ e, j }))
          const of = hit.id ? here.filter(({ e }) => norm(S, e.id) === norm(S, hit.id)) : []
          const choices = here.map(({ e, j }) => ({ index: j, id: e.id, name: nameOf(S, e.id) }))
          if (!of.length) { problems.push({ field: where + '.exercise', problem: hit.problem && !hit.id ? hit.problem : 'not in this workout; pass one of its exercises', candidates: choices }); return }
          if (of.length > 1) { problems.push({ field: where + '.index', problem: 'this exercise is in the workout more than once: pass index', candidates: choices.filter(x => of.some(o => o.j === x.index)) }); return }
          k = of[0]!.j
        }
        if (seen.has(k)) { problems.push({ field: where, problem: 'the same exercise twice in replace_sets' }); return }
        seen.add(k)
        const entry = active.entries[k]!
        const cannot = unsayable(entry)
        if (cannot) { problems.push({ field: where, problem: `${nameOf(S, entry.id)} ${cannot}` }); return }
        const d = described([{ exercise: entry.id, sets: item.sets }])
        if (d.problems.length) { problems.push(...d.problems.map(p => ({ ...p, field: at(p.field, 'exercises[0]', where) }))); return }
        const misfit = fits(entry, d.resolved[0]!)
        if (misfit) { problems.push({ field: where + '.sets', problem: misfit }); return }
        const sided = d.resolved[0]!.perSide === true && !isPerSide(entry.target)
        active.entries[k] = withNote({ ...entry, sets: restatedRows(entry.sets, d.entries[0]!.sets), ...(sided ? { target: { ...(entry.target || {}), side: true } } : {}) }, item.note)
        resolved.push(asKept({ ...d.resolved[0]!, input: item.exercise ?? undefined }, entry))
      })
    }
    if (c.exercises != null) {
      const d = described(Array.isArray(c.exercises) ? c.exercises : [])
      problems.push(...d.problems)
      if (!d.problems.length) {
        const used = new Set<number>()
        const kept: (Entry | null)[] = d.entries.map((e, i) => {
          const k = active.entries.findIndex((x, j) => !used.has(j) && norm(S, x.id) === norm(S, e.id))
          if (k < 0) return null
          used.add(k)
          const entry = active.entries[k]!
          const cannot = unsayable(entry)
          if (cannot) { problems.push({ field: `exercises[${i}]`, problem: `${nameOf(S, entry.id)} ${cannot}` }); return entry }
          const misfit = fits(entry, d.resolved[i]!)
          if (misfit) { problems.push({ field: `exercises[${i}].sets`, problem: misfit }); return entry }
          const sided = d.resolved[i]!.perSide === true && !isPerSide(entry.target)
          return withNote({ ...entry, sets: restatedRows(entry.sets, e.sets), ...(sided ? { target: { ...(entry.target || {}), side: true } } : {}) }, c.exercises![i]?.note)
        })
        // New to the workout. In a routine's session, as log_workout files them: a slot of the
        // routine nobody had done yet, else added beside them with its rid (as the editor's Add
        // does); freestyle, as a freestyle session has them.
        const fresh = d.entries.map((_, i) => i).filter(i => !kept[i])
        const rid = list(work.workouts!.find(w => sameWorkout(w, current))?.routineIds).find(id => list(S.routines).some(r => r?.id === id && list(r.ex).length))
        let added: Entry[] = fresh.map(i => d.entries[i]!)
        if (fresh.length && rid) {
          const subset: DescribedEntries = { entries: added, customEx: d.customEx, resolved: fresh.map(i => d.resolved[i]!) }
          const made = routineSessionEntries(S, rid, subset, { d: current.d, start: Number(current.start) || 0, replaceId: key, meanings, taken: kept.filter((e): e is Entry => !!e) })
          if (made.problems) problems.push(...made.problems.map(p => ({ ...p, field: p.field.replace(/^exercises\[(\d+)\]/, (_, j) => `exercises[${fresh[Number(j)]}]`) })))
          else added = made.entries
        }
        // A session kept out of progression as a whole keeps a new exercise out too (joinSessionNoProg).
        if (active.noProg === true) added = added.map(e => ({ ...e, noProg: true }))
        // One of the user's own exercises carries its muscles, as Finish writes them for it.
        const customs = [...list(S.customEx), ...d.customEx]
        added = added.map(e => {
          const own = customs.find(x => x?.id === e.id)
          return own && !e.muscleSnapshot ? { ...e, muscleSnapshot: exerciseMuscleSnapshot(own) } : e
        })
        const entries = kept.map((e, i) => e || added[fresh.indexOf(i)]!)
        active.entries = entries
        customEx.push(...d.customEx.filter(x => entries.some(e => e.id === x.id)))
        resolved.push(...d.resolved.map((r, i) => (kept[i] ? asKept(r, kept[i]!) : r)))
      }
    }
    if (name != null) { active.name = name; active.customName = true }
    if (note != null) active.note = note
    if (problems.length) return { problems }
    const before = work.workouts!.find(w => sameWorkout(w, current))
    const saved = saveWorkoutEdit(work, now) as Workout
    if (saved !== before) {
      if (c.exercises != null || c.replaceSets != null) changed.push('sets')
      if (name != null && name !== (current.name || '')) changed.push('name')
      if (note != null && note !== (current.note || '').trim()) changed.push('note')
    }
  }
  const ref2 = { id: key }
  if (minutes != null) {
    const w = work.workouts!.find(x => sameWorkout(x, ref2))!
    if (Number(w.start) + minutes * 60000 > now) problems.push({ field: 'durationMin', problem: 'the session would end later than now' })
    else {
      const next = setWorkoutDuration(work.workouts, ref2, minutes, now)
      if (next) { work.workouts = next; changed.push('duration') }
    }
  }
  if (c.date != null || c.start != null) {
    const w = work.workouts!.find(x => sameWorkout(x, ref2))!
    const iso = (c.date as string | undefined) ?? w.d
    const time = c.start != null ? String(c.start) : startTimeOf(w)
    if (iso !== w.d || time !== startTimeOf(w)) {
      // It keeps its length, so the end it would have is what has to be in the past (WorkoutDateEdit).
      if (endsInFuture(iso, time, durationMinOf(w), now)) problems.push({ field: c.start != null ? 'start' : 'date', problem: 'the session would still be going on now: give an earlier start' })
      else {
        const next = moveWorkout(work.workouts, ref2, iso, time, now, zone)
        if (next) { work.workouts = next; changed.push('date') }
      }
    }
  }
  if (problems.length) return { problems }
  if (!changed.length) return { problems: [{ field: 'workout', problem: 'the workout already holds exactly this; nothing to change' }] }

  S.workouts = work.workouts
  if (work.exWeights) S.exWeights = work.exWeights
  if (customEx.length) {
    const have = new Set(list(S.customEx).map(x => x?.id))
    S.customEx = [...list(S.customEx), ...customEx.filter(x => !have.has(x.id))]
  }
  // What a device's own save stamps (useStore persist), as log_workout's save does.
  S._ts = Math.max(now, (Number(S._ts) || 0) + 1)
  return { workout: S.workouts!.find(w => sameWorkout(w, ref2))!, changed, customEx, resolved }
}

/** update_workout's bounds: as many sets and exercises as log_workout takes, notes and names as long as the app keeps them. */
export const EDIT_LIMITS = { maxSets: LOG_LIMITS.maxSets, maxExercises: LOG_LIMITS.maxExercises, maxNote: NOTE_MAX, maxName: 80 }
