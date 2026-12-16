import { describe, expect, test } from 'vitest'
import { carriedFrom, carriedOf, cleanCarried, carriedMax } from './carried-load.ts'
import { buildSets, setLabel, exLine } from './history.ts'
import { completedVolumeOf } from './workout-model.ts'

const EMPTY = { workouts: [], routines: [] }
const WALK = { id: 'walking', mode: 'cardio', sets: 1, min: 45, speed: 5.5, weight: 10 }

describe('a load carried through cardio', () => {
  test('cleaned to a tenth, nothing below 0, capped at a heavy ruck', () => {
    expect(cleanCarried(9.96, 'kg')).toBe(10)
    expect(cleanCarried('-3', 'kg')).toBe(0)
    expect(cleanCarried('x', 'kg')).toBe(0)
    expect(cleanCarried(500, 'lb')).toBe(carriedMax('lb'))
  })
  test('a new row carries last time\'s load, else the plan\'s; none adds no field', () => {
    expect(carriedFrom({ w: 12 }, { weight: 10 })).toEqual({ w: 12 })
    expect(carriedFrom({ w: 0 }, { weight: 10 })).toEqual({ w: 10 })
    expect(carriedFrom(null, {})).toEqual({})
    expect(carriedOf([{ w: 0 }, { w: 15 }], { weight: 10 })).toBe(15)
    expect(carriedOf([], { weight: 10 })).toBe(10)
  })
  test('buildSets puts the planned vest on each cardio row', () => {
    const rows = buildSets(EMPTY, { ...WALK, sets: 2 })
    expect(rows.map(r => r.w)).toEqual([10, 10])
    expect(buildSets(EMPTY, { ...WALK, weight: 0 })[0].w).toBeUndefined()
  })
  test('the set and the plan line say it; volume does not count it', () => {
    const row = { min: 45, speed: 5.5, w: 10, done: true }
    expect(setLabel('walking', row, WALK, 'kmh', 'kg')).toContain('+10 kg')
    expect(setLabel('walking', { min: 45, speed: 5.5, done: true }, WALK, 'kmh', 'kg')).not.toContain('+')
    expect(exLine(WALK, 'kg')).toContain('+10 kg')
    expect(completedVolumeOf(row)).toBe(0)
  })
})
