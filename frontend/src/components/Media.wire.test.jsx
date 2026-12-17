// @vitest-environment happy-dom
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

// An exercise with a wireframe script plays the figure where the catalogue's animation and still
// were; one without keeps the catalogue's media (the fallback).
const store = { S: { gifSize: 'full' }, update: vi.fn() }
vi.mock('../store/useStore.js', () => ({ useStore: sel => sel(store) }))
const { default: Media, Thumb } = await import('./Media.jsx')
const { EXIDX } = await import('../lib/exercises.ts')
const { EXERCISES } = await import('../lib/wire/catalog.ts')

const mounted = []
function mount(el) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push({ root, host })
  act(() => root.render(el))
  return { host, root }
}
afterEach(() => { store.S.gifSize = 'full'; act(() => { mounted.splice(0).forEach(({ root, host }) => { root.unmount(); host.remove() }) }) })

const squat = EXIDX['0043']
const plain = Object.values(EXIDX).find(ex => ex.gif && ex.img && !EXERCISES[ex.id])

describe('the wireframe figure in place of the catalogue media', () => {
  it('plays the figure for a scripted exercise, with the same controls', () => {
    const { host } = mount(<Media ex={squat} minimizable />)
    expect(host.querySelector('.exmedia.wire canvas.wirecv')).toBeTruthy()
    expect(host.querySelector('.exmedia img, .exmedia video')).toBeNull()
    expect(host.querySelector('.giftoggle')).toBeTruthy()
    const hint = host.querySelector('.gifhint')
    const before = hint.getAttribute('aria-label')
    act(() => { host.querySelector('.exmedia').click() })
    expect(host.querySelector('.gifhint').getAttribute('aria-label')).not.toBe(before)
  })

  it('keeps the catalogue animation for an exercise without a script', () => {
    const { host } = mount(<Media ex={plain} />)
    expect(host.querySelector('canvas.wirecv')).toBeNull()
    expect(host.querySelector('.exmedia img, .exmedia video')).toBeTruthy()
  })

  it('goes away with the rest of the workout media when that is off', () => {
    store.S.gifSize = 'off'
    const { host } = mount(<Media ex={squat} minimizable />)
    expect(host.querySelector('.exmedia')).toBeNull()
  })

  it('moves in a list where the still was, and the still stays for the rest', () => {
    const a = mount(<Thumb ex={squat} />)
    expect(a.host.querySelector('canvas.thumb.wire-thumb')).toBeTruthy()
    const b = mount(<Thumb ex={plain} />)
    expect(b.host.querySelector('img.thumb')).toBeTruthy()
  })
})
