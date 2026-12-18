// @vitest-environment happy-dom
// Plan → Schedule → This week: one row per date of the week, whatever is on it (lib/day-session.ts
// weekDays). It was the weekday template (v1.3.11), which read as a week of rest days to a plan kept
// by date; now a date shows what was logged, what is planned by date or every week, and what went
// by. Every row is one tappable row that opens the date: its workout, its session, or the day's
// sheet, where the weekday's repeating plan is a row of its own. The Coach, once a banner over
// the week, is the last entry of the Plan menu.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Plan from './Plan.jsx'
import { dayOverrideSheet, dayWorkoutsSheet, menuSheet } from '../sheets.jsx'
import { daySessionSheet } from '../components/DaySession.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => {
  const state = { S: null, coach: false, nav: null }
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
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.nav }))
vi.mock('../lib/mobile.js', () => ({ MOBILE: false, isAndroid: () => Promise.resolve(false), shareExport: vi.fn(), syncReminder: vi.fn() }))
vi.mock('../lib/coach.js', () => ({ coachAvailable: () => mocks.coach }))
vi.mock('../sheets.jsx', () => ({
  starterPlanSheet: vi.fn(), dayAssignSheet: vi.fn(), dayOverrideSheet: vi.fn(), dayWorkoutsSheet: vi.fn(), menuSheet: vi.fn(), confirmSheet: vi.fn(),
  planHasRoutines: s => (s.routines || []).some(r => r.ex.length), exportPlanFile: vi.fn(), printWholePlan: vi.fn(), importPlanFile: vi.fn(),
}))

vi.mock('../components/DaySession.jsx', () => ({ daySessionSheet: vi.fn(), dayLabel: iso => iso }))

const TODAY = '2026-12-16' // a Wednesday, in the week of Monday 14 December
let host, root
beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(TODAY + 'T09:00:00'))
  localStorage.removeItem('gym_plan_view')
  mocks.coach = false
  mocks.nav = vi.fn()
  mocks.S = {
    unit: 'kg', workouts: [], exWeights: {}, week: { 1: ['r1'] }, dayPlan: {},
    routines: [{ id: 'r1', name: 'Push', emoji: null, ex: [] }, { id: 'r2', name: 'Pull', emoji: null, ex: [] }],
  }
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  vi.useRealTimers()
  act(() => root.unmount())
  host.remove()
})

const mount = () => act(() => root.render(<Plan />))
const day = name => host.querySelector(`.plan-day[aria-label="${name}"]`)

describe('Plan — this week, date by date', () => {
  const logged = (d, name, routineId) => ({ id: 'w-' + d, d, name, routineId, start: new Date(d + 'T09:00:00').getTime(), entries: [] })

  it('lists the week\'s dates from its first day, with the day of the month', () => {
    mount()
    const rows = [...host.querySelectorAll('.plan-week .plan-date')]
    expect(rows.map(r => r.dataset.date)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'])
    expect(rows[0].querySelector('.plan-day-d').textContent).toBe('14')
    expect(host.querySelector('.plan-day-n.today').textContent).toBe('We16')
  })

  it('shows a session planned by date, with no weekly plan behind it', () => {
    mocks.S.week = {}
    mocks.S.dayPlan = { '2026-12-18': 'r2' }
    mount()
    expect(day('Friday').querySelector('.tt').textContent).toBe('Pull')
    expect(day('Friday').querySelector('.ss').textContent).toBe('0 exercises')
    expect(day('Thursday').querySelector('.tt').textContent).toBe('Rest day')
  })

  it('shows what was logged, planned or not, and opens the workout', () => {
    mocks.S.workouts = [logged('2026-12-15', 'Morning run', null)]
    mount()
    const tue = day('Tuesday')
    expect(tue.classList.contains('is-done')).toBe(true)
    expect(tue.querySelector('.tt').textContent).toBe('Morning run')
    expect(tue.querySelector('.ss').textContent).toBe('Done')
    act(() => tue.click())
    expect(dayWorkoutsSheet).toHaveBeenCalledWith('2026-12-15', mocks.S.workouts)
  })

  it('a planned day gone by with nothing logged says it was missed, and opens the day', () => {
    mount()
    const mon = day('Monday')
    expect(mon.querySelector('.tt').textContent).toBe('Push')
    expect(mon.querySelector('.ss').textContent).toBe('Missed plan')
    act(() => mon.click())
    expect(dayOverrideSheet).toHaveBeenCalledWith('2026-12-14')
  })

  it('a day still to come opens as its session, with a way to change what is planned', () => {
    mocks.S.week = { 5: ['r1'] }
    mount()
    const fri = day('Friday')
    expect(fri.querySelectorAll('button').length).toBe(0)
    act(() => fri.click())
    expect(daySessionSheet).toHaveBeenCalledWith('2026-12-18', expect.objectContaining({ onChangePlan: expect.any(Function) }))
    daySessionSheet.mock.calls[0][1].onChangePlan()
    expect(dayOverrideSheet).toHaveBeenCalledWith('2026-12-18')
  })

  it('an empty day ahead is a rest day that asks to be planned, and opens the day', () => {
    mount()
    const thu = day('Thursday')
    expect(thu.textContent).toContain('Rest day')
    expect(thu.textContent).toContain('Tap to plan something')
    act(() => thu.click())
    expect(dayOverrideSheet).toHaveBeenCalledWith('2026-12-17')
  })

  it('opens on the keyboard too', () => {
    mount()
    act(() => { day('Saturday').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
    expect(dayOverrideSheet).toHaveBeenCalledWith('2026-12-19')
  })
})

describe('Plan — the menu', () => {
  const openMenu = () => {
    act(() => host.querySelector('button[aria-label="Plan options"]').click())
    return menuSheet.mock.calls.at(-1)[0]
  }

  const coachButton = () => [...host.querySelectorAll('.hdr button')].find(b => b.textContent === 'Coach')

  it('has its own Coach button in the header when the Coach is available, not a menu entry', () => {
    mocks.coach = true
    mount()
    expect(host.textContent).not.toContain('Plan design and reviews')
    expect(openMenu().items.filter(Boolean).map(i => i.label)).not.toContain('Coach')
    act(() => coachButton().click())
    expect(mocks.nav).toHaveBeenCalledWith('/coach')
  })

  it('leaves the Coach out where it is not available', () => {
    mount()
    expect(coachButton()).toBeUndefined()
    expect(openMenu().items.filter(Boolean).map(i => i.label)).not.toContain('Coach')
  })

  it('greys out share and print while there is nothing to share, and says why', () => {
    mount()
    const menu = openMenu()
    const item = label => menu.items.find(i => i && i.label === label)
    expect(item('Export plan file').disabled).toBe(true)
    expect(item('Print / Save as PDF').disabled).toBe(true)
    expect(item('Import a plan file').disabled).toBeFalsy()
    expect(menu.subtitle).toContain('Add an exercise to a routine first')
  })
})
