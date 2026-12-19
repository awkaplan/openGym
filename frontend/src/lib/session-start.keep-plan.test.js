// "Keep the numbers set here" (keepPlan): a coach's loads open as written, whatever the rule,
// the profile's starts-from setting, a programme or a deload week would do; the session is still
// logged and read back by the rule. And incrementInfo: the step the rule moves a load by, and why.
import { describe, it, expect, afterEach } from 'vitest'
import { buildSessionEntries, buildPlannedEntry, incrementInfo } from './session-start.js'
import { isWarmupRow } from './workout-model.ts'
import { readSession } from './progression.ts'
import { applyProfileSteps } from './weight-step.js'

const ROW = '0027'     // barbell bent over row: back, 10 lb default step
const BENCH = '0025'   // barbell bench press: chest, 5 lb
const DAY = '2026-12-18'
const work = e => e.sets.filter(s => !isWarmupRow(s))
const cfg = over => ({ id: ROW, mode: 'reps', sets: 3, reps: 12, repsMin: 10, weight: 188, prog: 'double', ...over })
const routine = (over = {}) => ({ id: 'fb', name: 'Full Body B', ex: [cfg(over)] })
// Last time 12/12/12 at 183, this routine's own: the rule says up, to 193 × 10.
const last = { id: 'w1', d: '2026-12-16', start: 1, end: 2, routineIds: ['fb'], entries: [{ id: ROW, rid: 'fb', target: cfg({ weight: 183 }), planned: cfg(), sets: [12, 12, 12].map(r => ({ w: 183, r, done: true })) }] }
const state = (r, over = {}) => ({ unit: 'lb', routines: [r], workouts: [last], week: {}, exWeights: {}, active: { d: DAY }, ...over })

describe('keepPlan', () => {
  it('without it the rule moves the load; with it the stored weight and reps open', () => {
    const free = buildSessionEntries(state(routine()), routine())[0]
    expect(work(free).map(s => [s.w, s.r])).toEqual([[193, 10], [193, 10], [193, 10]])
    const kept = buildSessionEntries(state(routine({ keepPlan: true })), routine({ keepPlan: true }))[0]
    expect(work(kept).map(s => [s.w, s.r])).toEqual([[188, 12], [188, 12], [188, 12]])
    // The rule is still set, and what it would have done rides along for a preview.
    expect(kept.plan).toMatchObject({ policy: 'double', kind: 'off', keep: true, suggested: expect.objectContaining({ kind: 'up', weight: 193, reps: 10 }) })
  })

  it('"start from the last session" does not move it either', () => {
    const r = routine({ keepPlan: true })
    const e = buildSessionEntries(state(r, { startFrom: 'last' }), r)[0]
    expect(work(e).map(s => [s.w, s.r])).toEqual([[188, 12], [188, 12], [188, 12]])
  })

  it('the date\'s own numbers still apply', () => {
    const r = routine({ keepPlan: true })
    const st = state(r, { sessionTargets: { t: { rid: 'fb', d: DAY, unit: 'lb', ex: [{ id: ROW, rows: [{ w: 185, r: 11 }] }], _ts: 1 } } })
    const e = buildSessionEntries(st, r)[0]
    expect(work(e).map(s => [s.w, s.r])).toEqual([[185, 11]])
    expect(e.sessionTarget).toBeTruthy()
  })

  it('a session built with it is read back by the rule as usual', () => {
    const r = routine({ keepPlan: true })
    const e = buildPlannedEntry(state(r), r.ex[0], r)
    const done = { id: ROW, rid: 'fb', target: e.target, planned: e.planned, sets: work(e).map(s => ({ ...s, done: true })) }
    expect(readSession(done)).toMatchObject({ ok: true, weight: 188, low: 12 })
  })
})

describe('incrementInfo', () => {
  afterEach(() => applyProfileSteps(null))

  it('the app\'s default for the lift: 10 lb on a back exercise, 5 on the bench, 5 s on a hold', () => {
    const st = state(routine())
    expect(incrementInfo(st, cfg())).toEqual({ inc: 10, unit: 'lb', source: 'equipment_default' })
    expect(incrementInfo(st, cfg({ id: BENCH }))).toEqual({ inc: 5, unit: 'lb', source: 'equipment_default' })
    expect(incrementInfo({ ...st, unit: 'kg' }, cfg())).toEqual({ inc: 5, unit: 'kg', source: 'equipment_default' })
    expect(incrementInfo(st, { id: '0464', mode: 'time', sets: 1, sec: 30 })).toEqual({ inc: 5, unit: 's', source: 'equipment_default' })
  })

  it('the exercise\'s own step wins, then the profile\'s', () => {
    const st = state(routine(), { wstep: { lb: 2.5 } })
    applyProfileSteps(st)
    expect(incrementInfo(st, cfg())).toEqual({ inc: 2.5, unit: 'lb', source: 'profile_default' })
    expect(incrementInfo(st, cfg({ inc: 5 }))).toEqual({ inc: 5, unit: 'lb', source: 'exercise' })
  })

  it('a stack the gym lists steps to its next plate', () => {
    const PULLDOWN = '0150'
    const st = state(routine(), { stackWeights: { [PULLDOWN]: { unit: 'lb', weights: [100, 110, 115, 130] } } })
    expect(incrementInfo(st, cfg({ id: PULLDOWN, weight: 110 }))).toEqual({ inc: 5, unit: 'lb', source: 'gym_weights' })
    expect(incrementInfo(st, cfg({ id: PULLDOWN, weight: 115 }))).toEqual({ inc: 15, unit: 'lb', source: 'gym_weights' })
    // At the top of the stack there is no next plate: the step it would take otherwise.
    expect(incrementInfo(st, cfg({ id: PULLDOWN, weight: 130 })).source).toBe('equipment_default')
  })
})
