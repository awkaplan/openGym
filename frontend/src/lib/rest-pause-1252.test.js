// #1252: rest-pause's activation set is the start of the work set, not a warm-up, and a planned
// rest-pause progresses like any lift. Rebuilt from @jclainezr's #1253.
import { describe, expect, it } from 'vitest'
import { applyIntensifierPlan, setLabel, workoutVolume, restPauseGoal, restPauseBursts } from './history.ts'
import { readSession, nextPrescription } from './progression.ts'
import { isWarmupRow, makeSideSet } from './workout-model.ts'
import { EXDB, isAssisted } from './exercises.ts'

const LIFT = EXDB.find(e => e.bp !== 'cardio' && !['upper legs', 'lower legs', 'back', 'hips', 'glutes'].includes(e.bp) && !['body weight', 'band', 'resistance band'].includes(e.eq) && !isAssisted(e.id)).id
const cfg = (extra = {}) => ({ id: LIFT, mode: 'reps', sets: 3, reps: 8, weight: 60, inc: 2.5, intensifier: { type: 'restpause', totalReps: 8, restSec: 15 }, ...extra })
const built = c => applyIntensifierPlan([0, 1, 2].map(() => ({ w: 60, r: 8, done: false })), c)

describe('rest-pause plan', () => {
  it('is one work row: the activation set and its bursts, nothing marked warm-up', () => {
    const rows = built(cfg())
    expect(rows).toHaveLength(1)
    expect(rows.some(isWarmupRow)).toBe(false)
    expect(rows[0]).toMatchObject({ w: 60, r: 16, type: 'restpause', act: true })
    expect(rows[0].clusters.map(c => c.r).reduce((a, b) => a + b, 0)).toBe(8)
    expect(setLabel(LIFT, rows[0], cfg())).toContain('60×8+')
  })
  it('keeps the warm-ups the plan asks for in front of it', () => {
    const rows = applyIntensifierPlan([{ w: 30, r: 5, done: false, phase: 'warmup' }, { w: 60, r: 8, done: false }], cfg())
    expect(rows.map(r => (isWarmupRow(r) ? 'warm' : r.type))).toEqual(['warm', 'restpause'])
  })
  it('per side: each limb gets its share of both', () => {
    const rows = applyIntensifierPlan([makeSideSet({ w: 20, r: 8 })], cfg({ side: true }))
    expect(rows).toHaveLength(1)
    expect(rows[0].sides.L).toMatchObject({ r: 8, act: true })
    expect(rows[0].sides.R).toMatchObject({ r: 8, act: true })
  })
  it('the activation set counts in the volume', () => {
    const row = { ...built(cfg())[0], done: true }
    expect(workoutVolume({ entries: [{ id: LIFT, sets: [row] }] })).toBe(60 * 16)
  })
})

describe('rest-pause read back', () => {
  it('a ticked row at its reps is a done session, and linear progression adds weight', () => {
    const row = { ...built(cfg())[0], done: true }
    const entry = { id: LIFT, target: cfg(), sets: [row] }
    expect(readSession(entry).ok).toBe(true)
    const S = { unit: 'kg', workouts: [{ d: '2026-11-01', entries: [entry] }] }
    const p = nextPrescription(S, { ...cfg(), prog: 'linear' })
    expect(p.kind).toBe('up')
    expect(p.weight).toBe(62.5)
  })
  it('bursts short of the plan is not done', () => {
    const row = { ...built(cfg())[0], r: 13, done: true }
    expect(readSession({ id: LIFT, target: cfg(), sets: [row] }).ok).toBe(false)
  })
  it('an older session (a warm-up, then the bursts alone) is read against the bursts', () => {
    expect(restPauseGoal(cfg(), { type: 'restpause', r: 8 })).toBe(8)
    const old = [{ w: 60, r: 8, done: true, phase: 'warmup' }, { w: 60, r: 8, done: true, type: 'restpause', clusters: [{ r: 4 }, { r: 2 }, { r: 1 }, { r: 1 }] }]
    expect(readSession({ id: LIFT, target: cfg(), sets: old }).ok).toBe(true)
  })
})

// "Set 3 is a rest-pause set: after the base set, rest 15-20 s and add reps": `on: 'last'` keeps
// every set the plan builds and turns only the last one into its own activation set plus bursts.
describe('rest-pause on the last set only', () => {
  const last = (extra = {}) => cfg({ intensifier: { type: 'restpause', totalReps: 4, restSec: 15, on: 'last' }, ...extra })
  it('keeps the sets, and only the last goes on in bursts', () => {
    const rows = built(last())
    expect(rows).toHaveLength(3)
    expect(rows[0]).toEqual({ w: 60, r: 8, done: false })
    expect(rows[1]).toEqual({ w: 60, r: 8, done: false })
    expect(rows[2]).toMatchObject({ w: 60, r: 12, type: 'restpause', act: true })
    expect(rows[2].clusters.map(c => c.r).reduce((a, b) => a + b, 0)).toBe(4)
    expect(setLabel(LIFT, rows[2], last())).toContain('60×8+')
  })
  it('the last set keeps its own weight and reps (a ramp, a pyramid), and warm-ups stay in front', () => {
    const rows = applyIntensifierPlan([{ w: 30, r: 5, done: false, phase: 'warmup' }, { w: 60, r: 10, done: false }, { w: 65, r: 8, done: false }], last())
    expect(rows.map(r => (isWarmupRow(r) ? 'warm' : r.type || 'straight'))).toEqual(['warm', 'straight', 'restpause'])
    expect(rows[2]).toMatchObject({ w: 65, r: 12, act: true })
  })
  it('per side: the last row splits its bursts across both limbs', () => {
    const rows = applyIntensifierPlan([makeSideSet({ w: 20, r: 8 }), makeSideSet({ w: 20, r: 8 })], last({ side: true }))
    expect(rows[0].type).toBeUndefined()
    expect(rows[1].sides.L).toMatchObject({ r: 4 + 2, act: true })
    expect(rows[1].sides.R).toMatchObject({ r: 4 + 2, act: true })
  })
  it('is read by the sets themselves: bursts on top do not make a short last set a hit', () => {
    const rows = built(last()).map(r => ({ ...r, done: true }))
    expect(readSession({ id: LIFT, target: last(), sets: rows }).ok).toBe(true)
    // The last set's own reps came up short (6 of 8), the bursts made the total look fine.
    const short = rows.map((r, i) => (i === 2 ? { ...r, r: 6 + 4 } : r))
    const read = readSession({ id: LIFT, target: last(), sets: short })
    expect(read.ok).toBe(false)
    expect(read.reps).toEqual([8, 8, 6])
  })
  it('linear progression adds weight off three good sets, as a straight exercise would', () => {
    const entry = { id: LIFT, target: last(), sets: built(last()).map(r => ({ ...r, done: true })) }
    const S = { unit: 'kg', workouts: [{ d: '2026-11-01', entries: [entry] }] }
    const p = nextPrescription(S, { ...last(), prog: 'linear' })
    expect(p).toMatchObject({ kind: 'up', weight: 62.5 })
  })
})

// "Set 3 rest-pause: add reps to 15 total": toTotal counts the set's reps in all, so the bursts are
// what the set's own reps leave, wherever progression put them.
describe('rest-pause to a total', () => {
  const sum = row => row.clusters.map(c => c.r).reduce((a, b) => a + b, 0)
  it('on the last set: the bursts make up the rest of the total', () => {
    const c = cfg({ reps: 15, intensifier: { type: 'restpause', totalReps: 15, toTotal: true, restSec: 15, on: 'last' } })
    const rows = applyIntensifierPlan([{ w: 35, r: 15, done: false }, { w: 35, r: 14, done: false }, { w: 35, r: 12, done: false }], c)
    expect(rows.map(r => r.r)).toEqual([15, 14, 15])
    expect(sum(rows[2])).toBe(3)
    expect(setLabel(LIFT, rows[2], c)).toContain('35×12+')
  })
  it('one long set: the activation set, then bursts up to the total', () => {
    const c = cfg({ intensifier: { type: 'restpause', totalReps: 15, toTotal: true, restSec: 15 } })
    const [row] = built(c)
    expect(row).toMatchObject({ r: 15, act: true })
    expect(sum(row)).toBe(7)
    expect(restPauseGoal(c, row)).toBe(15)
  })
  it('12 to a total of 15: the set opens at 12, then bursts of 2 and 1', () => {
    const c = cfg({ reps: 12, intensifier: { type: 'restpause', totalReps: 15, toTotal: true, restSec: 15, on: 'last' } })
    const rows = applyIntensifierPlan([{ w: 62.5, r: 12, done: false }, { w: 62.5, r: 12, done: false }, { w: 62.5, r: 12, done: false }], c)
    expect(rows[2]).toMatchObject({ type: 'restpause', act: true, r: 15 })
    expect(rows[2].clusters.map(x => x.r)).toEqual([2, 1])
    expect(setLabel(LIFT, rows[2], c)).toContain('62.5×12+2+1')
  })
  it('a set already at or past the total has no bursts: it stays a plain set', () => {
    const c = cfg({ reps: 15, intensifier: { type: 'restpause', totalReps: 12, toTotal: true, restSec: 15, on: 'last' } })
    const rows = applyIntensifierPlan([{ w: 35, r: 15, done: false }, { w: 35, r: 12, done: false }], c)
    expect(rows).toEqual([{ w: 35, r: 15, done: false }, { w: 35, r: 12, done: false }])
    expect(restPauseBursts(c.intensifier, 12)).toBe(0)
    expect(restPauseBursts(c.intensifier, 10)).toBe(2)
  })
  it('one long set whose reps reach the total is one plain set, and progression grades it as one', () => {
    const c = cfg({ reps: 15, intensifier: { type: 'restpause', totalReps: 12, toTotal: true, restSec: 15 } })
    const [row, more] = built(c)
    expect(more).toBeUndefined()
    expect(row).toMatchObject({ r: 15 })
    expect(row.type).toBeUndefined()
    expect(row.clusters).toBeUndefined()
    // Done as planned, it is a clean session, not a rest-pause set that never happened.
    const read = readSession({ id: LIFT, target: { ...c, sets: 1 }, sets: [{ ...row, done: true }] })
    expect(read).toMatchObject({ ok: true, reps: [15] })
  })
  it('counted as reps added, as before', () => {
    const c = cfg({ intensifier: { type: 'restpause', totalReps: 15, restSec: 15, on: 'last' } })
    const rows = applyIntensifierPlan([{ w: 35, r: 12, done: false }], c)
    expect(rows[0].r).toBe(27)
  })
})
