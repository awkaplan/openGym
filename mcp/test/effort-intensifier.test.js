// The calendar's "RIR 1-3" and "set 3 rest-pause": get_routine reads an exercise's effort target
// and its drop-set / rest-pause / cluster back in the words create_routine and update_routine take.
import { describe, test, expect, beforeEach } from 'vitest'
import { z } from 'zod'
import { buildDemoState } from '../../frontend/src/lib/demoSeed.js'
import { _seedStateForTests } from '../src/state.js'
import { TOOLS } from '../src/tools.js'
import { createRoutineTool } from '../src/routine-tools.js'

const byName = Object.fromEntries(TOOLS.map(t => [t.name, t.handler]))
const call = (name, params = {}) => byName[name](params)
const SQUAT = '0025'
let S

beforeEach(() => {
  S = buildDemoState()
  S.unit = 'kg'
  S.routines.push({ id: 'fb', name: 'Full Body A', ex: [
    { id: SQUAT, mode: 'reps', sets: 3, reps: 10, rpeMin: 7, rpeMax: 9, intensifier: { type: 'restpause', on: 'last', totalReps: 6, restSec: 15 } },
    { id: SQUAT, mode: 'reps', sets: 3, reps: 8, rpeMin: 8, rpeMax: 0, intensifier: { type: 'dropset', count: 2, pct: 25 } },
    { id: SQUAT, mode: 'reps', sets: 3, reps: 8, rpeMin: 0, rpeMax: 0, intensifier: { type: 'cluster', size: 3, restSec: 20 } },
  ] })
  _seedStateForTests(S)
})

describe('get_routine', () => {
  test('gives the effort target in both scales and the intensifier in the write tools\' words', () => {
    const [a, b, c] = call('get_routine', { routine_id: 'fb' }).exercises
    expect(a).toMatchObject({ target_rpe: [7, 9], target_rir: [1, 3], intensifier: { type: 'restpause', on: 'last', extra_reps: 6, rest_sec: 15 } })
    expect(b).toMatchObject({ target_rpe: 8, target_rir: 2, intensifier: { type: 'dropset', on: 'every', drops: 2, percent: 25 } })
    expect(c.target_rir).toBeUndefined()
    expect(c.intensifier).toEqual({ type: 'cluster', mini_set_reps: 3, rest_sec: 20 })
  })
})

describe('the write schema', () => {
  const schema = z.object(createRoutineTool.schema)
  test('takes what get_routine gives back', () => {
    const parsed = schema.safeParse({ name: 'X', exercises: [
      { exercise: 'squat', target_rir: [1, 3], intensifier: { type: 'restpause', on: 'last', extra_reps: 6, rest_sec: 15 } },
      { exercise: 'squat', target_rpe: 8, intensifier: 'none' },
      { exercise: 'squat', target_rir: [] },
    ] })
    expect(parsed.success).toBe(true)
  })
  test('turns away an effort off the scale', () => {
    expect(schema.safeParse({ name: 'X', exercises: [{ exercise: 'squat', target_rir: 7 }] }).success).toBe(false)
    expect(schema.safeParse({ name: 'X', exercises: [{ exercise: 'squat', target_rpe: [6, 8, 9] }] }).success).toBe(false)
  })
})
