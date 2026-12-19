import { describe, it, expect } from 'vitest'
import { targetsFor, checkTarget, withSessionTarget, refusalsFor, markUsed, REST_MAX } from './session-targets.js'
import { REST_MAX as APP_REST_MAX } from './duration.js'
import { buildSessionEntries } from './session-start.js'
import { buildCompletedWorkout } from './finish-workout.ts'
import { modeOf, isPerSide } from './history.ts'
import { mergeStates, STAMPED_MAPS } from './sync-merge.ts'
import { STAMPED_MAPS as API_STAMPED_MAPS } from '../../../api/sync-stamps.js'

const helpers = { modeOf, isPerSide }
const DAY = '2026-11-09'
// The issue's synthetic example: three working sets, double progression over 6-10, one day's
// target of 3 × 60 kg × 8 with three warm-ups of its own.
const routine = { id: 'r1', name: 'Upper', prog: 'double', ex: [
  { id: '0025', sets: 3, reps: 10, repsMin: 6, weight: 55, prog: 'double', inc: 2.5 },
  { id: '0098', sets: 3, reps: 12, weight: 20 },
] }
const target = over => ({
  rid: 'r1', d: DAY, unit: 'kg', by: 'Coach Ana', _ts: 5,
  ex: [{ id: '0025', rows: [
    { w: 20, r: 5, warmup: true }, { w: 30, r: 3, warmup: true }, { w: 40, r: 3, warmup: true },
    { w: 60, r: 8, rest: 180 }, { w: 60, r: 8, rest: 180 }, { w: 60, r: 8, rest: 180 },
  ] }],
  ...over,
})
const state = (targets, over) => ({ unit: 'kg', routines: [routine], workouts: [], week: {}, sessionTargets: targets, active: { d: DAY }, ...over })

describe('session targets (#972)', () => {
  it('rest cap matches the app', () => expect(REST_MAX).toBe(APP_REST_MAX))

  it('opens the named exercise at the target rows: warm-ups typed, rests per row', () => {
    const S = state({ t1: target() })
    const entries = buildSessionEntries(S, routine)
    const bench = entries[0]
    expect(bench.sets).toHaveLength(6)
    expect(bench.sets.slice(0, 3).every(s => s.warmup === true && s.phase === 'warmup')).toBe(true)
    expect(bench.sets.slice(0, 3).map(s => [s.w, s.r])).toEqual([[20, 5], [30, 3], [40, 3]])
    expect(bench.sets.slice(3).map(s => [s.w, s.r, s.restSec, !!s.warmup])).toEqual([[60, 8, 180, false], [60, 8, 180, false], [60, 8, 180, false]])
    expect(bench.sessionTarget).toEqual({ id: 't1', by: 'Coach Ana' })
    // The routine's band is untouched: its target still holds the 6-10 range.
    expect(bench.target.repsMin).toBe(6)
    expect(bench.planned.reps).toBe(10)
    expect(routine.ex[0].reps).toBe(10)
    // The other exercise builds as the routine says.
    expect(entries[1].sessionTarget).toBeUndefined()
    expect(entries[1].sets.filter(s => !s.warmup).length).toBe(3)
  })

  it('does nothing on another day, for another routine or once used', () => {
    expect(buildSessionEntries(state({ t1: target({ d: '2026-11-10' }) }), routine)[0].sessionTarget).toBeUndefined()
    expect(buildSessionEntries(state({ t1: target({ rid: 'r2' }) }), routine)[0].sessionTarget).toBeUndefined()
    expect(buildSessionEntries(state({ t1: target({ used: 'w9' }) }), routine)[0].sessionTarget).toBeUndefined()
  })

  it('converts a target in lb into the profile unit', () => {
    const S = state({ t1: target({ unit: 'lb', ex: [{ id: '0025', rows: [{ w: 135, r: 5 }] }] }) })
    const row = buildSessionEntries(S, routine)[0].sets[0]
    expect(row.w).toBeCloseTo(61.235, 2)
  })

  it('refuses a target that does not fit, whole, and says why', () => {
    const cases = [
      [target({ unit: 'stone' }), 'kg or lb'],
      [target({ ex: [{ id: '9999', rows: [{ w: 1, r: 1 }] }] }), 'not in this routine'],
      [target({ ex: [{ id: '0025', rows: [{ w: 60 }] }] }), 'needs reps'],
      [target({ ex: [{ id: '0025', rows: [{ w: 20, r: 5, warmup: true }] }] }), 'no working rows'],
      [target({ ex: [{ id: '0025', rows: [{ w: 60, r: 8, rest: 99999 }] }] }), 'rest'],
      [target({ ex: [{ id: '0025', slot: 1, rows: [{ w: 60, r: 8 }] }] }), 'at that place'],
      [target({ d: '9/11/2026' }), 'date'],
    ]
    for (const [tg, why] of cases) {
      const checked = checkTarget({ ...tg, id: 'x' }, routine, helpers)
      expect(checked.ok).toBe(false)
      expect(checked.errors.join(' | ')).toContain(why)
    }
    // Refused whole: not even the rows that were fine are applied.
    const S = state({ t1: target({ ex: [...target().ex, { id: '9999', rows: [{ w: 1, r: 1 }] }] }) })
    expect(buildSessionEntries(S, routine)[0].sessionTarget).toBeUndefined()
    expect(refusalsFor(S, [routine], DAY, helpers)).toEqual([{ id: 't1', routine: 'Upper', errors: ['9999 is not in this routine'] }])
    expect(refusalsFor(S, [routine], '2026-11-10', helpers)).toEqual([])
  })

  it('refuses a per-side hold explicitly instead of guessing', () => {
    const r = { ...routine, ex: [{ id: '0025', sets: 3, sec: 30, mode: 'time', side: true }] }
    expect(checkTarget(target({ ex: [{ id: '0025', rows: [{ sec: 30 }] }] }), r, helpers).errors[0]).toContain('per side')
  })

  // A one-arm lift planned by date: each side's reps, or both together split as the app splits them.
  describe('a per-side rep exercise', () => {
    const one = { ...routine, ex: [{ id: '0025', sets: 1, reps: 40, weight: 22.5, side: true, prog: 'off' }] }
    const S = rows => ({ unit: 'lb', routines: [one], workouts: [], week: {}, active: { d: DAY }, sessionTargets: { t: { rid: 'r1', d: DAY, unit: 'lb', ex: [{ id: '0025', rows }], _ts: 1 } } })
    it('opens at each side\'s own reps', () => {
      const [e] = buildSessionEntries(S([{ w: 22.5, L: 20, R: 18 }]), one)
      expect(e.sessionTarget).toBeTruthy()
      expect(e.sets[0]).toMatchObject({ w: 22.5, r: 38, sides: { L: { w: 22.5, r: 20 }, R: { w: 22.5, r: 18 } } })
    })
    it('splits a total, left first', () => {
      const [e] = buildSessionEntries(S([{ w: 22.5, r: 39 }]), one)
      expect(e.sets[0].sides).toMatchObject({ L: { r: 20 }, R: { r: 19 } })
    })
    it('refuses sides on an exercise not done per side, and one side alone', () => {
      expect(checkTarget(target({ ex: [{ id: '0025', rows: [{ w: 60, L: 8, R: 8 }] }] }), routine, helpers).errors[0]).toContain('per side')
      expect(checkTarget({ ...target(), unit: 'lb', ex: [{ id: '0025', rows: [{ w: 22.5, L: 8 }] }] }, one, helpers).errors[0]).toContain('both sides')
    })
  })

  // "Set 3 rest-pause" stays a rest-pause set when a date sets the numbers.
  describe('the routine\'s Set type on the day\'s rows', () => {
    const lat = { id: 'r1', name: 'B', ex: [{ id: '0334', sets: 3, reps: 15, repsMin: 10, weight: 35, prog: 'double', intensifier: { type: 'restpause', totalReps: 15, toTotal: true, restSec: 15, on: 'last' } }] }
    const S = (ex = lat.ex) => ({ unit: 'lb', routines: [{ ...lat, ex }], workouts: [], week: {}, active: { d: DAY }, sessionTargets: { t: { rid: 'r1', d: DAY, unit: 'lb', ex: [{ id: ex[0].id, rows: [{ w: 35, r: 15 }, { w: 35, r: 14 }, { w: 35, r: 12 }] }], _ts: 1 } } })
    it('keeps rest-pause on the last set, counted to its total', () => {
      const st = S()
      const [e] = buildSessionEntries(st, st.routines[0])
      expect(e.sets.map(s => s.type || 'straight')).toEqual(['straight', 'straight', 'restpause'])
      expect(e.sets[2].r).toBe(15)
      expect(e.sets[2].clusters.reduce((n, c) => n + c.r, 0)).toBe(3)
    })
    it('keeps a drop-set on every set', () => {
      const st = S([{ id: '0334', sets: 3, reps: 15, weight: 35, prog: 'double', intensifier: { type: 'dropset', count: 1, pct: 20 } }])
      const [e] = buildSessionEntries(st, st.routines[0])
      expect(e.sets.every(s => s.type === 'dropset' && s.drops.length === 1)).toBe(true)
    })
    it('a one-long-set rest-pause starts from the day\'s first working row', () => {
      const st = S([{ id: '0334', sets: 3, reps: 10, weight: 30, prog: 'double', intensifier: { type: 'restpause', totalReps: 6, restSec: 15 } }])
      const [e] = buildSessionEntries(st, st.routines[0])
      expect(e.sets).toHaveLength(1)
      expect(e.sets[0]).toMatchObject({ w: 35, r: 21, type: 'restpause' })
    })
  })

  // A working row of the day can say its own Set type; rows without one keep the routine's.
  describe('a day\'s set with its own type', () => {
    const ex = (over = {}) => ({ id: '0334', sets: 3, reps: 15, repsMin: 10, weight: 35, prog: 'double', ...over })
    const S = (cfg, rows) => ({ unit: 'lb', routines: [{ id: 'r1', name: 'B', ex: [cfg] }], workouts: [], week: {}, active: { d: DAY }, sessionTargets: { t: { rid: 'r1', d: DAY, unit: 'lb', ex: [{ id: cfg.id, rows }], _ts: 1 } } })
    const build = st => buildSessionEntries(st, st.routines[0])[0].sets
    const bursts = s => s.clusters.reduce((n, c) => n + c.r, 0)

    it('rest-pause to a total on one set, the others plain', () => {
      const sets = build(S(ex(), [{ w: 35, r: 15 }, { w: 35, r: 12, type: 'restpause', total: 15, burstRest: 20 }, { w: 35, r: 12 }]))
      expect(sets.map(s => s.type || 'straight')).toEqual(['straight', 'restpause', 'straight'])
      expect(sets[1]).toMatchObject({ w: 35, r: 15, act: true })
      expect(bursts(sets[1])).toBe(3)
      expect(sets[1].clusters.every(c => c.restSec === 20)).toBe(true)
    })
    it('straight over the routine\'s rest-pause on the last set; untyped rows keep the routine\'s type', () => {
      const cfg = ex({ intensifier: { type: 'restpause', totalReps: 15, toTotal: true, restSec: 15, on: 'last' } })
      expect(build(S(cfg, [{ w: 35, r: 15 }, { w: 35, r: 14 }, { w: 35, r: 12, type: 'straight' }])).map(s => s.type || 'straight')).toEqual(['straight', 'straight', 'straight'])
      // A drop-set routine: one row typed rest-pause, the others still drop.
      const drop = ex({ intensifier: { type: 'dropset', count: 1, pct: 20 } })
      const sets = build(S(drop, [{ w: 35, r: 12 }, { w: 35, r: 12, type: 'restpause', extra: 6 }]))
      expect(sets[0]).toMatchObject({ type: 'dropset' })
      expect(sets[1]).toMatchObject({ type: 'restpause', r: 18 })
    })
    it('a drop-set with its own drops and percent, else the routine\'s, else one of 20 %', () => {
      const sets = build(S(ex({ weight: 100 }), [{ w: 100, r: 8, type: 'dropset', drops: 2, pct: 25 }, { w: 100, r: 8, type: 'dropset' }]))
      expect(sets[0].drops).toHaveLength(2)
      expect(sets[0].drops[0].w).toBeLessThan(100)
      expect(sets[1].drops).toHaveLength(1)
    })
    it('a rest-pause the set\'s reps already reach is a plain set', () => {
      const [set] = build(S(ex(), [{ w: 35, r: 15, type: 'restpause', total: 12 }]))
      expect(set.type).toBeUndefined()
      expect(set.r).toBe(15)
    })
    it('a one-long-set routine with typed rows leaves the untyped rows plain', () => {
      const cfg = ex({ reps: 10, intensifier: { type: 'restpause', totalReps: 6, restSec: 15 } })
      const sets = build(S(cfg, [{ w: 30, r: 10 }, { w: 30, r: 10, type: 'restpause', total: 14 }]))
      expect(sets).toHaveLength(2)
      expect(sets[0].type).toBeUndefined()
      expect(sets[1]).toMatchObject({ type: 'restpause', r: 14 })
    })
    it('sets to failure stay where the routine puts them', () => {
      const sets = build(S(ex({ lastToFailure: true }), [{ w: 35, r: 15 }, { w: 35, r: 12, type: 'restpause', total: 15 }]))
      expect(sets[1]).toMatchObject({ type: 'restpause', failure: true })
    })
    it('refuses a type that does not fit, whole', () => {
      const routineOf = cfg => ({ id: 'r1', ex: [cfg] })
      const check = (rows, cfg = ex()) => checkTarget({ rid: 'r1', d: DAY, unit: 'lb', ex: [{ id: cfg.id, rows }] }, routineOf(cfg), helpers)
      expect(check([{ w: 35, r: 12, type: 'superset' }]).errors[0]).toMatch(/type that is not straight, restpause, dropset/)
      expect(check([{ w: 35, r: 12, type: 'restpause', total: 15, extra: 3 }]).errors[0]).toMatch(/one or the other/)
      expect(check([{ w: 35, r: 12, drops: 2 }]).errors[0]).toMatch(/gives drops without a type/)
      expect(check([{ w: 35, r: 12, type: 'dropset', total: 15 }]).errors[0]).toMatch(/total, which a dropset set does not take/)
      expect(check([{ w: 35, r: 12, type: 'dropset', drops: 9 }]).errors[0]).toMatch(/drops that is not a whole number from 1 to 5/)
      expect(check([{ w: 20, r: 5, warmup: true, type: 'straight' }, { w: 35, r: 12 }]).errors[0]).toMatch(/warm-up, which has no Set type/)
      expect(check([{ sec: 30, type: 'straight' }], { id: '0464', mode: 'time', sets: 1, sec: 30 }).errors[0]).toMatch(/only a rep exercise has/)
      expect(check([{ w: 35, r: 12, type: 'restpause', total: 15, burstRest: 20 }]).ok).toBe(true)
    })
  })

  it('the newest unused target for the day wins', () => {
    const S = { sessionTargets: { a: target({ _ts: 1 }), b: target({ _ts: 9 }), c: target({ _ts: 20, used: 'w' }) } }
    expect(targetsFor(S, 'r1', DAY).map(x => x.id)).toEqual(['b', 'a'])
  })

  it('leaves entries alone without a routine or targets', () => {
    const entries = [{ id: '0025', sets: [] }]
    expect(withSessionTarget({}, routine, entries, DAY, helpers)).toBe(entries)
  })

  it('is used once: the saved workout marks it, and history keeps no trace of the marker', () => {
    const map = { t1: target(), t2: target() }
    const entries = [{ id: '0025', sessionTarget: { id: 't1' }, sets: [{ w: 60, r: 8, done: true }] }]
    const out = markUsed(map, entries, 'w1', 50)
    expect(out.t1).toMatchObject({ used: 'w1', _ts: 50 })
    expect(out.t2.used).toBeUndefined()
    expect(map.t1.used).toBeUndefined()
    expect(markUsed(map, [{ id: 'x' }], 'w1')).toBe(map)
    const w = buildCompletedWorkout({ id: 'w1', d: DAY, start: 1, entries }, { end: 2 })
    expect('sessionTarget' in w.entries[0]).toBe(false)
  })

  it('syncs per target on both sides', () => {
    expect(STAMPED_MAPS).toContain('sessionTargets')
    expect(API_STAMPED_MAPS).toEqual(STAMPED_MAPS)
    const m = mergeStates({ _ts: 1, sessionTargets: { t1: target({ _ts: 9, used: 'w1' }) } }, { _ts: 2, sessionTargets: { t1: target({ _ts: 3 }), t2: target({ _ts: 4 }) } })
    expect(m.sessionTargets.t1.used).toBe('w1')
    expect(m.sessionTargets.t2).toBeTruthy()
  })
})
