import { describe, test, expect } from 'vitest'
import { cleanRpe, effortTargetOf, effortTargetFields, effortTargetIn, effortTargetLabel, rirToRpe, EFFORT_TARGET_PRESETS } from './effort-target.ts'

describe('effort target on an exercise', () => {
  test('stored as RPE on the app\'s scale, snapped to half steps', () => {
    expect(cleanRpe(8)).toBe(8)
    expect(cleanRpe(7.3)).toBe(7.5)
    expect(cleanRpe('9')).toBe(9)
    for (const bad of [5.5, 10.5, 0, null, undefined, '', 'hard', NaN]) expect(cleanRpe(bad)).toBeNull()
  })
  test('a single value, a range in either order, and none', () => {
    expect(effortTargetOf({ rpeMin: 8 })).toEqual({ rpeMin: 8, rpeMax: 8 })
    expect(effortTargetOf({ rpeMin: 9, rpeMax: 7 })).toEqual({ rpeMin: 7, rpeMax: 9 })
    expect(effortTargetOf({ rpeMax: 8 })).toEqual({ rpeMin: 8, rpeMax: 8 })
    expect(effortTargetOf({ rpeMin: 0, rpeMax: 0 })).toBeNull()
    expect(effortTargetOf({})).toBeNull()
    expect(effortTargetOf(null)).toBeNull()
  })
  test('what a slot stores: no rpeMax for one value, 0 and 0 to clear', () => {
    expect(effortTargetFields({ rpeMin: 8, rpeMax: 8 })).toEqual({ rpeMin: 8, rpeMax: 0 })
    expect(effortTargetFields({ rpeMin: 7, rpeMax: 9 })).toEqual({ rpeMin: 7, rpeMax: 9 })
    expect(effortTargetFields(null)).toEqual({ rpeMin: 0, rpeMax: 0 })
  })
  test('read in the scale the profile logs: RPE 7 to 9 is RIR 1 to 3', () => {
    expect(effortTargetIn({ rpeMin: 7, rpeMax: 9 }, 'rir')).toEqual({ k: 'RIR', lo: 1, hi: 3 })
    expect(effortTargetIn({ rpeMin: 7, rpeMax: 9 }, 'rpe')).toEqual({ k: 'RPE', lo: 7, hi: 9 })
    expect(effortTargetLabel({ rpeMin: 7, rpeMax: 9 }, 'rir')).toBe('RIR 1–3')
    expect(effortTargetLabel({ rpeMin: 8 }, 'rir')).toBe('RIR 2')
    expect(effortTargetLabel({ rpeMin: 8.5 }, 'rpe')).toBe('RPE 8.5')
    // A profile that logs no effort still sees the plan, in RPE.
    expect(effortTargetLabel({ rpeMin: 8 }, 'none')).toBe('RPE 8')
    expect(effortTargetLabel({}, 'rir')).toBe('')
  })
  test('the editor\'s presets are valid targets, RIR 0 to 4', () => {
    expect(rirToRpe(2)).toBe(8)
    for (const [lo, hi] of EFFORT_TARGET_PRESETS) expect(effortTargetOf({ rpeMin: lo, rpeMax: hi })).toEqual({ rpeMin: lo, rpeMax: hi })
    expect(EFFORT_TARGET_PRESETS.map(([lo, hi]) => effortTargetLabel({ rpeMin: lo, rpeMax: hi }, 'rir'))).toContain('RIR 1–3')
  })
})
