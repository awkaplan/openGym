// What an outside coach needs to write loads the app then opens at exactly: workouts filed under
// their routine after the fact, rest-pause counted to a total, a date's per-side and per-set
// numbers, the progression step in view, loads the coach keeps, and previews that say which
// numbers are whose.
import { describe, test, expect, beforeEach } from 'vitest'
import { planDayTool, updateRoutineTool } from '../src/routine-tools.js'
import { updateWorkoutTool } from '../src/workout-tools.js'
import { logWorkout, _resetWriteWindow } from '../src/write-tools.js'
import { _seedStateForTests } from '../src/state.js'
import { TOOLS } from '../src/tools.js'

const TOKEN = 'ogt_' + 'b'.repeat(43)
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
const daysFromNow = n => { const d = new Date(); d.setDate(d.getDate() + n); return localIso(d) }
const TOMORROW = daysFromNow(1)

// Full Body B, as the coach writes it.
const ROW = '0027', BENCH = '0025', TRI = '0194', CABLE_LAT = '0192', BIKE = '10729'
const routineB = (over = {}) => ({ id: 'fb', name: 'Full Body B', ex: [
  { id: ROW, mode: 'reps', sets: 3, reps: 12, repsMin: 10, weight: 188, prog: 'double', ...(over[ROW] || {}) },
  { id: BENCH, mode: 'reps', sets: 3, reps: 12, repsMin: 8, weight: 138, prog: 'double', ...(over[BENCH] || {}) },
  { id: TRI, mode: 'reps', sets: 3, reps: 12, weight: 62.5, prog: 'double', ...(over[TRI] || {}) },
  { id: CABLE_LAT, mode: 'reps', sets: 1, reps: 40, repsMin: 24, weight: 22.5, side: true, prog: 'double', ...(over[CABLE_LAT] || {}) },
  { id: BIKE, sets: 1, min: 20, speed: 18 },
] })
// The row's last session, 12/12/12 at 183, logged from outside without its routine_id.
const loose = (over = {}) => ({
  id: 'w14', d: daysFromNow(-2), start: Date.now() - 2 * 86400000, end: Date.now() - 2 * 86400000 + 3600000, name: 'Full Body B', routineIds: [],
  entries: [{ id: ROW, target: { id: ROW }, sets: [12, 12, 12].map(r => ({ w: 183, r, done: true })) }],
  ...over,
})
const profile = over => ({ unit: 'lb', workouts: [loose()], routines: [routineB()], week: {}, ...over })
const byId = (list, id) => list.find(e => (e.id ?? e.exercise_id) === id)

beforeEach(() => { _resetWriteWindow() })

describe('1. a logged workout filed under its routine', () => {
  test('list_workouts and get_workout say whether it is filed: linked, name_only (with the likely routine) or none', () => {
    _seedStateForTests(profile({ workouts: [
      loose(),
      loose({ id: 'w15', d: daysFromNow(-1), routineIds: ['fb'] }),
      loose({ id: 'w16', d: daysFromNow(-3), name: 'Evening run' }),
    ] }))
    const items = tool('list_workouts').handler({ days: 30 }).workouts
    expect(byId(items, 'w14')).toMatchObject({ routine_id: null, routine_name: 'Full Body B', routine_match: 'name_only', likely_routine_id: 'fb' })
    // routine_id comes from the routine it is filed under (routineIds), not only the old routineId.
    expect(byId(items, 'w15')).toMatchObject({ routine_id: 'fb', routine_match: 'linked' })
    expect(byId(items, 'w16')).toMatchObject({ routine_id: null, routine_match: 'none' })
    expect(byId(items, 'w16').likely_routine_id).toBeUndefined()
    expect(tool('get_workout').handler({ workout_id: 'w14' })).toMatchObject({ routine_match: 'name_only', likely_routine_id: 'fb' })
  })

  test('update_workout routine_id: the dry run shows the link and the next weights it gives; the save makes it the routine\'s own', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const dry = await updateWorkoutTool.handler({ workout_id: 'w14', routine_id: 'fb', dry_run: true }, { env, fetchImpl })
    expect(dry).toMatchObject({ saved: false, dry_run: true, revision: 1 })
    expect(dry.would_save.changed).toEqual(['routine'])
    expect(dry.would_save.workout).toMatchObject({ routine_id: 'fb', routine_name: 'Full Body B' })
    const [opens] = dry.would_save.routine_opens_at
    expect(opens.routine_id).toBe('fb')
    // 12/12/12 at 183 is the top of the 10-12 range: 10 lb more, back to 10.
    expect(byId(opens.exercises, ROW)).toMatchObject({ opens_at: expect.objectContaining({ weight: 193, reps: 10 }), reason: 'Top of the rep range in every set. 10 lb more, back to 10 reps.' })
    expect(s.puts).toHaveLength(0)

    const saved = await updateWorkoutTool.handler({ workout_id: 'w14', routine_id: 'fb', expected_revision: dry.revision }, { env, fetchImpl })
    expect(saved.saved).toBe(true)
    const w = s.doc.workouts[0]
    expect(w.routineIds).toEqual(['fb'])
    expect(w.entries[0]).toMatchObject({ rid: 'fb', target: expect.objectContaining({ weight: 188, reps: 12 }) })
    expect(w.entries[0].sets.map(x => x.r)).toEqual([12, 12, 12])

    // Read back: filed, and the routine's preview reads it as its own last session.
    _seedStateForTests(s.doc)
    expect(tool('get_workout').handler({ workout_id: 'w14' })).toMatchObject({ routine_id: 'fb', routine_match: 'linked' })
    const row = byId(tool('preview_session').handler({ routine_id: 'fb' }).exercises, ROW)
    expect(row).toMatchObject({ weight_source: 'progression', prescription_applied: true })
    expect(row.prescription).toMatchObject({ kind: 'up', weight: 193, reps: 10 })
    expect(row.prescription.why).not.toMatch(/First time/)
  })

  test('update_workout routine_id: null takes the link away again, and an expected_revision that moved saves nothing', async () => {
    const { s, env, fetchImpl } = stubApi(profile({ workouts: [loose({ routineIds: ['fb'] })] }))
    const stale = await updateWorkoutTool.handler({ workout_id: 'w14', routine_id: null, expected_revision: 0 }, { env, fetchImpl })
    expect(stale).toMatchObject({ saved: false, conflict: true })
    const res = await updateWorkoutTool.handler({ workout_id: 'w14', routine_id: null, expected_revision: 1 }, { env, fetchImpl })
    expect(res.saved).toBe(true)
    expect(s.doc.workouts[0].routineIds).toEqual([])
    expect(res.routine_opens_at).toEqual([])
  })

  test('log_workout without routine_id still saves a session named as a routine, with a warning naming the likely routine', async () => {
    const { s, env, fetchImpl } = stubApi(profile({ workouts: [] }))
    // Only the bench of five exercises: the name says which routine, not the exercise list.
    const res = await logWorkout.handler({ date: daysFromNow(0), name: 'Full Body B', exercises: [{ exercise: BENCH, sets: [{ weight: 138, reps: 10 }] }] }, { env, fetchImpl })
    expect(res.logged).toBe(true)
    expect(s.doc.workouts).toHaveLength(1)
    expect(res.warnings).toEqual([expect.objectContaining({ code: 'routine_id_missing', likely_routine_id: 'fb', likely_routine_name: 'Full Body B' })])
    expect(res.warnings[0].message).toMatch(/update_workout routine_id fb/)
    expect(res.matching_routines[0]).toMatchObject({ routine_id: 'fb', same_name: true })
  })
})

describe('2. rest-pause to a total', () => {
  test('to_total 15 on a set of 12 opens it as 12 and bursts that add up to 15', () => {
    _seedStateForTests(profile({ routines: [routineB({ [TRI]: { intensifier: { type: 'restpause', on: 'last', totalReps: 15, toTotal: true, restSec: 15 } } })] }))
    const tri = byId(tool('get_routine').handler({ routine_id: 'fb' }).exercises, TRI)
    expect(tri.intensifier).toMatchObject({ type: 'restpause', on: 'last', to_total: 15 })
    const last = tri.opens_at.sets.at(-1)
    expect(last).toMatchObject({ weight: 62.5, reps: 12, type: 'restpause' })
    expect(last.burst_reps.reduce((n, r) => n + r, 0)).toBe(3)
    expect(tri.opens_at.summary).toBe('2 × 62.5×12, 62.5×12+2+1')
  })

  test('a set already at or past the total opens plain, and update_routine takes such a to_total', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const res = await updateRoutineTool.handler({ routine_id: 'fb', exercises: [ROW, BENCH, TRI, CABLE_LAT, BIKE].map(id => ({ exercise: id, ...(id === TRI ? { intensifier: { type: 'restpause', on: 'last', to_total: 12 } } : {}) })) }, { env, fetchImpl })
    expect(res.saved).toBe(true)
    expect(s.doc.routines[0].ex[2].intensifier).toMatchObject({ totalReps: 12, toTotal: true })
    const last = byId(res.routine.exercises, TRI).opens_at.sets.at(-1)
    expect(last).toMatchObject({ weight: 62.5, reps: 12 })
    expect(last.type).toBeUndefined()
  })
})

describe('3. plan_day: per-side lifts, a set\'s own type, cardio', () => {
  test('a per-side lift at 22.5 lb, 20 left and 20 right, opens per side and keeps its rule', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const res = await planDayTool.handler({ date: TOMORROW, routine_ids: ['fb'], dry_run: true, targets: [{ routine_id: 'fb', exercises: [{ exercise_id: CABLE_LAT, sets: [{ weight: 22.5, left: { reps: 20 }, right: { reps: 20 } }] }] }] }, { env, fetchImpl })
    expect(res.problems).toBeUndefined()
    const lat = byId(res.would_save.opens_at[0].exercises, CABLE_LAT)
    expect(lat).toMatchObject({ set_for_this_day: true })
    expect(lat.opens_at.summary ?? lat.opens_at).toBe('L 22.5×20 · R 22.5×20')
    // Saved, the slot's rule is still double progression: the date has the numbers.
    const saved = await planDayTool.handler({ date: TOMORROW, routine_ids: ['fb'], targets: [{ routine_id: 'fb', exercises: [{ exercise_id: CABLE_LAT, sets: [{ weight: 22.5, left_reps: 20, right_reps: 20 }] }] }] }, { env, fetchImpl })
    expect(saved.saved).toBe(true)
    expect(s.doc.routines[0].ex[3].prog).toBe('double')
    _seedStateForTests(s.doc)
    const fromRoutine = byId(tool('get_routine').handler({ routine_id: 'fb', date: TOMORROW }).exercises, CABLE_LAT)
    expect(fromRoutine).toMatchObject({ policy: 'double', set_for_this_day: true, opens_at: expect.objectContaining({ summary: 'L 22.5×20 · R 22.5×20' }) })
  })

  test('a set can be rest-pause to a total, a drop-set, or straight over the routine\'s own Set type', async () => {
    const { env, fetchImpl } = stubApi(profile({ routines: [routineB({ [TRI]: { intensifier: { type: 'restpause', on: 'last', totalReps: 15, restSec: 15 } } })] }))
    const res = await planDayTool.handler({ date: TOMORROW, routine_ids: ['fb'], dry_run: true, targets: [{ routine_id: 'fb', exercises: [
      { exercise_id: BENCH, sets: [{ weight: 138, reps: 8 }, { weight: 138, reps: 8 }, { weight: 138, reps: 8, type: 'dropset', drops: 2, percent: 20 }] },
      // The routine says rest-pause on the last set; this date says straight, then 12 to 15 on set 2.
      { exercise_id: TRI, sets: [{ weight: 62.5, reps: 15 }, { weight: 62.5, reps: 12, type: 'restpause', to_total: 15, burst_rest_sec: 20 }, { weight: 62.5, reps: 15, type: 'straight' }] },
    ] }] }, { env, fetchImpl })
    expect(res.problems).toBeUndefined()
    const ex = res.would_save.opens_at[0].exercises
    const bench = byId(ex, BENCH).opens_at.sets
    expect(bench.slice(0, 2).every(x => x.type == null)).toBe(true)
    expect(bench[2]).toMatchObject({ type: 'dropset', weight: 138, reps: 8 })
    expect(bench[2].drops).toHaveLength(2)
    const tri = byId(ex, TRI).opens_at.sets
    expect(tri[0].type).toBeUndefined()
    expect(tri[1]).toMatchObject({ type: 'restpause', reps: 12 })
    expect(tri[1].burst_reps.reduce((n, r) => n + r, 0)).toBe(3)
    expect(tri[2]).toMatchObject({ reps: 15 })
    expect(tri[2].type).toBeUndefined()
  })

  test('the numbers of a set type are checked, and cardio is refused in plain words', async () => {
    const { env, fetchImpl } = stubApi(profile())
    const bad = await planDayTool.handler({ date: TOMORROW, routine_ids: ['fb'], dry_run: true, targets: [{ routine_id: 'fb', exercises: [
      { exercise_id: BENCH, sets: [{ weight: 138, reps: 8, type: 'restpause', to_total: 15, extra_reps: 3 }, { weight: 138, reps: 8, drops: 2 }] },
      { exercise_id: BIKE, sets: [{ weight: 0, reps: 1 }] },
    ] }] }, { env, fetchImpl })
    expect(bad.saved).toBe(false)
    const said = bad.problems.map(p => p.field + ': ' + p.problem).join('\n')
    expect(said).toMatch(/sets\[0\]\.to_total: to_total .* or extra_reps .*, not both/)
    expect(said).toMatch(/sets\[1\]\.drops: give type/)
    expect(said).toMatch(/exercises\[1\]: cardio is not supported in plan_day targets/)
  })
})

describe('4. the progression step, in view', () => {
  test('get_routine and preview_session say which step moves each load, and from where', () => {
    _seedStateForTests(profile({ routines: [routineB({ [TRI]: { inc: 2.5 } })] }))
    const ex = tool('get_routine').handler({ routine_id: 'fb' }).exercises
    // A barbell row (back) steps by 10 lb, a bench press by 5: the app's default for each.
    expect(byId(ex, ROW)).toMatchObject({ increment_effective: 10, increment_unit: 'lb', increment_source: 'equipment_default' })
    expect(byId(ex, BENCH)).toMatchObject({ increment_effective: 5, increment_source: 'equipment_default' })
    expect(byId(ex, TRI)).toMatchObject({ increment_effective: 2.5, increment_source: 'exercise' })
    expect(byId(ex, BIKE).increment_effective).toBeUndefined()
    const prev = byId(tool('preview_session').handler({ routine_id: 'fb' }).exercises, ROW)
    expect(prev).toMatchObject({ increment_effective: 10, increment_source: 'equipment_default' })
  })

  test('the profile\'s own weight step applies here as in the app: 5 lb on the row, so 183 goes to 188', () => {
    _seedStateForTests(profile({ wstep: { lb: 5 } }))
    const row = byId(tool('get_routine').handler({ routine_id: 'fb' }).exercises, ROW)
    expect(row).toMatchObject({ increment_effective: 5, increment_source: 'profile_default' })
    expect(row.opens_at).toMatchObject({ weight: 188, reps: 10 })
    // Nothing leaks into the next read: without the setting the default is back.
    _seedStateForTests(profile())
    expect(byId(tool('get_routine').handler({ routine_id: 'fb' }).exercises, ROW).increment_effective).toBe(10)
  })
})

describe('5. loads the coach keeps (managed_by external)', () => {
  test('it opens at the stored weight and reps whatever the rule says, and the rule\'s advice still shows', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const res = await updateRoutineTool.handler({ routine_id: 'fb', exercises: [ROW, BENCH, TRI, CABLE_LAT, BIKE].map(id => ({ exercise: id, ...(id === ROW ? { managed_by: 'external' } : {}) })) }, { env, fetchImpl })
    expect(res.saved).toBe(true)
    expect(s.doc.routines[0].ex[0]).toMatchObject({ keepPlan: true, prog: 'double' })
    const row = byId(res.routine.exercises, ROW)
    expect(row).toMatchObject({ managed_by: 'external', policy: 'double', overridden_by_policy: false })
    expect(row.opens_at).toMatchObject({ weight: 188, reps: 12 })
    expect(byId(res.routine.exercises, BENCH).managed_by).toBe('app')

    _seedStateForTests(s.doc)
    const prev = byId(tool('preview_session').handler({ routine_id: 'fb' }).exercises, ROW)
    expect(prev.prescription).toMatchObject({ kind: 'up', weight: 193, reps: 10 })
    expect(prev).toMatchObject({ prescription_applied: false, weight_source: 'routine_plan', managed_by: 'external' })
    expect(prev.opens_at).toMatchObject({ weight: 188, reps: 12 })
    // Starting planned sessions from the last one does not move it either.
    _seedStateForTests({ ...s.doc, startFrom: 'last' })
    expect(byId(tool('get_routine').handler({ routine_id: 'fb' }).exercises, ROW).opens_at).toMatchObject({ weight: 188, reps: 12 })
  })

  test('the date\'s own numbers still apply to it, and managed_by app gives the loads back to the rule (written, not deleted)', async () => {
    const { s, env, fetchImpl } = stubApi(profile({ routines: [routineB({ [ROW]: { keepPlan: true } })] }))
    const day = await planDayTool.handler({ date: TOMORROW, routine_ids: ['fb'], dry_run: true, targets: [{ routine_id: 'fb', exercises: [{ exercise_id: ROW, sets: [{ weight: 183, reps: 12 }] }] }] }, { env, fetchImpl })
    expect(byId(day.would_save.opens_at[0].exercises, ROW)).toMatchObject({ set_for_this_day: true })
    const back = await updateRoutineTool.handler({ routine_id: 'fb', exercises: [ROW, BENCH, TRI, CABLE_LAT, BIKE].map(id => ({ exercise: id, ...(id === ROW ? { managed_by: 'app' } : {}) })) }, { env, fetchImpl })
    expect(back.saved).toBe(true)
    expect(s.doc.routines[0].ex[0].keepPlan).toBe(false)
    expect(byId(back.routine.exercises, ROW)).toMatchObject({ managed_by: 'app', opens_at: expect.objectContaining({ weight: 193, reps: 10 }) })
  })

  test('managed_by is refused on cardio', async () => {
    const { env, fetchImpl } = stubApi(profile())
    const res = await updateRoutineTool.handler({ routine_id: 'fb', exercises: [ROW, BENCH, TRI, CABLE_LAT, BIKE].map(id => ({ exercise: id, ...(id === BIKE ? { managed_by: 'external' } : {}) })), dry_run: true }, { env, fetchImpl })
    expect(res.problems.map(p => p.field + ': ' + p.problem).join('\n')).toMatch(/managed_by: for an exercise done in reps or a hold, not cardio/)
  })
})

describe('6. previews that say whose numbers they are', () => {
  test('a date\'s numbers are listed under set_for_this_day, not overridden, and the prescription is marked not applied', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    await planDayTool.handler({ date: TOMORROW, routine_ids: ['fb'], targets: [{ routine_id: 'fb', exercises: [{ exercise_id: ROW, sets: [{ weight: 188, reps: 12 }, { weight: 188, reps: 12 }, { weight: 188, reps: 12 }] }] }] }, { env, fetchImpl })
    _seedStateForTests(s.doc)
    const prev = tool('preview_session').handler({ routine_id: 'fb', date: TOMORROW })
    const row = byId(prev.exercises, ROW)
    // The rule says 193 × 10; the date says 188 × 12, and that is what opens.
    expect(row.prescription).toMatchObject({ kind: 'up', weight: 193 })
    expect(row).toMatchObject({ prescription_applied: false, set_for_this_day: true, overridden_by_policy: false })
    expect(row.opens_at).toMatchObject({ weight: 188, reps: 12 })
    expect(prev.overridden.map(o => o.name)).not.toContain(row.name)
    expect(prev.set_for_this_day).toEqual([expect.objectContaining({ name: row.name, opens_at: '3 × 188×12', planned: '3 × 10–12 · 188 lb' })])
    expect(prev.set_for_this_day_count).toBe(1)
    // An exercise the rule moved is still overridden, with the prescription applied.
    const bench = byId(prev.exercises, BENCH)
    expect(bench.prescription_applied).toBe(bench.prescription.kind !== 'off')
  })
})
