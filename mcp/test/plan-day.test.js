// plan_day, and a plan kept by date rather than by weekday: routines built with the targets the
// app holds (tempo, per-set loads and rests, rep ranges, holds), then dated one by one, against a
// stand-in api. The date rules themselves are tested in frontend/src/lib/routine-write.test.js.
import { describe, test, expect, beforeEach } from 'vitest'
import { planDayTool, createRoutineTool } from '../src/routine-tools.js'
import { _resetWriteWindow } from '../src/write-tools.js'

function stubApi(doc) {
  const s = { doc: structuredClone(doc), rev: 1, puts: [] }
  const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
  const fetchImpl = async (url, opts = {}) => {
    const path = new URL(url).pathname
    if (path === '/api/me') return json(200, { user: { id: 'u1', name: 'Test' } })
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
  return { s, env: { OPENGYM_URL: 'http://127.0.0.1:3000', OPENGYM_TOKEN: 'tok.secret' }, fetchImpl }
}

const TODAY = '2026-12-16' // a Wednesday
const profile = () => ({
  unit: 'lb',
  workouts: [],
  routines: [
    { id: 'fa', name: 'Full Body A', ex: [{ id: '0043', mode: 'reps', sets: 3, reps: 10 }] },
    { id: 'fb', name: 'Full Body B', ex: [{ id: '0025', mode: 'reps', sets: 3, reps: 12 }] },
  ],
  week: { 1: ['fa'], 3: ['fb'], 5: ['fa'] },
})

describe('plan_day', () => {
  beforeEach(() => _resetWriteWindow())

  test('dates a routine, answers before and after with names, and saves once', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const res = await planDayTool.handler({ date: '2026-12-18', routine_ids: ['fb'] }, { env, fetchImpl, today: TODAY })
    expect(res).toMatchObject({
      saved: true, date: '2026-12-18',
      before: { follows: 'weekly_plan' },
      after: { routine_ids: ['fb'], routine_names: ['Full Body B'] },
      weekly_plan: { routine_ids: ['fa'], routine_names: ['Full Body A'] },
      revision: 2,
    })
    expect(s.puts).toHaveLength(1)
    expect(s.puts[0].state.dayPlan).toEqual({ '2026-12-18': 'fb' })
  })

  test('dry_run shows the change and saves nothing', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const res = await planDayTool.handler({ date: '2026-12-17', rest: true, dry_run: true }, { env, fetchImpl, today: TODAY })
    expect(res).toMatchObject({ saved: false, dry_run: true, would_save: { after: { rest: true } } })
    expect(s.puts).toHaveLength(0)
  })

  test('a problem saves nothing and names what to fix, with candidates', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const res = await planDayTool.handler({ date: '2026-12-15', routine_ids: ['nope'] }, { env, fetchImpl, today: TODAY })
    expect(res.saved).toBe(false)
    expect(res.problems.map(p => p.field)).toEqual(['date', 'routine_ids[0]'])
    expect(res.problems[1].candidates).toEqual([{ id: 'fa', name: 'Full Body A' }, { id: 'fb', name: 'Full Body B' }])
    expect(s.puts).toHaveLength(0)
  })

  test('expected_revision saves only over the plan the user saw', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const res = await planDayTool.handler({ date: '2026-12-18', routine_ids: ['fb'], expected_revision: 0 }, { env, fetchImpl, today: TODAY })
    expect(res).toMatchObject({ saved: false, conflict: true, revision: 1 })
    expect(s.puts).toHaveLength(0)
  })
})

describe('a calendar session as a routine, then dated', () => {
  beforeEach(() => _resetWriteWindow())

  // The shape of a session written out by date: lifts with their own loads per set, a rest that
  // differs before one set, a slow lowering, an isometric warm-up, a weighted bodyweight lift.
  test('every target lands in its field, and the date holds it', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const made = await createRoutineTool.handler({
      name: 'Full Body A, session 54',
      unit: 'lb',
      note: 'All working sets 1-3 RIR. Never true failure.',
      exercises: [
        { exercise: '0025', pyramid: [12, 12, 12], pyramid_weight: [128, 128, 128], pyramid_rest_sec: [0, 150, 0], rest_sec: 120, note: 'Plates per side: 45 + 2.5. Safety arms at the incline setting.' },
        { exercise: '0043', sets: 3, reps: 10, weight: 233, tempo: '3-0-1-0', rest_sec: 120 },
        { exercise: 'plank', seconds: 30, sets: 2, rest_sec: 60 },
        { exercise: '0001', bodyweight: true, weight: 10, reps_min: 6, reps: 10, policy: 'double', rest_sec: 150 },
      ],
    }, { env, fetchImpl })
    expect(made.problems).toBeUndefined()
    expect(made.saved).toBe(true)
    const ex = s.doc.routines.at(-1).ex
    expect(ex[0]).toMatchObject({ sets: 3, reps: 12, pyramid: [12, 12, 12], pyramidWeight: [128, 128, 128], pyramidRest: [0, 150, 0], restSec: 120 })
    expect(ex[1]).toMatchObject({ sets: 3, reps: 10, weight: 233, tempo: '3-0-1-0' })
    expect(ex[2]).toMatchObject({ mode: 'time', sets: 2, sec: 30, restSec: 60 })
    expect(ex[3]).toMatchObject({ weight: 10, reps: 10, repsMin: 6, prog: 'double' })
    // get_routine's view, in the answer: the targets read back as they were given.
    expect(made.routine.exercises[0]).toMatchObject({ pyramid: [12, 12, 12], pyramid_weight: [128, 128, 128], pyramid_rest_sec: [0, 150, 0] })
    expect(made.routine.exercises[1].tempo).toBe('3-0-1-0')

    const id = s.doc.routines.at(-1).id
    const dated = await planDayTool.handler({ date: TODAY, routine_ids: [id] }, { env, fetchImpl, today: TODAY })
    expect(dated).toMatchObject({ saved: true, after: { routine_ids: [id], routine_names: ['Full Body A, session 54'] } })
    expect(s.doc.dayPlan[TODAY]).toBe(id)
  })

  test('an exercise note holds the app\'s 2000 characters', async () => {
    const { env, fetchImpl } = stubApi(profile())
    const note = 'x'.repeat(2000)
    const ok = await createRoutineTool.handler({ name: 'N', exercises: [{ exercise: '0043', note }], dry_run: true }, { env, fetchImpl })
    expect(ok.would_save.routine.exercises[0].note).toHaveLength(2000)
  })
})
