import { describe, it, expect } from 'vitest'
import { weekDays, upcomingDays, setDayTarget, clearDayTargets, setDayExercise, setDayNote, targetFor, sessionDayNotes, dayTargetId, groupRows } from './day-session.ts'
import { buildSessionEntries } from './session-start.js'

const TODAY = '2026-12-16' // a Wednesday
const FRI = '2026-12-18'
const A = { id: 'rA', name: 'Full Body A', ex: [{ id: '0025', sets: 3, reps: 12, repsMin: 8, weight: 135, prog: 'double' }] }
const B = { id: 'rB', name: 'Full Body B', ex: [
  { id: '0027', sets: 3, reps: 12, repsMin: 10, weight: 180, prog: 'double' },
  { id: '0313', sets: 3, reps: 12, weight: 35 },
  { id: '0027', sets: 2, reps: 15, weight: 95 },
] }
const state = over => ({ unit: 'lb', routines: [A, B], workouts: [], week: {}, dayPlan: {}, ...over })

describe('weekDays: what "This week" lists', () => {
  const logged = (d, name, routineId) => ({ id: 'w-' + d, d, name, routineId, start: new Date(d + 'T09:00:00').getTime(), entries: [] })

  it('runs over the whole week from its first day, the profile\'s own', () => {
    expect(weekDays(state(), TODAY).map(d => d.iso)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'])
    expect(weekDays(state({ weekStart: 0 }), TODAY).map(d => d.weekday)).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(weekDays(state({ weekStart: 0 }), TODAY)[0].iso).toBe('2026-12-13')
  })

  it('holds the dates you picked, with no weekly plan at all, and the workouts logged off any plan', () => {
    const S = state({ dayPlan: { [FRI]: 'rB' }, workouts: [logged('2026-12-14', 'Full Body B', 'rB'), logged('2026-12-16', 'Full Body A', 'rA')] })
    const week = weekDays(S, TODAY)
    expect(week.map(d => d.state)).toEqual(['done', 'rest', 'done', 'rest', 'planned', 'rest', 'rest'])
    expect(week[0].workouts.map(w => w.name)).toEqual(['Full Body B'])
    expect(week[4].ids).toEqual(['rB'])
  })

  it('a planned day gone by with nothing logged is missed, and a note excuses it', () => {
    const S = state({ week: { 1: ['rA'], 2: ['rB'] }, dayNotes: { '2026-12-15': { tag: 'sick', _ts: 1 } } })
    const week = weekDays(S, TODAY)
    expect(week[0]).toMatchObject({ iso: '2026-12-14', state: 'missed', ids: ['rA'] })
    expect(week[1]).toMatchObject({ iso: '2026-12-15', state: 'noted', ids: ['rB'], note: { tag: 'sick' } })
  })

  it('today stays planned until a workout is logged on it, and a day says when it has its own numbers', () => {
    const S = state({ dayPlan: { [TODAY]: 'rA', [FRI]: 'rB' } })
    setDayTarget(S, 'rB', FRI, { unit: 'lb', ex: [{ id: '0027', rows: [{ w: 188, r: 12 }] }] }, 1)
    expect(weekDays(S, TODAY)[2]).toMatchObject({ state: 'planned', set: false })
    expect(weekDays(S, TODAY)[4]).toMatchObject({ state: 'planned', set: true })
    S.workouts = [logged(TODAY, 'Full Body A', 'rA')]
    expect(weekDays(S, TODAY)[2].state).toBe('done')
  })
})

describe('upcomingDays: what "Coming up" lists', () => {
  it('lists the dates ahead that hold a session, from the date plan and the weekly plan alike', () => {
    // Monday (1) holds A every week; Friday is B by date.
    const S = state({ week: { 1: ['rA'] }, dayPlan: { [FRI]: 'rB' } })
    const days = upcomingDays(S, TODAY)
    expect(days.map(d => d.iso)).toEqual(['2026-12-18', '2026-12-21', '2026-12-28'])
    expect(days[0]).toEqual({ iso: FRI, ids: ['rB'], set: false })
  })

  it('leaves today out once a workout is logged on it, and stops at the most it lists', () => {
    const every = { 0: ['rA'], 1: ['rA'], 2: ['rA'], 3: ['rA'], 4: ['rA'], 5: ['rA'], 6: ['rA'] }
    const S = state({ week: every, workouts: [{ id: 'w1', d: TODAY, start: new Date(TODAY + 'T09:00:00').getTime(), entries: [] }] })
    const days = upcomingDays(S, TODAY, { max: 3 })
    expect(days.map(d => d.iso)).toEqual(['2026-12-17', '2026-12-18', '2026-12-19'])
  })

  it('a rest day by date is not coming up, and a day with its own numbers says so', () => {
    const S = state({ week: { 5: ['rB'] }, dayPlan: { '2026-12-25': 'rest' } })
    setDayTarget(S, 'rB', FRI, { unit: 'lb', ex: [{ id: '0027', rows: [{ w: 188, r: 12 }] }] }, 1)
    const days = upcomingDays(S, TODAY)
    expect(days.find(d => d.iso === '2026-12-25')).toBeUndefined()
    expect(days.find(d => d.iso === FRI).set).toBe(true)
  })
})

describe('setDayTarget: one day\'s numbers, the routine untouched', () => {
  it('writes one target per routine and date, checked as the session start checks it', () => {
    const S = state()
    const r = setDayTarget(S, 'rB', FRI, { unit: 'lb', by: 'Claude', note: 'Session 55 loads', ex: [
      { id: '0027', rows: [{ w: 135, r: 5, warmup: true }, { w: 188, r: 12, rest: 120 }, { w: 188, r: 12 }, { w: 188, r: 12 }], note: 'Plates: 45 + 25 + 5 + 2.5' },
    ] }, 10)
    expect(r).toEqual({ ok: true, id: dayTargetId(FRI, 'rB') })
    const t = S.sessionTargets[r.id]
    expect(t).toMatchObject({ rid: 'rB', d: FRI, unit: 'lb', by: 'Claude', note: 'Session 55 loads', _ts: 10 })
    expect(t.ex[0].note).toBe('Plates: 45 + 25 + 5 + 2.5')
    expect(S.routines.find(x => x.id === 'rB')).toBe(B)
  })

  it('refuses a target that would not apply, whole, with the reasons', () => {
    const S = state()
    const r = setDayTarget(S, 'rB', FRI, { unit: 'lb', ex: [{ id: '9999', rows: [{ w: 1, r: 1 }] }] })
    expect(r.ok).toBe(false)
    expect(r.errors.join(' ')).toContain('9999 is not in this routine')
    expect(S.sessionTargets).toBeUndefined()
  })

  it('switches off another planner\'s target for that routine and day, so one applies', () => {
    const S = state({ sessionTargets: { coach1: { rid: 'rB', d: FRI, unit: 'kg', ex: [{ id: '0027', rows: [{ w: 80, r: 8 }] }], _ts: 1 } } })
    setDayTarget(S, 'rB', FRI, { unit: 'lb', ex: [{ id: '0027', rows: [{ w: 188, r: 12 }] }] }, 20)
    expect(S.sessionTargets.coach1).toMatchObject({ off: true, _ts: 20 })
    expect(targetFor(S, 'rB', FRI).id).toBe(dayTargetId(FRI, 'rB'))
  })

  it('a note alone is a plan for the day too, and sets no rows', () => {
    const S = state()
    expect(setDayTarget(S, 'rB', FRI, { unit: 'lb', ex: [], note: 'Knee check first' }).ok).toBe(true)
    const built = buildSessionEntries(S, B, FRI)
    expect(built.every(e => !e.sessionTarget)).toBe(true)
  })

  it('clearDayTargets takes them away with a stamp the sync carries, never a delete', () => {
    const S = state()
    setDayTarget(S, 'rB', FRI, { unit: 'lb', ex: [{ id: '0027', rows: [{ w: 188, r: 12 }] }] }, 1)
    expect(clearDayTargets(S, FRI, null, 5)).toBe(1)
    expect(S.sessionTargets[dayTargetId(FRI, 'rB')]).toMatchObject({ off: true, _ts: 5 })
    expect(targetFor(S, 'rB', FRI)).toBeNull()
    expect(clearDayTargets(S, FRI, null, 6)).toBe(0)
  })
})

describe('a planned day\'s session, built for that day', () => {
  it('opens at the day\'s rows on that day only, the routine untouched', () => {
    const S = state()
    setDayTarget(S, 'rB', FRI, { unit: 'lb', ex: [{ id: '0027', rows: [{ w: 188, r: 12 }, { w: 188, r: 12 }, { w: 188, r: 11 }], note: 'Chase 12s' }] }, 1)
    const fri = buildSessionEntries(S, B, FRI)
    expect(fri[0].sets.map(s => [s.w, s.r])).toEqual([[188, 12], [188, 12], [188, 11]])
    expect(fri[0].sessionTarget).toMatchObject({ exNote: 'Chase 12s' })
    expect(fri[1].sessionTarget).toBeUndefined()
    // the same exercise again later in the routine builds from the routine
    expect(fri[2].sessionTarget).toBeUndefined()
    const thu = buildSessionEntries(S, B, '2026-12-17')
    expect(thu[0].sessionTarget).toBeUndefined()
    expect(S.routines.find(r => r.id === 'rB')).toBe(B)
    expect(B.ex[0].weight).toBe(180)
  })

  it('a slot names one of an exercise the routine holds twice', () => {
    const S = state()
    setDayTarget(S, 'rB', FRI, { unit: 'lb', ex: [{ id: '0027', slot: 2, rows: [{ w: 100, r: 15 }] }] }, 1)
    const fri = buildSessionEntries(S, B, FRI)
    expect(fri[0].sessionTarget).toBeUndefined()
    expect(fri[2].sets.map(s => s.w)).toEqual([100])
  })
})

describe('the app\'s day editor writes', () => {
  it('setDayExercise sets one exercise, keeps the others and the note, and gives it back with null', () => {
    const S = state()
    setDayTarget(S, 'rB', FRI, { unit: 'kg', note: 'Heavy day', ex: [{ id: '0313', slot: 1, rows: [{ w: 20, r: 12 }] }] }, 1)
    expect(setDayExercise(S, 'rB', FRI, 0, { rows: [{ w: 188, r: 12 }], note: 'Belt on' }, 2).ok).toBe(true)
    let t = targetFor(S, 'rB', FRI)
    expect(t.unit).toBe('lb')
    expect(t.note).toBe('Heavy day')
    expect(t.ex.map(e => [e.slot, e.rows[0].w])).toEqual([[0, 188], [1, 44.0925]])
    expect(t.ex[0].note).toBe('Belt on')
    setDayExercise(S, 'rB', FRI, 1, { rows: null }, 3)
    t = targetFor(S, 'rB', FRI)
    expect(t.ex.map(e => e.slot)).toEqual([0])
    setDayExercise(S, 'rB', FRI, 0, { rows: null }, 4)
    expect(targetFor(S, 'rB', FRI).ex).toEqual([])
    setDayNote(S, 'rB', FRI, '', 5)
    expect(targetFor(S, 'rB', FRI)).toBeNull()
  })
})

describe('sessionDayNotes: the day\'s note on the workout', () => {
  it('once per routine, from the target the entries were built from', () => {
    const S = state()
    setDayTarget(S, 'rB', FRI, { unit: 'lb', note: 'Session 55', by: 'Claude', ex: [{ id: '0027', rows: [{ w: 188, r: 12 }] }] }, 1)
    const entries = buildSessionEntries(S, B, FRI).map(e => ({ ...e, rid: 'rB' }))
    expect(sessionDayNotes(S, { d: FRI, entries })).toEqual([{ id: dayTargetId(FRI, 'rB'), rid: 'rB', name: 'Full Body B', note: 'Session 55', by: 'Claude' }])
    expect(sessionDayNotes(S, { d: '2026-12-17', entries: entries.map(({ sessionTarget: _s, ...e }) => e) })).toEqual([])
  })
})

describe('groupRows', () => {
  it('folds equal rows in a row together', () => {
    expect(groupRows([1, 1, 2, 1], String)).toEqual([{ label: '1', count: 2 }, { label: '2', count: 1 }, { label: '1', count: 1 }])
  })
})
