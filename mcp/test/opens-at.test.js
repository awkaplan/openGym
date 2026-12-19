// What the app will actually open with, on every read and write (opens_at), and the pieces that
// decide it: a workout filed under its routine, a routine kept out of progression, rest-pause to a
// total, and the routine's Set type on a date's own numbers.
import { describe, test, expect, beforeEach } from 'vitest'
import { planDayTool, updateRoutineTool } from '../src/routine-tools.js'
import { updateWorkoutTool } from '../src/workout-tools.js'
import { logWorkout, _resetWriteWindow } from '../src/write-tools.js'
import { _seedStateForTests } from '../src/state.js'
import { TOOLS } from '../src/tools.js'

const TOKEN = 'ogt_' + 'a'.repeat(43)
function stubApi(doc) {
  const s = { doc: structuredClone(doc), rev: 1, puts: [] }
  const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
  const fetchImpl = async (url, opts = {}) => {
    const path = new URL(url).pathname.replace('/api/token/', '/api/')
    if (path === '/api/me') return json(200, { user: { id: 'test-uid', name: 'Test' }, token: { id: 't1', name: 'Claude', scopes: { plans: 'write', workouts: 'write' } } })
    if (path === '/api/data' && (!opts.method || opts.method === 'GET')) return json(200, { state: s.doc, rev: s.rev })
    if (path === '/api/data' && opts.method === 'PUT') {
      const body = JSON.parse(opts.body)
      if (body.baseRev !== s.rev) return json(409, { state: s.doc, rev: s.rev })
      s.puts.push(body)
      s.doc = body.state
      s.rev++
      return json(200, { ok: true, rev: s.rev })
    }
    return json(404, { error: 'not found' })
  }
  return { s, env: { OPENGYM_URL: 'http://127.0.0.1:3000', OPENGYM_TOKEN: TOKEN }, fetchImpl }
}
const tool = name => TOOLS.find(x => x.name === name)

const localIso = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
const TODAY = localIso(new Date())
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return localIso(d) }

// Full Body B as the user has it: the row stored at 188, and the last session (12/12/12 at 183)
// logged from outside without its routine.
const ROW = '0027', LAT = '0334'
const routineB = () => ({ id: 'fb', name: 'Full Body B', ex: [
  { id: ROW, mode: 'reps', sets: 3, reps: 12, repsMin: 10, weight: 188, inc: 5, prog: 'double' },
  { id: LAT, mode: 'reps', sets: 3, reps: 15, repsMin: 10, weight: 35, prog: 'double', intensifier: { type: 'restpause', totalReps: 15, restSec: 15, on: 'last' } },
] })
const loose = (reps = [12, 12, 12], w = 183) => ({
  id: 'w14', d: daysAgo(2), start: Date.now() - 2 * 86400000, end: Date.now() - 2 * 86400000 + 3600000, name: 'Full Body B', routineIds: [],
  entries: [{ id: ROW, target: { id: ROW }, sets: reps.map(r => ({ w, r, done: true })) }],
})
const profile = over => ({ unit: 'lb', workouts: [loose()], routines: [routineB()], week: {}, ...over })

describe('opens_at on the reads', () => {
  test('get_routine says what each exercise opens at, and flags where the app overrides what is stored', () => {
    _seedStateForTests(profile({ workouts: [loose([12, 11, 10])] }))
    const r = tool('get_routine').handler({ routine_id: 'fb' })
    expect(r.opens_on).toBe(TODAY)
    const row = r.exercises[0]
    expect(row.weight).toBe(188)
    expect(row.opens_at).toMatchObject({ weight: 183, reps: 11 })
    expect(row.opens_at.sets).toHaveLength(3)
    expect(row.overridden_by_policy).toBe(true)
    expect(row.opens_changed).toContain('weight')
    expect(row.opens_reason).toBe('Same weight, aim for 11 reps this time.')
    expect(r.overridden_by_policy_count).toBeGreaterThanOrEqual(1)
  })

  test('a clean 12/12/12 logged without the routine moves it up, and the stored 188 is what opens', () => {
    _seedStateForTests(profile())
    const row = tool('get_routine').handler({ routine_id: 'fb' }).exercises[0]
    expect(row.opens_at).toMatchObject({ weight: 188, reps: 10 })
    // Up from 183 lands on the stored weight; the reps go back to the bottom of the range.
    expect(row.opens_changed).toEqual(['reps'])
  })

  test('get_week_plan carries a line per exercise for each date from today', () => {
    _seedStateForTests(profile({ week: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(d => [d, ['fb']])) }))
    const w = tool('get_week_plan').handler({})
    const day = w.days[0]
    expect(day.opens_at[0]).toMatchObject({ routine_id: 'fb', routine_name: 'Full Body B' })
    expect(typeof day.opens_at[0].exercises[0].opens_at).toBe('string')
    expect(day.opens_at[0].exercises[0].opens_at).toContain('188')
  })

  test('preview_session no longer flags a pyramid\'s own per-set weights as changed', () => {
    const curl = { id: '0313', mode: 'reps', sets: 3, reps: 12, weight: 0, prog: 'off', pyramid: [12, 15, 15], pyramidWeight: [40, 35, 35] }
    _seedStateForTests(profile({ routines: [{ id: 'fb', name: 'B', ex: [curl] }] }))
    const p = tool('preview_session').handler({ routine_id: 'fb' })
    expect(p.exercises[0].differs_from_plan).toBe(false)
    expect(p.overridden_count).toBe(0)
  })
})

describe('the writes answer with what will open', () => {
  beforeEach(() => _resetWriteWindow())

  test('update_routine\'s dry run shows opens_at after the change, not only what was sent', async () => {
    const { s, env, fetchImpl } = stubApi(profile({ workouts: [loose([12, 11, 10])] }))
    const res = await updateRoutineTool.handler({ routine_id: 'fb', exercises: [{ exercise: ROW, weight: 190 }, { exercise: LAT }], dry_run: true }, { env, fetchImpl })
    const row = res.would_save.routine.exercises[0]
    expect(row.weight).toBe(190)
    // The stored 190 is not what opens: the last session (short of the top) holds at 183, and the
    // answer says so instead of echoing the 190 back.
    expect(row.opens_at.weight).toBe(183)
    expect(row.overridden_by_policy).toBe(true)
    expect(row.opens_changed).toContain('weight')
    expect(s.puts).toHaveLength(0)
  })

  test('rest-pause to a total: written as to_total, read back so, and the bursts fill up to it', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const res = await updateRoutineTool.handler({ routine_id: 'fb', exercises: [{ exercise: ROW }, { exercise: LAT, intensifier: { type: 'restpause', on: 'last', to_total: 15 } }] }, { env, fetchImpl })
    expect(res.saved).toBe(true)
    expect(s.doc.routines[0].ex[1].intensifier).toMatchObject({ type: 'restpause', totalReps: 15, toTotal: true, on: 'last' })
    const lat = res.routine.exercises[1]
    expect(lat.intensifier).toMatchObject({ type: 'restpause', on: 'last', to_total: 15 })
    // No history yet: 15, 15, 15, and the last set already at the total: no bursts, a plain set.
    const last = lat.opens_at.sets.at(-1)
    expect(last.type).toBeUndefined()
    expect(last).toMatchObject({ reps: 15 })
    expect(last.burst_reps).toBeUndefined()
  })

  test('exclude_from_progression is written, and the routine opens at its stored numbers', async () => {
    const { s, env, fetchImpl } = stubApi(profile({ workouts: [loose([12, 11, 10])] }))
    const res = await updateRoutineTool.handler({ routine_id: 'fb', exclude_from_progression: true }, { env, fetchImpl })
    expect(s.doc.routines[0].excludeFromProgression).toBe(true)
    expect(res.routine.exercises[0].opens_at).toMatchObject({ weight: 188, reps: 12 })
    expect(res.routine.exercises[0].overridden_by_policy).toBe(false)
    // Off again is written as false, never the key taken away (the server would put it back).
    await updateRoutineTool.handler({ routine_id: 'fb', exclude_from_progression: false }, { env, fetchImpl })
    expect(s.doc.routines[0].excludeFromProgression).toBe(false)
  })

  test('plan_day keeps the routine\'s rest-pause on the day\'s last set and shows it in opens_at', async () => {
    const doc = profile()
    doc.routines[0].ex[1].intensifier = { type: 'restpause', totalReps: 15, toTotal: true, restSec: 15, on: 'last' }
    const { env, fetchImpl } = stubApi(doc)
    const res = await planDayTool.handler({ date: TODAY, routine_ids: ['fb'], dry_run: true, targets: [{ routine_id: 'fb', exercises: [{ exercise_id: LAT, sets: [{ weight: 35, reps: 15 }, { weight: 35, reps: 14 }, { weight: 35, reps: 12 }] }] }] }, { env, fetchImpl, today: TODAY })
    const lat = res.would_save.opens_at[0].exercises.find(e => e.exercise_id === LAT)
    expect(lat.set_for_this_day).toBe(true)
    expect(lat.overridden_by_policy).toBe(false)
    expect(lat.opens_at.sets.map(x => x.type || 'straight')).toEqual(['straight', 'straight', 'restpause'])
    expect(lat.opens_at.sets[2]).toMatchObject({ reps: 12 })
    expect(lat.opens_at.sets[2].burst_reps.reduce((a, b) => a + b, 0)).toBe(3)
  })
})

describe('linking workouts to routines', () => {
  beforeEach(() => _resetWriteWindow())

  test('log_workout warns when a workout looks like a routine\'s session but has no routine_id', async () => {
    const { env, fetchImpl } = stubApi(profile({ workouts: [] }))
    const res = await logWorkout.handler({ date: daysAgo(1), exercises: [
      { exercise: ROW, sets: [{ weight: 188, reps: 12 }] },
      { exercise: LAT, sets: [{ weight: 35, reps: 15 }] },
    ], dry_run: true }, { env, fetchImpl })
    expect(res.warning).toContain('Full Body B')
    expect(res.matching_routines[0]).toMatchObject({ routine_id: 'fb', exercises_in_common: 2, routine_exercises: 2 })
    const linked = await logWorkout.handler({ date: daysAgo(1), routine_id: 'fb', exercises: [{ exercise: ROW, sets: [{ weight: 188, reps: 12 }] }, { exercise: LAT, sets: [{ weight: 35, reps: 15 }] }], dry_run: true }, { env, fetchImpl })
    expect(linked.warning).toBeUndefined()
  })

  test('update_workout files a logged workout under its routine, and back', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const dry = await updateWorkoutTool.handler({ workout_id: 'w14', routine_id: 'fb', dry_run: true }, { env, fetchImpl })
    expect(dry.would_save).toMatchObject({ changed: ['routine'], workout: { routine_id: 'fb', routine_name: 'Full Body B' } })
    const res = await updateWorkoutTool.handler({ workout_id: 'w14', routine_id: 'fb' }, { env, fetchImpl })
    expect(res.saved).toBe(true)
    const w = s.doc.workouts[0]
    expect(w.routineIds).toEqual(['fb'])
    expect(w.entries[0]).toMatchObject({ rid: 'fb', planned: { sets: 3, reps: 12, repsMin: 10 } })
    expect(w.entries[0].sets.map(x => x.r)).toEqual([12, 12, 12])
    const back = await updateWorkoutTool.handler({ workout_id: 'w14', routine_id: '' }, { env, fetchImpl })
    expect(back.saved).toBe(true)
    expect(s.doc.workouts[0].routineIds).toEqual([])
  })
})
