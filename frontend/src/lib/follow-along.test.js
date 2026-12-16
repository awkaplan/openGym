import { describe, expect, it } from 'vitest'
import { applyIntensifierPlan } from './history.ts'
import { currentStep, partsOf, partValue, withPartValue, counterField, progressOf, stepKey } from './follow-along.ts'

const squat = (sets, extra = {}) => ({ id: '0043', target: { sets: 3, reps: 5 }, sets, ...extra })
const work = (r = 5, done = false) => ({ w: 100, r, done })

describe('currentStep', () => {
  it('starts at the first open set and counts work sets apart from warm-ups', () => {
    const A = { cur: 0, entries: [squat([{ w: 60, r: 5, phase: 'warmup', done: true }, work(5, true), work(), work()])] }
    const s = currentStep(A)
    expect(s).toMatchObject({ idx: 0, i: 2, warmup: false, no: 2, of: 3, side: null, mode: 'reps', round: null })
    expect(s.parts).toEqual([{ kind: 'main', k: 0, w: null, restBefore: 0 }])
  })

  it('names the warm-up it is on', () => {
    const A = { cur: 0, entries: [squat([{ w: 60, r: 5, phase: 'warmup' }, { w: 80, r: 3, phase: 'warmup' }, work()])] }
    expect(currentStep(A)).toMatchObject({ i: 0, warmup: true, no: 1, of: 2 })
  })

  it('goes on to the next exercise, and round again to one left behind', () => {
    const A = { cur: 1, entries: [squat([work()]), squat([work(5, true)], { id: '0025' }), squat([work()], { id: '0032' })] }
    expect(currentStep(A)).toMatchObject({ idx: 2, i: 0 })
    A.entries[2].sets[0].done = true
    expect(currentStep(A)).toMatchObject({ idx: 0, i: 0 })
  })

  it('is null once every set is done', () => {
    expect(currentStep({ cur: 0, entries: [squat([work(5, true)])] })).toBe(null)
    expect(currentStep({ cur: 0, entries: [] })).toBe(null)
    expect(currentStep(null)).toBe(null)
  })

  it('takes a superset round by round', () => {
    const A = { cur: 0, entries: [squat([work(), work()], { sg: 'a' }), squat([work(), work()], { id: '0025', sg: 'a' })] }
    expect(currentStep(A)).toMatchObject({ idx: 0, i: 0, round: { no: 1, of: 2, member: 1, members: 2 } })
    A.entries[0].sets[0].done = true
    expect(currentStep(A)).toMatchObject({ idx: 1, i: 0, round: { no: 1, member: 2 } })
    A.entries[1].sets[0].done = true
    expect(currentStep(A)).toMatchObject({ idx: 0, i: 1, round: { no: 2 } })
  })

  it('does a per-side row left, then right', () => {
    const row = { w: 20, r: 16, sides: { L: { w: 20, r: 8 }, R: { w: 20, r: 8 } } }
    const A = { cur: 0, entries: [squat([row])] }
    expect(currentStep(A).side).toBe('L')
    row.sides.L.done = true
    expect(currentStep(A).side).toBe('R')
  })

  it('reads the side of a timed per-side hold from its row', () => {
    const A = { cur: 0, entries: [{ id: 'plank', target: { mode: 'time', sec: 45 }, sets: [{ sec: 45, side: 'L', done: true }, { sec: 45, side: 'R' }] }] }
    expect(currentStep(A)).toMatchObject({ i: 1, side: 'R', mode: 'time' })
  })
})

describe('parts', () => {
  it('a drop set is its main set, then each drop at its own weight, no rest between', () => {
    const row = { type: 'dropset', w: 80, r: 10, drops: [{ w: 65, r: 10 }, { w: 50, r: 10 }] }
    expect(partsOf(row, null)).toEqual([
      { kind: 'main', k: 0, w: null, restBefore: 0 },
      { kind: 'drop', k: 0, w: 65, restBefore: 0 },
      { kind: 'drop', k: 1, w: 50, restBefore: 0 },
    ])
  })

  it('a rest-pause row with an activation set rests before every burst', () => {
    const row = { type: 'restpause', act: true, w: 60, r: 18, clusters: [{ r: 4, restSec: 15 }, { r: 2, restSec: 15 }] }
    expect(partsOf(row, null).map(p => [p.kind, p.restBefore])).toEqual([['activation', 0], ['burst', 15], ['burst', 15]])
    expect(partValue(row, null, partsOf(row, null)[0], 'reps')).toBe(12)
  })

  it('without one, the first burst opens the set and only the later ones rest', () => {
    const row = { type: 'restpause', w: 60, r: 12, clusters: [{ r: 6, restSec: 20 }, { r: 3, restSec: 20 }, { r: 3, restSec: 20 }] }
    expect(partsOf(row, null).map(p => p.restBefore)).toEqual([0, 20, 20])
  })

  it('a per-side row reads its side’s own drops', () => {
    const row = { r: 20, sides: { L: { type: 'dropset', w: 20, r: 10, drops: [{ w: 15, r: 6 }] }, R: { w: 20, r: 10 } } }
    expect(partsOf(row, 'L').map(p => p.kind)).toEqual(['main', 'drop'])
    expect(partsOf(row, 'R').map(p => p.kind)).toEqual(['main'])
    expect(partValue(row, 'L', partsOf(row, 'L')[1], 'reps')).toBe(6)
  })
})

describe('rest-pause on the last set only', () => {
  // Rows as the app builds them (history/build-sets.ts, intensifier on: 'last'): the sets before
  // stay straight, the last one is its own set with the bursts after it.
  const cfg = { reps: 8, intensifier: { type: 'restpause', on: 'last', totalReps: 6, restSec: 15 } }
  const sets = applyIntensifierPlan([{ w: 100, r: 8 }, { w: 100, r: 8 }, { w: 100, r: 8 }], cfg)

  it('leaves the first sets as one go and splits the last into its set and the bursts', () => {
    expect(partsOf(sets[0], null).map(p => p.kind)).toEqual(['main'])
    const last = partsOf(sets[2], null)
    expect(last[0].kind).toBe('activation')
    expect(last.slice(1).every(p => p.kind === 'burst' && p.restBefore === 15)).toBe(true)
    // The set itself is the planned 8; the bursts carry the 6 on top.
    expect(partValue(sets[2], null, last[0], 'reps')).toBe(8)
    expect(last.slice(1).reduce((n, p) => n + partValue(sets[2], null, p, 'reps'), 0)).toBe(6)
  })

  it('still counts the last set as set 3 of 3', () => {
    const A = { cur: 0, entries: [{ id: '0043', target: cfg, sets: sets.map((x, i) => ({ ...x, done: i < 2 })) }] }
    expect(currentStep(A)).toMatchObject({ i: 2, no: 3, of: 3 })
  })
})

describe('withPartValue', () => {
  const main = { kind: 'main', k: 0, w: null, restBefore: 0 }

  it('sets the field the mode counts in', () => {
    expect(counterField('reps')).toBe('r')
    expect(counterField('cardio')).toBe('min')
    expect(counterField('distance')).toBe('m')
    expect(withPartValue({ w: 100, r: 5 }, null, main, 'reps', 4)).toEqual({ w: 100, r: 4 })
    expect(withPartValue({ m: 20 }, null, main, 'distance', 25)).toEqual({ m: 25 })
    expect(withPartValue({ w: 100, r: 5 }, null, main, 'reps', -3).r).toBe(0)
  })

  it('keeps a rest-pause row’s total in step with its bursts and its activation', () => {
    const row = { type: 'restpause', act: true, r: 18, clusters: [{ r: 4, restSec: 15 }, { r: 2, restSec: 15 }] }
    const [act, b1] = partsOf(row, null)
    const fewer = withPartValue(row, null, b1, 'reps', 3)
    expect(fewer.r).toBe(17)
    expect(fewer.clusters[0].r).toBe(3)
    expect(withPartValue(row, null, act, 'reps', 10).r).toBe(16)
  })

  it('edits one drop and leaves the main set alone', () => {
    const row = { type: 'dropset', w: 80, r: 10, drops: [{ w: 65, r: 10 }] }
    const out = withPartValue(row, null, partsOf(row, null)[1], 'reps', 7)
    expect(out.r).toBe(10)
    expect(out.drops[0]).toEqual({ w: 65, r: 7 })
  })

  it('edits one side and keeps the row’s total', () => {
    const row = { w: 20, r: 16, sides: { L: { w: 20, r: 8 }, R: { w: 20, r: 8 } } }
    const out = withPartValue(row, 'R', main, 'reps', 6)
    expect(out.sides.R.r).toBe(6)
    expect(out.sides.L.r).toBe(8)
    expect(out.r).toBe(14)
  })
})

describe('progressOf and stepKey', () => {
  it('counts done rows, half a row per finished side', () => {
    expect(progressOf([squat([work(5, true), work()])])).toBe(0.5)
    expect(progressOf([squat([{ r: 16, sides: { L: { r: 8, done: true }, R: { r: 8 } } }, work()])])).toBe(0.25)
    expect(progressOf([])).toBe(0)
  })

  it('changes with the row and the side', () => {
    expect(stepKey({ idx: 1, i: 2, side: 'L' })).toBe('1:2:L')
    expect(stepKey(null)).toBe('')
  })
})
