// A date's own numbers (plan_day `targets`, frontend lib/day-session.ts): one session's loads and
// notes written to the date, not the routine, then read back by get_week_plan and preview_session.
import { describe, test, expect, beforeEach } from 'vitest'
import { planDayTool } from '../src/routine-tools.js'
import { _resetWriteWindow } from '../src/write-tools.js'
import { _seedStateForTests } from '../src/state.js'
import { TOOLS } from '../src/tools.js'

const TOKEN = 'ogt_' + 'a'.repeat(43)
function stubApi(doc, tokenName = 'Claude') {
  const s = { doc: structuredClone(doc), rev: 1, puts: [] }
  const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
  const fetchImpl = async (url, opts = {}) => {
    const path = new URL(url).pathname.replace('/api/token/', '/api/')
    if (path === '/api/me') return json(200, { user: { id: 'u1', name: 'Test' }, token: { id: 't1', name: tokenName, scopes: { plans: 'write' } } })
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

const TODAY = '2026-12-16' // a Wednesday
const FRI = '2026-12-18'
const profile = () => ({
  unit: 'lb',
  workouts: [],
  routines: [
    { id: 'fa', name: 'Full Body A', ex: [{ id: '0043', mode: 'reps', sets: 3, reps: 10, weight: 225 }] },
    { id: 'fb', name: 'Full Body B', note: 'Template', ex: [
      { id: '0027', mode: 'reps', sets: 3, reps: 12, repsMin: 10, weight: 180, prog: 'double' },
      { id: '0192', mode: 'reps', sets: 1, reps: 40, weight: 22.5, side: true },
      { id: '0027', mode: 'reps', sets: 2, reps: 15, weight: 95 },
    ] },
  ],
  week: {},
})
const FRIDAY = {
  routine_id: 'fb', note: 'Session 55 loads',
  exercises: [{ exercise_id: '0027', note: 'Plates per side: 45 + 25 + 5 + 2.5', sets: [
    { weight: 135, reps: 5, warmup: true }, { weight: 188, reps: 12, rest_sec: 120 }, { weight: 188, reps: 12 }, { weight: 188, reps: 12 },
  ] }],
}

describe('plan_day targets', () => {
  beforeEach(() => _resetWriteWindow())

  test('writes the session\'s numbers to the date, signed with the token\'s name, and leaves the routine alone', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const res = await planDayTool.handler({ date: FRI, routine_ids: ['fb'], targets: [FRIDAY] }, { env, fetchImpl, today: TODAY })
    expect(res.saved).toBe(true)
    expect(res.targets).toEqual([{
      routine_id: 'fb', routine_name: 'Full Body B', unit: 'lb', set_by: 'Claude', note: 'Session 55 loads',
      exercises: [{ exercise_id: '0027', position: 1, note: 'Plates per side: 45 + 25 + 5 + 2.5', sets: [
        { warmup: true, weight: 135, reps: 5 }, { weight: 188, reps: 12, rest_sec: 120 }, { weight: 188, reps: 12 }, { weight: 188, reps: 12 },
      ] }],
    }])
    const doc = s.puts[0].state
    expect(doc.dayPlan).toEqual({ [FRI]: 'fb' })
    expect(Object.values(doc.sessionTargets)).toHaveLength(1)
    expect(doc.routines).toEqual(profile().routines)
  })

  test('position picks one of an exercise the routine holds twice', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    await planDayTool.handler({ date: FRI, routine_ids: ['fb'], targets: [{ routine_id: 'fb', exercises: [{ exercise_id: '0027', position: 3, sets: [{ weight: 100, reps: 15 }] }] }] }, { env, fetchImpl, today: TODAY })
    expect(Object.values(s.doc.sessionTargets)[0].ex).toEqual([{ id: '0027', slot: 2, rows: [{ w: 100, r: 15 }] }])
  })

  test('refuses what cannot apply, whole, in the tool\'s own words, and saves nothing', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const res = await planDayTool.handler({ date: FRI, routine_ids: ['fb'], targets: [
      { routine_id: 'fb', exercises: [
        { exercise_id: '0192', sets: [{ weight: 22.5, reps: 15 }] },
        { exercise_id: '9999', sets: [{ weight: 1, reps: 1 }] },
        { exercise_id: '0027', sets: [{ reps: 12 }] },
      ] },
      { routine_id: 'fa', exercises: [] },
    ] }, { env, fetchImpl, today: TODAY })
    expect(res.saved).toBe(false)
    const fields = res.problems.map(p => p.field)
    expect(fields).toContain('targets[0].exercises[1].exercise_id')
    expect(fields).toContain('targets[0].exercises[2].sets[0].weight')
    expect(fields).toContain('targets[1].routine_id')
    expect(s.puts).toHaveLength(0)
  })

  test('a per-side exercise takes each side\'s reps, and opens at them', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const res = await planDayTool.handler({ date: FRI, routine_ids: ['fb'], targets: [{ routine_id: 'fb', exercises: [{ exercise_id: '0192', sets: [{ weight: 22.5, left_reps: 20, right_reps: 18 }] }] }], dry_run: true }, { env, fetchImpl, today: TODAY })
    expect(res.problems).toBeUndefined()
    expect(res.would_save.targets[0].exercises[0].sets[0]).toEqual({ weight: 22.5, left_reps: 20, right_reps: 18 })
    const one = res.would_save.opens_at[0].exercises.find(e => e.exercise_id === '0192')
    expect(one.set_for_this_day).toBe(true)
    expect(one.opens_at.sets[0]).toMatchObject({ weight: 22.5, left_reps: 20, right_reps: 18 })
    // one side alone, or sides on an exercise that is not per side, are refused
    const half = await planDayTool.handler({ date: FRI, routine_ids: ['fb'], targets: [{ routine_id: 'fb', exercises: [{ exercise_id: '0192', sets: [{ weight: 22.5, left_reps: 20 }] }] }] }, { env, fetchImpl, today: TODAY })
    expect(half.problems[0].field).toContain('right_reps')
    const notSided = await planDayTool.handler({ date: FRI, routine_ids: ['fb'], targets: [{ routine_id: 'fb', exercises: [{ exercise_id: '0027', sets: [{ weight: 100, left_reps: 8, right_reps: 8 }] }] }] }, { env, fetchImpl, today: TODAY })
    expect(notSided.problems[0].problem).toContain('not done per side')
    expect(s.puts).toHaveLength(0)
  })

  test('targets alone set numbers for what the date already holds; [] takes them away', async () => {
    const { s, env, fetchImpl } = stubApi({ ...profile(), dayPlan: { [FRI]: 'fb' } })
    expect((await planDayTool.handler({ date: FRI, targets: [FRIDAY] }, { env, fetchImpl, today: TODAY })).saved).toBe(true)
    const res = await planDayTool.handler({ date: FRI, targets: [] }, { env, fetchImpl, today: TODAY })
    expect(res).toMatchObject({ saved: true, targets_removed: 1 })
    expect(res.targets).toBeUndefined()
    expect(Object.values(s.doc.sessionTargets)[0].off).toBe(true)
  })

  test('a routine taken off the date takes its numbers with it', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    await planDayTool.handler({ date: FRI, routine_ids: ['fb'], targets: [FRIDAY] }, { env, fetchImpl, today: TODAY })
    const res = await planDayTool.handler({ date: FRI, routine_ids: ['fa'] }, { env, fetchImpl, today: TODAY })
    expect(res).toMatchObject({ saved: true, targets_removed: 1 })
    expect(Object.values(s.doc.sessionTargets).every(t => t.off)).toBe(true)
  })
})

describe('reading a date\'s numbers back', () => {
  const byName = Object.fromEntries(TOOLS.map(t => [t.name, t.handler]))
  beforeEach(() => _resetWriteWindow())

  test('get_week_plan lists them under the date, preview_session opens at them on that date', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    await planDayTool.handler({ date: FRI, routine_ids: ['fb'], targets: [FRIDAY] }, { env, fetchImpl, today: TODAY })
    _seedStateForTests(s.doc)
    const week = byName.get_week_plan({ from: TODAY, days: 7 })
    const fri = week.days.find(d => d.date === FRI)
    expect(fri.targets[0]).toMatchObject({ routine_id: 'fb', set_by: 'Claude', note: 'Session 55 loads' })
    expect(week.days.find(d => d.date === '2026-12-17').targets).toBeUndefined()

    const prev = byName.preview_session({ routine_id: 'fb', date: FRI })
    expect(prev.day_target).toEqual({ set_by: 'Claude', note: 'Session 55 loads' })
    const [first, , third] = prev.exercises
    expect(first).toMatchObject({ set_for_this_day: true, day_note: 'Plates per side: 45 + 25 + 5 + 2.5' })
    expect(first.opening_sets.filter(x => x.phase === 'work').map(x => x.w)).toEqual([188, 188, 188])
    expect(third.set_for_this_day).toBeUndefined()
    // The date's own numbers are listed apart from what the app overrode.
    expect(prev.overridden.some(o => o.name === first.name)).toBe(false)
    expect(prev.set_for_this_day.find(o => o.name === first.name)).toMatchObject({ opens_at: 'warm-up 135×5 · 3 × 188×12' })
    expect(prev.set_for_this_day_count).toBe(prev.exercises.filter(e => e.set_for_this_day).length)
    expect(first.prescription_applied).toBe(false)
    // another day opens from the routine
    expect(byName.preview_session({ routine_id: 'fb', date: '2026-12-21' }).exercises[0].set_for_this_day).toBeUndefined()
  })
})
