// @vitest-environment happy-dom
// An exercise in a weight unit of its own (#657) on the Apple Watch and the Lock Screen: sent in
// that unit with the unit named, and what the watch logs is stored in the profile's.
import { beforeEach, describe, expect, it } from 'vitest'
import { buildSnapshot, patchSetIn, _resetWatchSync } from './watch-sync.ts'
import { buildLiveActivity } from './live-activity.js'
import { garminSnapshot } from './garmin-snapshot.ts'
import { withExUnit } from './ex-unit.js'

const BENCH = '0025'   // barbell bench press
const SQUAT = '0043'   // barbell squat

const state = () => ({
  unit: 'kg', restSec: 90, routines: [], exUnit: withExUnit({}, BENCH, 'lb', 1),
  workouts: [{ id: 'old', d: '2026-10-01', start: 1, entries: [{ id: BENCH, target: { sets: 1, reps: 5 }, sets: [{ w: 61.235, r: 5, done: true }] }] }],
  active: {
    id: 'w-1', name: 'Push day', cur: 0, d: '2026-10-13', start: 2,
    entries: [
      { id: BENCH, target: { sets: 2, reps: 5, weight: 63.5029, mode: 'reps' }, sets: [{ w: 63.5029, r: 5, done: false }, { w: 63.5029, r: 5, done: false }] },
      { id: SQUAT, target: { sets: 1, reps: 5, weight: 100, mode: 'reps' }, sets: [{ w: 100, r: 5, done: false }] },
    ],
  },
})

beforeEach(() => { localStorage.clear(); _resetWatchSync() })

describe('the watch', () => {
  it('gets a pinned exercise in its unit, the unit named, and the rest as before', () => {
    const snap = buildSnapshot(state())
    const [bench, squat] = snap.active.entries
    expect(snap.active.unit).toBe('kg')
    expect(bench.unit).toBe('lb')
    expect(bench.sets.map(s => s.w)).toEqual([140, 140])
    expect(bench.step).toBe(2.5)  // the lb default (5), at most 2.5 lb on the watch
    expect(bench.last).toBe('135×5')
    expect(bench.best.w).toBe(135)
    expect('unit' in squat).toBe(false)
    expect(squat.sets[0].w).toBe(100)
    expect(squat.step).toBe(1.25) // a heavy lift's kg default (5), at most 1.25 kg on the watch
  })

  it('a weight the watch logged in lb is stored as the exact kg, and an unchanged one as it was', () => {
    const s = state()
    s.workouts.push({ ...s.active, id: 'w-2', active: undefined })
    patchSetIn(s, { wid: 'w-2', exId: BENCH, entryIdx: 0, setIdx: 0 }, { w: 145, r: 5, done: true }, () => {})
    expect(s.workouts[1].entries[0].sets[0].w).toBe(65.7709)
    patchSetIn(s, { wid: 'w-2', exId: BENCH, entryIdx: 0, setIdx: 1 }, { w: 140, r: 4, done: true }, () => {})
    expect(s.workouts[1].entries[0].sets[1].w).toBe(63.5029)
    patchSetIn(s, { wid: 'w-2', exId: SQUAT, entryIdx: 1, setIdx: 0 }, { w: 102.5, r: 5, done: true }, () => {})
    expect(s.workouts[1].entries[1].sets[0].w).toBe(102.5)
  })
})

describe('the Lock Screen', () => {
  it('names the set in the exercise’s unit', () => {
    const live = buildLiveActivity(state())
    expect(live.state.cur.target).toBe('140×5 (lb)')
    expect(live.state.unitStarts[0].target).toBe('100×5')
  })
})

// Which plates go on (lib/weight-setups.ts), as text keyed by weight: a weight changed on the watch
// that the phone sent no line for shows none, rather than the old one.
describe('the plates on the watch and the Lock Screen', () => {
  const withSetup = () => ({ ...state(), weightSetups: { [SQUAT]: { kg: [[20, 10, 10]], _ts: 1 } } })
  it('sends one side for each weight in the exercise, in its own unit', () => {
    const [bench, squat] = buildSnapshot(withSetup()).active.entries
    expect(squat.loads).toHaveLength(1)
    expect(squat.loads[0].w).toBe(100)
    expect(squat.loads[0].t).toContain('20 + 2 × 10 per side')
    expect(bench.loads.map(l => l.w)).toEqual([140])
    expect(bench.loads[0].t).toContain('per side')
  })
  it('sends none with the module off, and none to a Garmin', () => {
    const off = buildSnapshot({ ...withSetup(), modules: { plates: false } })
    expect(off.active.entries.every(e => !('loads' in e))).toBe(true)
    expect(JSON.stringify(garminSnapshot(buildSnapshot(withSetup())))).not.toContain('per side')
  })
  it('the Lock Screen says it for a lift with a setup of its own, and only that one', () => {
    const s = withSetup()
    expect(buildLiveActivity(s).state.cur.ck || []).not.toContain('plates')
    s.active.cur = 1
    const { cur } = buildLiveActivity(s).state
    expect(cur.ck).toContain('plates')
    expect(cur.tv.plates).toBe('20 + 2 × 10 per side')
    // Whole, however many plates: half a list is a wrong way to load the bar.
    s.weightSetups[SQUAT] = { kg: [[20, 5, 5, 2.5, 2.5, 1.25, 1.25, 1, 0.5, 0.5, 0.25, 0.25]], _ts: 2 }
    expect(buildLiveActivity(s).state.cur.tv.plates).toBe('20 + 2 × 5 + 2 × 2.5 + 2 × 1.25 + 1 + 2 × 0.5 + 2 × 0.25 per side')
  })
})
