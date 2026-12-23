import { withEqLoad, dropGrid, defaultLoadKind, loadKindFor as kindOf, loadFor as loadAt, tooFewFor, loadFor, withLoadKind } from './plates.ts'
import { describe, expect, it } from 'vitest'
import { cleanSetup, plateCounts, setupsFor, setupSum, withSetup, withoutSetup, SETUPS_MAX } from './weight-setups.ts'
import { loadText, stackText } from './plate-text.js'
import { ownedWeightsFor } from './dumbbells.ts'
import { mergeStates } from './sync-merge.ts'

const BENCH = '0025', DB_BENCH = '0289', SLED = '0739'
const S = (extra = {}) => ({ unit: 'lb', ...extra })
const saved = (exId, ...lists) => lists.reduce((st, p, i) => ({ ...st, weightSetups: withSetup(st, exId, p, i + 1) }), S())

describe('an exercise’s own setups', () => {
  it('keeps quantities of each plate, heaviest first, one setup per sum', () => {
    let st = saved(BENCH, [10, 45, 45])
    expect(setupsFor(st, BENCH)).toEqual([[45, 45, 10]])
    expect(plateCounts([45, 45, 10])).toEqual([{ w: 45, n: 2 }, { w: 10, n: 1 }])
    expect(stackText([45, 45, 10])).toBe('2 × 45 + 10')
    st = { ...st, weightSetups: withSetup(st, BENCH, [25, 25, 25, 25], 9) }
    expect(setupsFor(st, BENCH)).toEqual([[25, 25, 25, 25]])
    expect(st.weightSetups[BENCH]._ts).toBe(9)
  })
  it('drops junk and never grows past its limit', () => {
    expect(cleanSetup([45, -5, 'x', 2.3, 0, 100])).toEqual([45])
    expect(setupsFor({ unit: 'lb', weightSetups: { [BENCH]: { lb: 'junk' } } }, BENCH)).toEqual([])
    let st = S()
    for (let i = 1; i <= SETUPS_MAX + 5; i++) st = { ...st, weightSetups: withSetup(st, BENCH, Array(i % 20 + 1).fill(i > 19 ? 5 : 2.5), i) }
    expect(setupsFor(st, BENCH).length).toBeLessThanOrEqual(SETUPS_MAX)
  })
  it('is kept per unit: a 45 lb plate is not a kg one', () => {
    const st = saved(BENCH, [45, 25])
    expect(setupsFor({ ...st, unit: 'kg' }, BENCH)).toEqual([])
    const both = { ...st, unit: 'kg', weightSetups: withSetup({ ...st, unit: 'kg' }, BENCH, [20], 5) }
    expect(setupsFor({ ...both, unit: 'lb' }, BENCH)).toEqual([[45, 25]])
  })
  it('a removal wins a sync over the older copy', () => {
    const st = saved(BENCH, [45, 25])
    const gone = { ...st, _ts: 1, weightSetups: withoutSetup(st, BENCH, 70, 50) }
    const old = { ...st, _ts: 99 }
    expect(setupsFor(mergeStates(gone, old), BENCH)).toEqual([])
    expect(setupsFor(mergeStates(old, gone), BENCH)).toEqual([])
  })
})

describe('the load of a set, one side at a time', () => {
  it('shows the saved setup at its weight and works out the rest', () => {
    const st = saved(BENCH, [25, 25, 10])
    expect(loadFor(st, { id: BENCH }, 165)).toMatchObject({ plates: [25, 25, 10], perSide: 60, missing: 0, own: true })
    expect(loadFor(S(), { id: BENCH }, 165)).toMatchObject({ plates: [45, 10, 5], missing: 0 })
    expect(loadText(st, { id: BENCH }, 165, { first: true })).toBe('2 × 25 + 10 per side on a 45 lb bar')
  })
  it('builds on the setup when progression adds a little, and not when it adds a lot', () => {
    const st = saved(BENCH, [25, 25, 10])
    expect(loadFor(st, { id: BENCH }, 170).plates).toEqual([25, 25, 10, 2.5])
    expect(loadFor(st, { id: BENCH }, 315).plates).toEqual([45, 45, 45])
    expect(loadFor(st, { id: BENCH }, 135).plates).toEqual([45])
  })
  it('never tops up with plates the profile has run out of', () => {
    const st = { ...saved(BENCH, [10]), plates: { lb: { 45: 1, 10: 1, 5: 2, _ts: 1 } } }
    expect(loadFor(st, { id: BENCH }, 85).plates).toEqual([10, 5, 5])
  })
  it('follows the bar: the same setup is another total on another bar', () => {
    const st = { ...saved(BENCH, [25, 25, 10]), barWeights: { [BENCH]: 35 } }
    expect(loadFor(st, { id: BENCH }, 155)).toMatchObject({ own: true, plates: [25, 25, 10] })
  })
  it('a single stack is all of it', () => {
    const st = { ...saved(SLED, [45, 45]), loadKind: withLoadKind({}, SLED, 'single', 1) }
    expect(loadText(st, { id: SLED }, 90)).toBe('Load 2 × 45')
  })
})

describe('dumbbells', () => {
  const loadable = (extra = {}) => ({ ...S(), loadKind: withLoadKind({}, DB_BENCH, 'dumbbell', 1), barWeights: { [DB_BENCH]: 5 }, ...extra })
  it('plate-loaded: the plates of one end of one dumbbell', () => {
    const st = loadable({ dbLoad: { [DB_BENCH]: { mode: 'each', _ts: 1 } } })
    expect(loadText(st, { id: DB_BENCH }, 45)).toBe('2 × 10 per side of each dumbbell')
    expect(loadText({ ...st, dbLoad: { [DB_BENCH]: { mode: 'total', _ts: 1 } } }, { id: DB_BENCH }, 90)).toBe('2 × 10 per side of each dumbbell')
    expect(loadText(st, { id: DB_BENCH }, 5)).toBe('No plates')
  })
  it('two dumbbells share the plates: one pair of 10s is one per side for a single dumbbell only', () => {
    const plates = { lb: { 10: 1, 5: 4, _ts: 1 } }
    expect(loadFor(loadable({ plates }), { id: DB_BENCH }, 25).plates).toEqual([5, 5])
    expect(loadFor(loadable({ plates }), { id: DB_BENCH, side: true }, 25).plates).toEqual([10])
  })
  it('are built from plates, not taken off the rack list', () => {
    const st = loadable({ dumbbells: { lb: { weights: [20, 25], _ts: 1 } }, plates: { lb: { 5: 4, _ts: 1 } } })
    expect(ownedWeightsFor(st, { id: DB_BENCH })).toBe(null)
    expect(dropGrid(st, { id: DB_BENCH })(23)).toBe(15)
  })
  it('fixed: what is in each hand, once the profile says what the number means', () => {
    const st = mode => ({ ...S(), dbLoad: { [DB_BENCH]: { mode, _ts: 1 } } })
    expect(loadText(st('total'), { id: DB_BENCH }, 90)).toBe('45 lb in each hand')
    expect(loadText(st('each'), { id: DB_BENCH }, 45)).toBe('45 lb in each hand')
    expect(loadText(st('as'), { id: DB_BENCH }, 45)).toBe('')
    expect(loadText(st('total'), { id: DB_BENCH, side: true }, 45)).toBe('')
    expect(loadText({ ...st('total'), loadKind: withLoadKind({}, DB_BENCH, 'none', 1) }, { id: DB_BENCH }, 90)).toBe('')
  })
})

describe('what loads on plates without being told', () => {
  it('landmines and machines named as plate loaded, on one peg or two', () => {
    expect(kindOf({}, '5074')).toBe('single')    // landmine press
    expect(kindOf({}, '0576')).toBe('pairs')     // lever chest press (plate loaded)
    expect(kindOf({}, '11880')).toBe('single')   // lever t bar close grip row (plate loaded)
    expect(kindOf({}, '2666')).toBe('single')    // lever seated calf raise (plate loaded) v. 2
    expect(kindOf({}, '2974')).toBe('single')    // lever one arm chest press (plate loaded)
    expect(kindOf({}, '0577')).toBe('none')      // lever chest press: may be a pin stack
  })
  it('the user’s own choice wins, and so does a pin stack listed for the machine', () => {
    expect(kindOf({ loadKind: { '0576': { kind: 'none', _ts: 1 } } }, '0576')).toBe('none')
    const S = { unit: 'kg', stackWeights: { '0576': { unit: 'kg', weights: [10, 20, 30], _ts: 1 } } }
    expect(defaultLoadKind(S, '0576')).toBe('none')
  })
})

describe('a setup that needs more plates than you own', () => {
  const S = { unit: 'lb', plates: { lb: { 45: 2, 25: 1, _ts: 1 } }, weightSetups: { '0043': { lb: [[45, 45, 45, 25]], _ts: 1 } } }
  it('is still what the set shows, and names the sizes', () => {
    expect(loadAt(S, { id: '0043' }, 365)).toMatchObject({ own: true, plates: [45, 45, 45, 25], few: [45] })
    expect(tooFewFor(S, { id: '0043' }, [45, 45, 25])).toEqual([])
  })
  it('says nothing for plates nobody counted', () => {
    expect(loadAt({ ...S, plates: undefined }, { id: '0043' }, 365).few).toBeUndefined()
  })
  it('counts a pair as two on one stack, and shares it between two dumbbells', () => {
    const one = { ...S, loadKind: { '0043': { kind: 'single', _ts: 1 } } }
    expect(tooFewFor(one, { id: '0043' }, [45, 45, 45, 45])).toEqual([])
    const bells = { ...S, loadKind: { '0294': { kind: 'dumbbell', _ts: 1 } } }
    expect(tooFewFor(bells, { id: '0294' }, [45, 25])).toEqual([25])
  })
})

describe('plates by equipment, and bars of any weight', () => {
  const cables = withEqLoad({}, 'cable', 'single')
  it('a kind of equipment can be set to take plates; an exercise, a pin stack or its name still win', () => {
    expect(kindOf({}, '0007')).toBe('none')                       // a cable
    expect(kindOf({ loadEq: cables }, '0007')).toBe('single')
    expect(kindOf({ loadEq: cables, loadKind: { '0007': { kind: 'none', _ts: 1 } } }, '0007')).toBe('none')
    expect(kindOf({ loadEq: cables, unit: 'kg', stackWeights: { '0007': { unit: 'kg', weights: [5, 10], _ts: 1 } } }, '0007')).toBe('none')
    const machines = { loadEq: withEqLoad({}, 'leverage machine', 'pairs') }
    expect(kindOf(machines, '0577')).toBe('pairs')
    expect(kindOf(machines, '2666')).toBe('single')               // its name says one peg
    expect(withEqLoad({ loadEq: cables }, 'cable', null)).toEqual({})
    expect(kindOf({ loadEq: { cable: 'dumbbell' } }, '0007')).toBe('none')   // no such thing
  })
  it('the bars go together, a bar of the row or another', () => {
    expect(withEqLoad({}, 'trap bar', 'none')).toEqual({ barbell: 'none', 'olympic barbell': 'none', 'ez barbell': 'none', 'trap bar': 'none' })
  })
  it('counts from a bar of any weight, and says what the plates come to when no plate fits', () => {
    const S = { unit: 'lb', barWeights: { '0043': 33 } }
    expect(loadAt(S, { id: '0043' }, 133)).toMatchObject({ plates: [45, 5], missing: 0 })
    expect(loadAt(S, { id: '0043' }, 135)).toMatchObject({ plates: [45, 5], missing: 1, makes: 133 })
    expect(loadAt({ unit: 'lb', barDefaults: { lb: { barbell: 17.6 } } }, { id: '0043' }, 107.6)).toMatchObject({ plates: [45], missing: 0 })
    expect(loadAt({ unit: 'lb', barWeights: { '0043': 33 } }, { id: '0043' }, 133).makes).toBeUndefined()
  })
  it('warm-ups and drops land on what that bar can hold, and a usual bar keeps its step', () => {
    const grid = dropGrid({ unit: 'lb', barWeights: { '0043': 33 } }, { id: '0043' })
    expect([95, 135].map(grid)).toEqual([93, 133])
    expect(typeof dropGrid({ unit: 'lb', barWeights: { '0043': 35 } }, { id: '0043' })).toBe('number')
    expect(typeof dropGrid({ unit: 'lb' }, { id: '0043' })).toBe('number')
  })
  it('a setup you have not the plates for is nothing to build another weight on', () => {
    const S = { unit: 'lb', plates: { lb: { 45: 2, 25: 1, 10: 2, _ts: 1 } }, weightSetups: { '0043': { lb: [[45, 25, 25]], _ts: 1 } } }
    expect(loadAt(S, { id: '0043' }, 235)).toMatchObject({ own: true, few: [25] })
    expect(loadAt(S, { id: '0043' }, 245).own).toBeUndefined()
  })
})
