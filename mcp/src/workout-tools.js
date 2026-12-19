/* Correcting the history: update_workout and delete_workout, what the app does from a workout in
   History (Change date & time, Change duration, Edit workout, Delete). They save through the openGym
   api like the other write tools (routine-tools.js writePlan: the revision read, a retry on a
   conflict, `expected_revision` for all-or-nothing, dry runs and the hourly limit), with a paired
   session or a scoped token that holds Workouts at "Change directly". The rules are the app's own,
   in frontend/src/lib/workout-edit.ts.

   A deletion is the record taken out of the document. The api records the removal for a writer that
   does not stamp its changes (api/sync-stamps.js), so every device drops it on its next sync and an
   older copy cannot bring it back. */
import { z } from 'zod'
import { isoDate, withCustomsIndexed, opensAtView } from './tools.js'
import { writePlan } from './routine-tools.js'
import { viewOf, exercisesOf, setsOf, setSchema, exerciseSchema } from './write-tools.js'
import { updateLoggedWorkout, deleteLoggedWorkout, EDIT_LIMITS } from '../../frontend/src/lib/workout-edit.ts'
import { MAX_DURATION_MIN } from '../../frontend/src/lib/workout-date.ts'
import { speedUnitOf } from '../../frontend/src/lib/speed.js'

const setsDone = w => (w.entries || []).reduce((n, e) => n + (e.sets || []).length, 0)

export const deleteWorkoutTool = {
  name: 'delete_workout',
  description: [
    'Delete a logged workout from the history, on every device, as History\'s Delete does: its sets, notes and photos go with it, and the routines and next weights stay as they are.',
    'workout_id comes from list_workouts or get_workout. get_workout gives the profile\'s revision; a call with dry_run: true shows the workout that would go and the revision too, without confirm.',
    'Then only after the user said yes to deleting that workout: pass confirm: true and that revision as expected_revision. If the profile changed since, nothing is deleted and you get a conflict to read again.',
  ].join(' '),
  schema: {
    workout_id: z.string().min(1).max(200).describe('The workout\'s id (list_workouts, get_workout).'),
    confirm: z.literal(true).optional().describe('The user agreed to delete this workout. Not needed for a dry run.'),
    expected_revision: z.number().int().min(0).optional().describe('The revision the dry run answered with. Not needed for a dry run.'),
    dry_run: z.boolean().optional().describe('Show what would be deleted and the current revision, without deleting it.'),
  },
  handler: async (p, { env = process.env, fetchImpl } = {}) => {
    const dryRun = p.dry_run === true
    if (!dryRun && p.confirm !== true) return { saved: false, problems: [{ field: 'confirm', problem: 'ask the user first (a dry run shows what would go), then pass confirm: true' }] }
    if (!dryRun && !Number.isInteger(p.expected_revision)) return { saved: false, problems: [{ field: 'expected_revision', problem: 'call with dry_run: true first and pass the revision it answers with' }] }
    return writePlan({
      env, fetchImpl, dryRun, exact: dryRun ? null : p.expected_revision,
      change: S => { const r = deleteLoggedWorkout(S, p.workout_id); return r.problems ? r : { ...r, what: `workout ${r.workout.id ?? p.workout_id} deleted` } },
      view: (S, out) => ({ deleted: { workout_id: out.workout.id ?? p.workout_id, date: out.workout.d, name: out.workout.name || null, exercises: (out.workout.entries || []).length, sets: setsDone(out.workout) } }),
    })
  },
}

const replaceSchema = z.looseObject({
  exercise: z.string().min(1).max(120).optional().describe('The exercise in the workout, by name or id.'),
  index: z.number().int().min(0).max(EDIT_LIMITS.maxExercises * 2).optional().describe('Its place in get_workout\'s entries, from 0: needed when it is in the workout twice.'),
  note: z.string().max(EDIT_LIMITS.maxNote).optional().describe('The exercise\'s note that day; "" clears it. Omit to leave it.'),
  sets: z.array(setSchema).min(1).max(EDIT_LIMITS.maxSets).describe('Every set it now has, as log_workout takes them.'),
})

export const updateWorkoutTool = {
  name: 'update_workout',
  description: [
    'Correct a logged workout (workout_id from list_workouts or get_workout), as the app does from History: move it to another date or start time (it keeps its length), change how long it took, rename it, change or clear its note (note: ""), and restate its sets.',
    'replace_sets restates only the exercises it names, every set of each, in the same shape as log_workout (reps or seconds, weight, warmup, failure, rir or rpe, cardio minutes and speed, left and right for a per-side exercise); the others stay as they are.',
    'exercises is the whole new exercise list in order, as in log_workout: one already in the workout keeps its place in the routine and its note, a new one is added (in a routine\'s session, as the routine adds it), one left out is removed.',
    'routine_id files it as a session of that routine after the fact (History\'s "Session of"), e.g. a workout logged without one (list_workouts: routine_match name_only): each exercise the routine holds takes its slot there, so the routine\'s progression reads it as its own; the sets stay as logged. null or "" makes it no routine\'s. The answer, dry run included, has `routine_opens_at`: the routine\'s next session as the app will now open it (per exercise opens_at, overridden_by_policy and the reason), so you can show the next weights the link gives.',
    'The volume, PR badges and next weights are worked out again as the app does after an edit; the planned day it ticks off and the rotation follow the link, as they are read from it.',
    'Read the workout with get_workout first, call with dry_run: true and show the user the result, and save once they agree; pass expected_revision (from the dry run) to save only if nothing changed since.',
    'Drop sets, rest-pause, cluster and distance sets are corrected in the app.',
  ].join(' '),
  schema: {
    workout_id: z.string().min(1).max(200).describe('The workout\'s id (list_workouts, get_workout).'),
    date: isoDate().optional().describe('YYYY-MM-DD it was really done; not in the future. Keeps its start time unless start is given.'),
    start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM, 24 h').optional().describe('The start time it really had, HH:MM.'),
    duration_min: z.number().min(1).max(MAX_DURATION_MIN).optional().describe('How long it really took, in minutes. The start stays.'),
    name: z.string().min(1).max(EDIT_LIMITS.maxName).optional().describe('A new name for the session.'),
    note: z.string().max(EDIT_LIMITS.maxNote).optional().describe('The note on the whole session; "" clears it.'),
    routine_id: z.string().max(120).nullable().optional().describe('The routine it was a session of (list_routines), filed under it after the fact; null or "" for none.'),
    unit: z.enum(['kg', 'lb']).optional().describe('The unit the weights are given in; defaults to the profile\'s.'),
    speed_unit: z.enum(['kmh', 'mph']).optional().describe('The unit cardio speeds and distances are given in; defaults to the profile\'s.'),
    replace_sets: z.array(replaceSchema).min(1).max(EDIT_LIMITS.maxExercises).optional().describe('Exercises whose sets are restated, every set of each; the others stay as they are.'),
    exercises: z.array(exerciseSchema).min(1).max(EDIT_LIMITS.maxExercises).optional().describe('The whole new exercise list in order, as in log_workout: one left out is removed.'),
    expected_revision: z.number().int().min(0).optional().describe('Save only over this revision (from get_workout or a dry run); a conflict to read again otherwise.'),
    dry_run: z.boolean().optional().describe('Show the workout as it would be, without saving.'),
  },
  handler: async (p, { env = process.env, fetchImpl } = {}) => {
    // What a weight without its own unit is in, and what each dumbbell weight means, as the profile
    // was when first read: a retry after another device changed either reads the same numbers the same way.
    let unit = null, meanings = null
    const changes = {
      date: p.date, start: p.start, durationMin: p.duration_min, name: p.name, note: p.note, unit: p.unit, speedUnit: p.speed_unit,
      // null unlinks, as "" does; left out, the link stays.
      routineId: p.routine_id === null ? '' : p.routine_id,
      ...(p.exercises != null ? { exercises: exercisesOf(p.exercises) } : {}),
      ...(p.replace_sets != null ? { replaceSets: p.replace_sets.map(x => ({ exercise: x.exercise, index: x.index, note: x.note, sets: setsOf(x.sets) })) } : {}),
    }
    return writePlan({
      env, fetchImpl, dryRun: p.dry_run === true, exact: p.expected_revision ?? null,
      change: S => withCustomsIndexed(S, () => {
        unit = unit || (S.unit === 'lb' ? 'lb' : 'kg')
        const r = updateLoggedWorkout(S, p.workout_id, changes, { unit, meanings })
        if (r.problems) return r
        meanings = meanings || Object.fromEntries(r.resolved.map(x => [x.id, x.weightMeans || 'as']))
        return { ...r, what: `workout ${r.workout.id} changed (${r.changed.join(', ')})` }
      }),
      view: (S, out) => ({
        changed: out.changed,
        workout: viewOf(out.workout, S, { resolved: out.resolved, customEx: out.customEx }, p.speed_unit || speedUnitOf(S)),
        // Linked: what the routine's next session opens at now that it reads this workout as its own.
        ...(out.changed.includes('routine') ? { routine_opens_at: linkedOpenings(S, out.workout) } : {}),
      }),
    })
  },
}

// The next opening of each routine the workout is now filed under, as get_routine shows it, today.
function linkedOpenings(S, w) {
  const now = new Date()
  const iso = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0')
  const ids = Array.isArray(w?.routineIds) ? w.routineIds : []
  return ids.map(id => (S.routines || []).find(r => r && r.id === id)).filter(Boolean)
    .map(r => ({ routine_id: r.id, routine_name: r.name, opens_on: iso, exercises: opensAtView(S, r, iso) }))
}

export const WORKOUT_TOOLS = [updateWorkoutTool, deleteWorkoutTool]
