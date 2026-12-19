import { describe, expect, it } from 'vitest'
import { deleteLoggedWorkout, updateLoggedWorkout, restatedRows, findLoggedWorkout, linkWorkoutToRoutine } from './workout-edit.ts'
import { nextPrescription } from './progression.ts'
import { buildLoggedWorkout, appendLoggedWorkout } from './log-workout.ts'
import { workoutVolume, entryRoutineId } from './history.ts'
import { startTimeOf } from './workout-date.ts'

// Pinned to an evening, local time, so "today" and "now" mean the same thing on every machine.
const NOW = new Date('2026-10-20T19:30:00').getTime()
const TODAY = '2026-10-20'
const at = (d, hhmm = '18:00') => new Date(`${d}T${hhmm}:00`).getTime()
const profile = (over = {}) => ({ unit: 'kg', workouts: [], routines: [], customEx: [], exWeights: {}, deleted: {}, edited: {}, ...over })
const bench = (id, d, w, prs = []) => ({
  id, d, start: at(d), end: at(d, '19:00'), routineIds: [], routineId: null, name: 'Bench', prs,
  entries: [{ id: '0025', sets: [{ w, r: 5, done: true }, { w, r: 5, done: true }], topW: w, target: null }],
  vol: w * 10,
})
const edit = (S, id, changes, opts = {}) => updateLoggedWorkout(S, id, changes, { now: NOW, zone: 'Europe/Zurich', ...opts })

describe('delete_workout: History\'s Delete', () => {
  it('takes the record out and nothing else', () => {
    const S = profile({ workouts: [bench('a', '2026-10-01', 100, ['0025']), bench('b', '2026-10-08', 110, ['0025'])], exWeights: { '0025': { w: 110, d: '2026-10-08' } } })
    const r = deleteLoggedWorkout(S, 'b')
    expect(r.workout.id).toBe('b')
    expect(S.workouts.map(w => w.id)).toEqual(['a'])
    // The app's Delete leaves the badges and the kept weight as they are.
    expect(S.workouts[0].prs).toEqual(['0025'])
    expect(S.exWeights['0025'].w).toBe(110)
  })

  it('an unknown id is a problem with the latest workouts to pick from', () => {
    const S = profile({ workouts: [bench('a', '2026-10-01', 100)] })
    const r = deleteLoggedWorkout(S, 'nope')
    expect(r.problems[0]).toMatchObject({ field: 'workout_id', candidates: [{ id: 'a', date: '2026-10-01', name: 'Bench' }] })
    expect(S.workouts).toHaveLength(1)
  })

  it('a workout from before ids goes by the key the sync gives it', () => {
    const old = bench(undefined, '2026-10-01', 100)
    delete old.id
    const S = profile({ workouts: [old] })
    const key = `2026-10-01|${old.start}`
    expect(findLoggedWorkout(S, key)).toBe(old)
    expect(deleteLoggedWorkout(S, key).workout).toBe(old)
    expect(S.workouts).toEqual([])
  })
})

describe('update_workout: the editor\'s Save', () => {
  it('a name and a cleared note: stamped, nothing else moved', () => {
    const w = { ...bench('a', '2026-10-01', 100), note: 'felt heavy' }
    const S = profile({ workouts: [w] })
    const r = edit(S, 'a', { name: 'Heavy bench', note: '' })
    expect(r.changed).toEqual(['name', 'note'])
    expect(r.workout.name).toBe('Heavy bench')
    expect('note' in r.workout).toBe(false)
    expect(r.workout._ts).toBe(NOW)
    expect(r.workout.entries[0].sets).toEqual(w.entries[0].sets)
    expect(r.workout.vol).toBe(workoutVolume(r.workout))
  })

  it('restated sets: the volume again, badges as the new order says, a kept weight the edit took away lowered', () => {
    const S = profile({
      workouts: [bench('a', '2026-10-01', 100, ['0025']), bench('b', '2026-10-08', 110, ['0025'])],
      exWeights: { '0025': { w: 110, d: '2026-10-08' } },
    })
    // 110 was a typo for 90: b no longer leads, and the kept 110 came from it.
    const r = edit(S, 'b', { replaceSets: [{ exercise: 'bench press', sets: [{ reps: 5, weight: 90 }, { reps: 5, weight: 90 }] }] })
    expect(r.problems).toBeUndefined()
    expect(r.changed).toEqual(['sets'])
    expect(r.workout.entries[0].sets).toEqual([{ w: 90, r: 5, done: true }, { w: 90, r: 5, done: true }])
    expect(r.workout.vol).toBe(900)
    expect(r.workout.prs).toEqual([])
    expect(S.exWeights['0025']).toEqual({ w: 100, d: '2026-10-01' })
    // And the other way: a raised earlier session takes the later one's badge away, never the reverse.
    const T = profile({ workouts: [bench('a', '2026-10-01', 100, ['0025']), bench('b', '2026-10-08', 110, ['0025'])] })
    edit(T, 'a', { replaceSets: [{ exercise: '0025', sets: [{ reps: 5, weight: 120 }, { reps: 5, weight: 120 }] }] })
    expect(T.workouts.map(w => w.prs)).toEqual([['0025'], []])
  })

  it('a set restated at its place keeps its tick time and tag, and says what it stopped being', () => {
    const before = [{ w: 40, r: 10, done: true, phase: 'warmup', at: 1, tag: 'red' }, { w: 100, r: 5, done: true, failure: true, at: 2 }]
    const rows = restatedRows(before, [{ w: 40, r: 10, done: true }, { w: 100, r: 6, done: true }])
    expect(rows).toEqual([{ w: 40, r: 10, done: true, phase: 'work', at: 1, tag: 'red' }, { w: 100, r: 6, done: true, failure: false, at: 2 }])
    // A different count is new rows.
    expect(restatedRows(before, [{ w: 1, r: 1, done: true }])).toEqual([{ w: 1, r: 1, done: true }])
  })

  it('the whole exercise list: one already there keeps its slot, a new one joins the routine, one left out goes', () => {
    const S = profile({ routines: [{ id: 'rp', name: 'Push', ex: [{ id: '0025', sets: 2, reps: 5, weight: 60, mode: 'reps' }, { id: '0426', sets: 2, reps: 10, weight: 20, mode: 'reps' }] }] })
    const logged = buildLoggedWorkout(S, { date: '2026-10-19', routineId: 'rp', exercises: [
      { exercise: '0025', note: 'pinned elbow', sets: [{ reps: 5, weight: 60 }] },
      { exercise: 'dumbbell curl', sets: [{ reps: 10, weight: 10 }] },
    ] }, { now: NOW })
    appendLoggedWorkout(S, logged, { now: NOW })
    const id = S.workouts[0].id
    const planned = S.workouts[0].entries[0].planned
    const r = edit(S, id, { exercises: [
      { exercise: '0025', sets: [{ reps: 5, weight: 62.5 }, { reps: 5, weight: 62.5 }] },
      { exercise: '0426', sets: [{ reps: 10, weight: 20 }] },
    ] })
    expect(r.problems).toBeUndefined()
    const w = S.workouts[0]
    expect(w.entries.map(e => e.id)).toEqual(['0025', '0426'])
    expect(w.entries[0]).toMatchObject({ rid: 'rp', planned, note: 'pinned elbow' })
    expect(w.entries[0].sets.map(s => s.w)).toEqual([62.5, 62.5])
    expect(w.entries[1]).toMatchObject({ rid: 'rp' })
    expect(w.entries[1].planned).toBeTruthy()
    expect(entryRoutineId(w, w.entries[1])).toBe('rp')
    expect(w.routineIds).toEqual(['rp'])
  })

  it('moved to another day and time: filed again in order, its length kept, its zone the new time\'s', () => {
    const S = profile({ workouts: [bench('a', '2026-10-01', 100, ['0025']), bench('b', '2026-10-08', 110, ['0025'])] })
    const r = edit(S, 'b', { date: '2026-09-30', start: '07:15' })
    expect(r.changed).toEqual(['date'])
    expect(S.workouts.map(w => w.id)).toEqual(['b', 'a'])
    const b = S.workouts[0]
    expect(b.d).toBe('2026-09-30')
    expect(startTimeOf(b)).toBe('07:15')
    expect(b.end - b.start).toBe(60 * 60000)
    expect(b.tz).toBe('Europe/Zurich')
    // a no longer leads what came before it (b, 110, is earlier now) and loses its badge.
    expect(S.workouts.map(w => w.prs)).toEqual([['0025'], []])
  })

  it('a duration, kept to the past and a day', () => {
    const S = profile({ workouts: [bench('a', '2026-10-01', 100)] })
    expect(edit(S, 'a', { durationMin: 47 }).changed).toEqual(['duration'])
    expect(S.workouts[0].end - S.workouts[0].start).toBe(47 * 60000)
    expect(edit(S, 'a', { durationMin: 24 * 60 + 1 }).problems[0].field).toBe('durationMin')
    const T = profile({ workouts: [bench('t', TODAY, 100)] })
    T.workouts[0].start = at(TODAY, '19:00')
    expect(edit(T, 't', { durationMin: 60 }).problems[0].problem).toMatch(/later than now/)
  })

  it('refuses the future, nothing to change, and what only the app edits; S untouched on any problem', () => {
    const drop = bench('d', '2026-10-02', 100)
    drop.entries[0].sets[1] = { w: 100, r: 5, done: true, type: 'dropset', drops: [{ w: 80, r: 4 }] }
    const S = profile({ workouts: [bench('a', '2026-10-01', 100), drop], active: { id: 'running', d: TODAY, entries: [] } })
    const before = JSON.stringify(S)
    expect(edit(S, 'a', { date: '2026-10-21' }).problems[0]).toMatchObject({ field: 'date' })
    expect(edit(S, 'a', {}).problems[0]).toMatchObject({ field: 'workout' })
    expect(edit(S, 'a', { name: 'Bench' }).problems[0].problem).toMatch(/already holds/)
    expect(edit(S, 'd', { replaceSets: [{ exercise: '0025', sets: [{ reps: 5, weight: 100 }] }] }).problems[0].problem).toMatch(/drop/)
    expect(edit(S, 'a', { replaceSets: [{ exercise: '0025', sets: [{ seconds: 30 }] }] }).problems[0].problem).toMatch(/reps/)
    expect(edit(S, 'a', { replaceSets: [{ exercise: 'squat', sets: [{ reps: 5 }] }] }).problems[0]).toMatchObject({ field: 'replace_sets[0].exercise' })
    expect(JSON.stringify(S)).toBe(before)
    // A session running on another device is not the editor's to close.
    edit(S, 'a', { name: 'Renamed' })
    expect(S.active).toEqual({ id: 'running', d: TODAY, entries: [] })
  })

  it('an exercise in the workout twice is picked by index', () => {
    const w = bench('a', '2026-10-01', 100)
    w.entries.push({ id: '0025', sets: [{ w: 60, r: 10, done: true }], topW: 60, target: null })
    const S = profile({ workouts: [w] })
    const twice = edit(S, 'a', { replaceSets: [{ exercise: '0025', sets: [{ reps: 12, weight: 60 }] }] })
    expect(twice.problems[0]).toMatchObject({ field: 'replace_sets[0].index' })
    expect(twice.problems[0].candidates.map(c => c.index)).toEqual([0, 1])
    const r = edit(S, 'a', { replaceSets: [{ index: 1, sets: [{ reps: 12, weight: 60 }] }] })
    expect(S.workouts[0].entries[1].sets).toEqual([{ w: 60, r: 12, done: true }])
    expect(S.workouts[0].entries[0].sets[0].w).toBe(100)
    expect(r.changed).toEqual(['sets'])
  })
})

// A workout logged without its routine: the routine counted no session of its own, so its
// progression read the exercise's whole history as another's. Linking it says which routine it was.
describe('a workout filed under its routine after the fact', () => {
  const routine = { id: 'B', name: 'Full Body B', ex: [{ id: '0025', sets: 2, reps: 12, repsMin: 10, weight: 105, inc: 5, prog: 'double' }] }
  const loose = () => ({ ...bench('w1', '2026-10-14', 100), entries: [
    { id: '0025', sets: [{ w: 100, r: 12, done: true }, { w: 100, r: 12, done: true }], target: { id: '0025' }, note: 'felt fine' },
    { id: '0098', sets: [{ w: 20, r: 10, done: true }], target: { id: '0098' } },
  ] })

  it('gives each exercise the routine has its slot, keeps the rest beside it, and the sets as logged', () => {
    const S = profile({ routines: [routine], workouts: [loose()] })
    const r = linkWorkoutToRoutine(S, 'w1', 'B', { now: NOW })
    expect(r.problems).toBeUndefined()
    const w = S.workouts[0]
    expect(w.routineIds).toEqual(['B'])
    expect(w.entries.map(e => entryRoutineId(w, e))).toEqual(['B', 'B'])
    expect(w.entries[0]).toMatchObject({ note: 'felt fine', planned: { sets: 2, reps: 12, repsMin: 10 } })
    expect(w.entries[0].target.reps).toBeGreaterThan(0)
    expect(w.entries[0].sets).toEqual(loose().entries[0].sets)
    expect(w._ts).toBe(NOW)
    // The routine now reads it as its own session.
    const p = nextPrescription(S, routine.ex[0], routine)
    expect(p).toMatchObject({ kind: 'up', weight: 105 })
  })

  it('through update_workout as routine_id, and back to no routine with ""', () => {
    const S = profile({ routines: [routine], workouts: [loose()] })
    const r = edit(S, 'w1', { routineId: 'B' })
    expect(r.changed).toEqual(['routine'])
    expect(S.workouts[0].routineIds).toEqual(['B'])
    const back = edit(S, 'w1', { routineId: '' })
    expect(back.changed).toEqual(['routine'])
    expect(S.workouts[0].routineIds).toEqual([])
    expect(S.workouts[0].entries.some(e => e.rid || e.planned)).toBe(false)
  })

  it('refuses a routine that does not exist, and one it is already a session of', () => {
    const S = profile({ routines: [routine], workouts: [loose()] })
    expect(linkWorkoutToRoutine(S, 'w1', 'nope').problems[0]).toMatchObject({ field: 'routine_id', candidates: [{ id: 'B', name: 'Full Body B' }] })
    linkWorkoutToRoutine(S, 'w1', 'B', { now: NOW })
    expect(linkWorkoutToRoutine(S, 'w1', 'B').problems[0].problem).toContain('already')
  })
})
