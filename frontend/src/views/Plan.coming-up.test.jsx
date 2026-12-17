// @vitest-environment happy-dom
// Plan shows what is coming up by date, whatever planned it, and a day opens as the session it
// will be: the day's own numbers where it has them (session targets), the routine's elsewhere.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Plan from './Plan.jsx'
import { useUI } from '../store/useUI.js'
import { todayISO, isoOf } from '../lib/format.ts'
import { setDayTarget, targetFor } from '../lib/day-session.ts'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => {
  const state = { S: null }
  state.snapshot = () => ({
    S: state.S,
    user: null,
    update: mut => {
      const next = structuredClone(state.S)
      mut(next)
      state.S = next
    },
  })
  return state
})
vi.mock('../store/useStore.js', () => {
  const useStore = selector => (selector ? selector(mocks.snapshot()) : mocks.snapshot())
  useStore.getState = mocks.snapshot
  return { useStore, DEF: { reminder: { time: '17:30' } }, hasData: () => false }
})
vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }))
vi.mock('../lib/mobile.js', () => ({ MOBILE: false, isAndroid: () => Promise.resolve(false), shareExport: vi.fn(), syncReminder: vi.fn() }))
vi.mock('../sheets.jsx', () => ({ starterPlanSheet: vi.fn(), dayAssignSheet: vi.fn(), dayOverrideSheet: vi.fn() }))

const inDays = n => { const d = new Date(todayISO() + 'T12:00:00'); d.setDate(d.getDate() + n); return isoOf(d) }
const FRI = inDays(2)
const B = { id: 'rB', name: 'Full Body B', emoji: null, ex: [
  { id: '0027', sets: 3, reps: 12, weight: 180 },
  { id: '0313', sets: 3, reps: 12, weight: 35 },
] }

let host, root, sheetHost, sheetRoot
beforeEach(() => {
  mocks.S = { unit: 'lb', workouts: [], exWeights: {}, week: {}, dayPlan: { [FRI]: 'rB' }, routines: [B] }
  useUI.setState({ sheets: [] })
  host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host)
  sheetHost = document.createElement('div'); document.body.appendChild(sheetHost); sheetRoot = createRoot(sheetHost)
})
afterEach(() => {
  act(() => { root.unmount(); sheetRoot.unmount() })
  host.remove(); sheetHost.remove()
})

const mount = () => act(() => root.render(<Plan />))
// the sheet on top, rendered as the app's sheet host would
const showSheet = () => { const s = useUI.getState().sheets.at(-1); act(() => sheetRoot.render(s.render(() => useUI.getState().closeSheet(s.id)))) }

describe('Plan: coming up', () => {
  it('lists a date-planned session, and says when the day has its own numbers', () => {
    mount()
    const row = () => host.querySelector('.plan-upcoming .plan-up')
    expect(host.querySelector('.plan-upcoming .sect-t').textContent).toBe('Coming up')
    expect(row().querySelector('.lrow-t').textContent).toBe('Full Body B')
    expect(row().querySelector('.lrow-s').textContent).not.toContain('Set for this day')
    act(() => { setDayTarget(mocks.S, 'rB', FRI, { unit: 'lb', ex: [{ id: '0027', rows: [{ w: 188, r: 12 }] }] }) })
    mount()
    expect(row().querySelector('.lrow-s').textContent).toContain('Set for this day')
  })

  it('is not there when nothing is planned ahead', () => {
    mocks.S.dayPlan = {}
    mount()
    expect(host.querySelector('.plan-upcoming')).toBeNull()
  })

  it('opens the day as its session: the day\'s rows where set, and a way to take them away', () => {
    setDayTarget(mocks.S, 'rB', FRI, { unit: 'lb', by: 'Claude', note: 'Session 55', ex: [{ id: '0027', rows: [{ w: 188, r: 12 }, { w: 188, r: 12 }, { w: 188, r: 12 }], note: 'Strap from set 2' }] })
    mount()
    act(() => host.querySelector('.plan-upcoming .plan-up').click())
    showSheet()
    const ex = [...sheetHost.querySelectorAll('.day-ex')]
    expect(ex).toHaveLength(2)
    expect(ex[0].textContent).toContain('Set for this day')
    expect(ex[0].textContent).toContain('3 × 188×12')
    expect(ex[0].textContent).toContain('Strap from set 2')
    expect(ex[1].textContent).not.toContain('Set for this day')
    expect(sheetHost.textContent).toContain('Set by Claude')
    expect(sheetHost.textContent).toContain('Session 55')
    const takeAway = [...sheetHost.querySelectorAll('button')].find(b => b.textContent === 'Take away this day\'s numbers')
    act(() => takeAway.click())
    expect(targetFor(mocks.S, 'rB', FRI)).toBeNull()
  })

  it('an exercise\'s numbers for the day are set from the day, and the routine stays', () => {
    mount()
    act(() => host.querySelector('.plan-upcoming .plan-up').click())
    showSheet()
    act(() => sheetHost.querySelector('.day-ex[data-slot="0"]').click())
    showSheet()
    const weights = sheetHost.querySelectorAll('.day-row input')
    expect(weights.length).toBe(6) // three sets, weight and reps each
    const save = [...sheetHost.querySelectorAll('button')].find(b => b.textContent === 'Save')
    act(() => save.click())
    const t = targetFor(mocks.S, 'rB', FRI)
    expect(t.ex).toHaveLength(1)
    expect(t.ex[0]).toMatchObject({ id: '0027', slot: 0 })
    expect(t.ex[0].rows).toHaveLength(3)
    expect(mocks.S.routines[0]).toEqual(B)
  })
})
