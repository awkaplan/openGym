import { describe, expect, it } from 'vitest'
import { weeklyWeights, weighInTime } from './bodyweight.js'
import { stampChange } from './sync-merge.js'

// Discord 'Weight': every weigh-in, week by week, with the week's mean.
describe('weeklyWeights', () => {
  // 2026-09-07 is a Monday, 2026-09-13 the Sunday after it.
  const log = [
    { d: '2026-09-01', w: 81 },
    { d: '2026-09-03', w: 80 },
    { d: '2026-09-07', w: 80.5 },
    { d: '2026-09-09', w: 79.5 },
    { d: '2026-09-13', w: 79 },
  ]

  it('groups by the profile\'s week, newest week and newest weigh-in first, with means and changes', () => {
    const weeks = weeklyWeights(log, 1)
    expect(weeks.map(w => w.key)).toEqual(['2026-09-07', '2026-08-31'])
    expect(weeks[0]).toMatchObject({ n: 3, avg: 79.66666666666667 })
    expect(weeks[0].entries.map(b => b.d)).toEqual(['2026-09-13', '2026-09-09', '2026-09-07'])
    expect(weeks[1]).toMatchObject({ n: 2, avg: 80.5, delta: null })
    expect(weeks[0].delta).toBeCloseTo(-0.8333, 3)
  })

  it('moves the boundary with a Sunday week start', () => {
    const weeks = weeklyWeights(log, 0)
    expect(weeks.map(w => [w.key, w.n])).toEqual([['2026-09-13', 1], ['2026-09-06', 2], ['2026-08-30', 2]])
  })

  it('compares with the last week that has weigh-ins, not the calendar week before', () => {
    const weeks = weeklyWeights([{ d: '2026-08-03', w: 82 }, { d: '2026-09-07', w: 80 }], 1)
    expect(weeks[0].delta).toBe(-2)
  })

  it('does not rely on the stored order and skips entries it cannot place', () => {
    const weeks = weeklyWeights([{ d: '2026-09-09', w: 79 }, { d: '2026-09-07', w: 81 }, { w: 70 }, { d: '2026-09-08', w: 0 }, null], 1)
    expect(weeks).toHaveLength(1)
    expect(weeks[0]).toMatchObject({ n: 2, avg: 80 })
    expect(weeks[0].entries.map(b => b.d)).toEqual(['2026-09-09', '2026-09-07'])
    expect(weeklyWeights(undefined, 1)).toEqual([])
  })
})

describe('weighInTime', () => {
  const at = (d, h) => new Date(`2026-09-${d}T${String(h).padStart(2, '0')}:00:00`).getTime()

  it('is the time it was typed when that was on its day', () => {
    expect(weighInTime({ d: '2026-09-18', w: 80, t: at(18, 7) })).toBe(at(18, 7))
  })

  it('is midday of its day when it was saved on another day', () => {
    expect(weighInTime({ d: '2026-09-18', w: 80, t: at(20, 21) })).toBe(at(18, 12))
    expect(weighInTime({ d: '2026-09-18', w: 80 })).toBe(at(18, 12))
  })

  it('takes a Health Connect reading time over the save stamp', () => {
    expect(weighInTime({ d: '2026-09-18', w: 80, t: at(18, 22), at: at(18, 6), src: 'hc' })).toBe(at(18, 6))
  })

  it('a month read in today stays on its own days once the store has stamped it', () => {
    // What the import's update does to `t`: every new entry takes the time of the change.
    const read = [16, 17, 18].map(d => ({ d: `2026-09-${d}`, w: 80, t: at(d, 7), at: at(d, 7), src: 'hc' }))
    const next = { bodyweight: structuredClone(read) }
    stampChange({ bodyweight: [] }, next, at(20, 9))
    expect(next.bodyweight.map(b => b.t)).toEqual([at(20, 9), at(20, 9), at(20, 9)])
    expect(next.bodyweight.map(weighInTime)).toEqual([at(16, 7), at(17, 7), at(18, 7)])
  })
})
