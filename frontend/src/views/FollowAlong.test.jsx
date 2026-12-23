import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const state = {
    S: null, timer: null, work: null, countIn: null, back: null,
    confirmSheet: vi.fn(), barWeightSheet: vi.fn(), skipRest: vi.fn(), addRest: vi.fn(), finishWorkEarly: vi.fn(), goNow: vi.fn(),
    holdPortrait: vi.fn(), releasePortrait: vi.fn(), setSystemBarsHidden: vi.fn(),
    music: null, musicEnabled: undefined,
  }
  state.store = () => ({ S: state.S })
  state.ui = () => ({
    timer: state.timer, work: state.work, countIn: state.countIn, sheets: [],
    skipRest: state.skipRest, addRest: state.addRest, finishWorkEarly: state.finishWorkEarly, goNow: state.goNow,
  })
  return state
})

vi.mock('../store/useStore.js', () => {
  const useStore = selector => selector(mocks.store())
  useStore.getState = mocks.store
  return { useStore }
})
vi.mock('../store/useUI.js', () => {
  const useUI = selector => (selector ? selector(mocks.ui()) : mocks.ui())
  useUI.getState = mocks.ui
  return { useUI }
})
vi.mock('../sheets.jsx', () => ({ confirmSheet: mocks.confirmSheet, barWeightSheet: mocks.barWeightSheet }))
vi.mock('../components/Media.jsx', () => ({ default: () => null }))
vi.mock('../lib/wakelock.js', () => ({ useWakeLock: () => {} }))
vi.mock('../lib/back.js', () => ({ setOverlayBack: fn => { mocks.back = fn } }))
vi.mock('../lib/orientation.js', () => ({ holdPortrait: mocks.holdPortrait, releasePortrait: mocks.releasePortrait }))
vi.mock('../lib/system-bars.js', () => ({ setSystemBarsHidden: mocks.setSystemBarsHidden }))
vi.mock('../lib/mobile.js', () => ({ MOBILE: true }))
vi.mock('../lib/music-keys.js', () => ({ useMusic: enabled => { mocks.musicEnabled = enabled; return mocks.music } }))

const { default: FollowAlong } = await import('./FollowAlong.jsx')

let dom, root
const actions = { onField: vi.fn(), onMutateSet: vi.fn(), onToggle: vi.fn(), onToggleSide: vi.fn(), onStartTimed: vi.fn() }
const props = { actionsFor: () => actions, onAdvanceUnit: vi.fn(), onFinish: vi.fn(), onClose: vi.fn() }

async function mount(entries) {
  mocks.S = { unit: 'kg', workouts: [], routines: [], active: { id: 'w1', cur: 0, entries } }
  dom = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>').window
  globalThis.window = dom
  globalThis.document = dom.document
  for (const key of ['HTMLElement', 'Node', 'Element', 'Event']) globalThis[key] = dom[key]
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  root = createRoot(document.getElementById('root'))
  await act(async () => { root.render(React.createElement(FollowAlong, props)) })
}
const rerender = () => act(async () => { root.render(React.createElement(FollowAlong, { ...props })) })
const screen = () => document.querySelector('.fa-screen')
const text = sel => screen().querySelector(sel)?.textContent
const press = async label => {
  const b = [...screen().querySelectorAll('button')].find(x => x.textContent.trim() === label || x.getAttribute('aria-label') === label)
  expect(b, label).toBeTruthy()
  await act(async () => { b.dispatchEvent(new dom.Event('click', { bubbles: true })) })
}

afterEach(async () => {
  if (root) await act(async () => { root.unmount() })
  root = null
  mocks.timer = mocks.work = mocks.countIn = mocks.music = null
  vi.clearAllMocks()
})

const work = (r = 5, done = false) => ({ w: 100, r, done })

describe('FollowAlong', () => {
  it('shows the set, starts the counter at the target and ticks the row on Done', async () => {
    await mount([{ id: '0043', target: { sets: 3, reps: 5 }, sets: [work(5, true), work(), work()] }])
    expect(text('.fa-line')).toBe('Set 2 of 3 · 100 kg')
    expect(text('.fa-n')).toBe('5')
    await press('Less')
    expect(actions.onField).toHaveBeenCalledWith(1, 'r', 4)
    await press('Done')
    expect(actions.onToggle).toHaveBeenCalledWith(1, expect.any(Function))
    // The unit's last set moves the workout on to the next exercise.
    actions.onToggle.mock.calls[0][1]({ unitDone: true })
    expect(props.onAdvanceUnit).toHaveBeenCalled()
  })

  it('stands upright, hides the bars, and gives both back on the way out', async () => {
    await mount([{ id: '0043', sets: [work()] }])
    expect(mocks.holdPortrait).toHaveBeenCalled()
    expect(mocks.setSystemBarsHidden).toHaveBeenCalledWith(true)
    await act(async () => { root.unmount() })
    root = null
    expect(mocks.releasePortrait).toHaveBeenCalled()
    expect(mocks.setSystemBarsHidden).toHaveBeenLastCalledWith(false)
  })

  it('takes a drop set one drop at a time and ticks the row after the last', async () => {
    await mount([{ id: '0043', sets: [{ type: 'dropset', w: 80, r: 10, drops: [{ w: 65, r: 8 }] }] }])
    await press('Done')
    expect(actions.onToggle).not.toHaveBeenCalled()
    expect(text('.fa-line')).toBe('Drop 1 · 65 kg')
    expect(text('.fa-n')).toBe('8')
    await press('More')
    expect(actions.onMutateSet).toHaveBeenCalledWith(0, expect.any(Function))
    expect(actions.onMutateSet.mock.calls[0][1]({ type: 'dropset', w: 80, r: 10, drops: [{ w: 65, r: 8 }] }).drops[0].r).toBe(9)
    await press('Done')
    expect(actions.onToggle).toHaveBeenCalledWith(0, expect.any(Function))
  })

  it('shows the planned effort on work sets, in the scale the profile logs, and not on warm-ups', async () => {
    await mount([{ id: '0043', target: { sets: 2, reps: 5, rpeMin: 7, rpeMax: 9 }, sets: [{ w: 60, r: 5, phase: 'warmup' }, work()] }])
    mocks.S.effort = 'rir'
    await rerender()
    expect(text('.fa-line')).toBe('Warm-up · 60 kg')
    mocks.S = { ...mocks.S, active: { ...mocks.S.active, entries: [{ ...mocks.S.active.entries[0], sets: [{ w: 60, r: 5, phase: 'warmup', done: true }, work()] }] } }
    await rerender()
    expect(text('.fa-line')).toBe('Set 1 of 1 · 100 kg · RIR 1–3')
  })

  it('keeps the set number on a last-set rest-pause and counts its bursts after it', async () => {
    const rp = { w: 100, r: 14, type: 'restpause', act: true, clusters: [{ r: 4, restSec: 15 }, { r: 2, restSec: 15 }] }
    await mount([{ id: '0043', target: { reps: 8 }, sets: [work(8, true), work(8, true), rp] }])
    expect(text('.fa-line')).toBe('Set 3 of 3 · Rest-pause · 100 kg')
    expect(text('.fa-n')).toBe('8')
    await press('Done')
    // The short rest before the first burst, then the burst itself.
    expect(text('.fa-kicker')).toBe('Up next')
    expect(text('.fa-line')).toBe('Burst 1 · 100 kg')
    await press('Skip')
    expect(text('.fa-n')).toBe('4')
    expect(actions.onToggle).not.toHaveBeenCalled()
  })

  it('counts cardio in minutes and shows a carried vest as added load', async () => {
    await mount([{ id: '0685', target: { mode: 'cardio', min: 30, speed: 5, weight: 10 }, sets: [{ min: 30, speed: 5, w: 10 }] }])
    expect(text('.fa-line')).toBe('Set 1 of 1 · +10 kg')
    expect(text('.fa-n')).toBe('30Minutes')
    await press('More')
    expect(actions.onField).toHaveBeenCalledWith(0, 'min', 31)
  })

  it('ticks one side of a per-side row at a time', async () => {
    await mount([{ id: '0043', sets: [{ w: 20, r: 16, sides: { L: { w: 20, r: 8 }, R: { w: 20, r: 8 } } }] }])
    expect(text('.fa-line')).toBe('Left · Set 1 of 1 · 20 kg')
    await press('Done')
    expect(actions.onToggleSide).toHaveBeenCalledWith(0, 'L', expect.any(Function))
  })

  it('counts a rest down with what comes next, and Skip ends it', async () => {
    await mount([{ id: '0043', sets: [work(5, true), work()] }])
    mocks.timer = { left: 90, total: 120 }
    await rerender()
    expect(text('.fa-clock')).toBe('1:30')
    expect(text('.fa-kicker')).toBe('Up next')
    expect(text('.fa-line')).toBe('Set 2 of 2 · 100 kg')
    await press('Skip')
    expect(mocks.skipRest).toHaveBeenCalled()
  })

  it('starts a timed hold, and its Done ends the hold early', async () => {
    await mount([{ id: 'plank', target: { mode: 'time', sec: 45 }, sets: [{ sec: 45 }] }])
    expect(text('.fa-clock')).toBe('0:45')
    await press('Start')
    expect(actions.onStartTimed).toHaveBeenCalledWith(0, expect.any(Function))
    mocks.work = { left: 30, total: 45 }
    await rerender()
    expect(text('.fa-clock')).toBe('0:30')
    await press('Done')
    expect(mocks.finishWorkEarly).toHaveBeenCalled()
  })

  it('offers Finish once every set is done', async () => {
    await mount([{ id: '0043', sets: [work(5, true)] }])
    expect(text('.fa-name')).toBe('All sets done')
    await press('Finish workout')
    expect(props.onFinish).toHaveBeenCalled()
  })

  it('has no music row until music plays, and none when Settings turns it off', async () => {
    await mount([{ id: '0043', sets: [work()] }])
    expect(screen().querySelector('.fa-music')).toBeNull()
    expect(mocks.musicEnabled).toBe(true)
    mocks.S = { ...mocks.S, rackMusic: false }
    await rerender()
    expect(mocks.musicEnabled).toBe(false)
  })

  it('puts play/pause, previous and next under the set and under the rest once music plays', async () => {
    mocks.music = { playing: true, press: vi.fn() }
    await mount([{ id: '0043', sets: [work(5, true), work()] }])
    const row = () => [...screen().querySelectorAll('.fa-music button')].map(b => b.getAttribute('aria-label'))
    expect(row()).toEqual(['Previous track', 'Pause music', 'Next track'])
    expect(screen().lastElementChild.className).toBe('fa-music')   // the last thing, under Done
    await press('Pause music')
    await press('Next track')
    await press('Previous track')
    expect(mocks.music.press.mock.calls.map(c => c[0])).toEqual(['playPause', 'next', 'previous'])
    mocks.music = { playing: false, press: vi.fn() }
    mocks.timer = { left: 90, total: 120 }
    await rerender()
    expect(text('.fa-kicker')).toBe('Up next')
    expect(row()).toEqual(['Previous track', 'Play music', 'Next track'])
  })

  it('asks before Back leaves', async () => {
    await mount([{ id: '0043', sets: [work()] }])
    expect(mocks.back()).toBe(true)
    expect(mocks.confirmSheet).toHaveBeenCalledWith(expect.objectContaining({ title: 'Leave rack mode?' }))
    expect(props.onClose).not.toHaveBeenCalled()
    mocks.confirmSheet.mock.calls[0][0].onConfirm()
    expect(props.onClose).toHaveBeenCalled()
  })
})

describe('FollowAlong: how to load the bar', () => {
  const plates = () => [...screen().querySelectorAll('.plateside b')].map(b => b.textContent)
  const squat = sets => [{ id: '0043', target: { sets: sets.length, reps: 5 }, sets }]

  it('draws one side, and says it to a screen reader only', async () => {
    await mount(squat([work()]))
    expect(plates()).toEqual(['25', '15'])
    expect(screen().querySelector('.fa-load [role=img]').getAttribute('aria-label')).toMatch(/^25 \+ 15 per side/)
    expect(screen().querySelector('.fa-load p')).toBeNull()
  })

  it('uses the exercise’s own setup at its weight', async () => {
    await mount(squat([work()]))
    mocks.S = { ...mocks.S, weightSetups: { '0043': { kg: [[20, 10, 10]], _ts: 1 } } }
    await rerender()
    expect(plates()).toEqual(['20', '10', '10'])
    expect(screen().querySelector('.fa-load p')).toBeNull()
    mocks.S = { ...mocks.S, plates: { kg: { 20: 1, 10: 1, _ts: 1 } } }
    await rerender()
    expect(text('.fa-load p')).toBe('You own too few: 10 kg')
  })

  it('opens Plate loading, also for a cable that shows no plates yet, and never for a hold', async () => {
    await mount([{ id: '0007', target: { sets: 1, reps: 5 }, sets: [work()] }])
    expect(screen().querySelector('.fa-load')).toBeNull()
    await press('Plate loading')
    expect(mocks.barWeightSheet).toHaveBeenCalledWith('0007', expect.objectContaining({ id: '0007' }))
    mocks.S = { ...mocks.S, loadEq: { cable: 'single' } }
    await rerender()
    expect(plates().length).toBeGreaterThan(0)
  })

  it('says so where there are no plates to draw', async () => {
    await mount(squat([{ ...work(), w: 20 }]))
    expect(plates()).toEqual([])
    expect(text('.fa-load p')).toBe('Bar only')
  })

  it('says nothing with the module off, or for an exercise with nothing to load', async () => {
    await mount(squat([work()]))
    mocks.S = { ...mocks.S, modules: { plates: false } }
    await rerender()
    expect(screen().querySelector('.fa-load')).toBeNull()
    await act(async () => { root.unmount() }); root = null
    await mount([{ id: '0294', target: { sets: 1, reps: 5 }, sets: [work()] }])   // a dumbbell, its weight as entered
    expect(screen().querySelector('.fa-load')).toBeNull()
  })
})
