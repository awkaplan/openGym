// get_loading and set_loading: an exercise's bar, how its weight goes on and the user's own setups,
// always one side at a time, against a stand-in api. The rules are frontend/src/lib/loading-write.ts.
import { describe, test, expect, beforeEach } from 'vitest'
import { setLoadingTool } from '../src/loading-tools.js'
import { setEquipmentTool, setGymTool } from '../src/equipment-tools.js'
import { equipmentView, setGym } from '../../frontend/src/lib/equipment-write.ts'
import { exAvailable } from '../../frontend/src/lib/equipment.js'
import { EXIDX } from '../../frontend/src/lib/exercises.ts'
import { loadingOf, loadingView, platesView, setLoading, setPlates } from '../../frontend/src/lib/loading-write.ts'
import { syncGymInventory } from '../../frontend/src/lib/gym-inventory.ts'
import { createExerciseTool, createRoutineTool } from '../src/routine-tools.js'
import { _resetWriteWindow } from '../src/write-tools.js'

function stubApi(doc) {
  const s = { doc: structuredClone(doc), rev: 1, puts: [] }
  const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
  const fetchImpl = async (url, opts = {}) => {
    const path = new URL(url).pathname
    if (path === '/api/me') return json(200, { user: { id: 'u1', name: 'Test' } })
    if (path === '/api/data' && (!opts.method || opts.method === 'GET')) return json(200, { state: s.doc, rev: s.rev })
    if (path === '/api/data' && opts.method === 'PUT') {
      const body = JSON.parse(opts.body)
      if (body.baseRev !== s.rev) return json(409, { state: s.doc, rev: s.rev })
      s.puts.push(body)
      s.doc = body.state
      s.rev++
      return json(200, { ok: true, rev: s.rev })
    }
    return json(404, { error: 'not found' })
  }
  return { s, env: { OPENGYM_URL: 'http://127.0.0.1:3000', OPENGYM_TOKEN: 'tok.secret' }, fetchImpl }
}

const SQUAT = '0043'
const profile = () => ({ unit: 'lb', workouts: [], routines: [], week: {} })
const SETUP = { plates: [{ weight: 45 }, { weight: 25, count: 2 }] }
const ONE_SIDE = [{ weight: 45, count: 1 }, { weight: 25, count: 2 }]

describe('set_loading', () => {
  beforeEach(() => _resetWriteWindow())

  test('saves a setup as one side, and answers with the total it comes to', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const res = await setLoadingTool.handler({ exercise: SQUAT, setups: [SETUP] }, { env, fetchImpl })
    expect(res).toMatchObject({
      saved: true, exercise_id: SQUAT, loading: 'per_side', unit: 'lb', base_weight: 45,
      setups: [{ weight: 235, one_side: ONE_SIDE, text: '45 + 2 × 25' }],
    })
    expect(s.puts).toHaveLength(1)
    expect(s.doc.weightSetups[SQUAT]).toEqual({ lb: [[45, 25, 25]], _ts: expect.any(Number) })
  })

  test('dry_run shows it and saves nothing', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const res = await setLoadingTool.handler({ exercise: SQUAT, setups: [SETUP], dry_run: true }, { env, fetchImpl })
    expect(res).toMatchObject({ saved: false, dry_run: true, would_save: { setups: [{ weight: 235 }] } })
    expect(s.puts).toHaveLength(0)
  })

  test('refuses what the app could not hold, and saves nothing', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const ask = p => setLoadingTool.handler(p, { env, fetchImpl })
    expect((await ask({ exercise: SQUAT })).problems[0].field).toBe('loading')
    expect((await ask({ exercise: SQUAT, setups: [{ plates: [{ weight: 45.1 }] }] })).problems[0].field).toBe('setups[0].plates')
    expect((await ask({ exercise: SQUAT, setups: [SETUP, { plates: [{ weight: 95 }] }] })).problems[0].field).toBe('setups[1]')
    expect((await ask({ exercise: SQUAT, loading: 'loadable_dumbbell' })).problems[0].field).toBe('loading')
    expect((await ask({ exercise: 'no such lift at all' })).problems[0].field).toBe('exercise')
    expect(s.puts).toHaveLength(0)
  })

  test('a list replaces the one before, and [] clears it', () => {
    const S = profile()
    setLoading(S, SQUAT, { setups: [SETUP] }, 1)
    setLoading(S, SQUAT, { setups: [{ plates: [{ weight: 45 }] }] }, 2)
    expect(loadingView(S, { id: SQUAT }).setups.map(x => x.weight)).toEqual([135])
    setLoading(S, SQUAT, { setups: [] }, 3)
    expect(loadingView(S, { id: SQUAT }).setups).toEqual([])
  })
})

describe('get_loading', () => {
  test('one side for a weight, the setup named, and null where there is nothing to load', () => {
    const S = profile()
    expect(loadingOf(S, { id: SQUAT }, 225)).toMatchObject({ one_side: [{ weight: 45, count: 2 }] })
    setLoading(S, SQUAT, { setups: [SETUP] }, 1)
    expect(loadingOf(S, { id: SQUAT }, 235)).toMatchObject({ one_side: ONE_SIDE, source: 'setup' })
    expect(loadingOf(S, { id: '0294' }, 50)).toBeNull()
  })
})

describe('the plan reads', () => {
  test('a routine answers with the plates its sets open at', async () => {
    _resetWriteWindow()
    const { env, fetchImpl } = stubApi(profile())
    const res = await createRoutineTool.handler({ name: 'Legs', exercises: [{ exercise: SQUAT, sets: 2, reps: 5, weight: 225 }] }, { env, fetchImpl })
    expect(res.saved).toBe(true)
    expect(JSON.stringify(res)).toContain('2 × 45 per side')
  })
})

describe('set_equipment: the plates owned', () => {
  beforeEach(() => _resetWriteWindow())
  const HOME = [{ weight: 45, pairs: 1 }, { weight: 25, pairs: 2 }]

  test('the list replaces the one before, and automatic loading keeps to it', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    expect(platesView(s.doc)).toMatchObject({ unit: 'lb', source: 'standard' })
    const res = await setEquipmentTool.handler({ plates: HOME }, { env, fetchImpl })
    expect(res).toMatchObject({ saved: true, unit: 'lb', source: 'own', plates: HOME })
    expect(loadingOf(s.doc, { id: SQUAT }, 235)).toMatchObject({ one_side: ONE_SIDE, source: 'automatic' })
    expect(loadingOf(s.doc, { id: SQUAT }, 325)).toMatchObject({ short_by: 45 })
    // A setup still wins, and says which plates are not there.
    setLoading(s.doc, SQUAT, { setups: [{ plates: [{ weight: 45, count: 3 }] }] })
    expect(loadingOf(s.doc, { id: SQUAT }, 315)).toMatchObject({ source: 'setup', own_too_few: [45] })
    expect(loadingView(s.doc, { id: SQUAT }).setups[0].own_too_few).toEqual([45])
  })

  test('none, the standard set again, and the other unit left alone', () => {
    const S = { ...profile(), plates: { kg: { 20: 2, _ts: 5 } } }
    setPlates(S, { plates: [] }, 10)
    expect(platesView(S)).toMatchObject({ source: 'own', plates: [] })
    setPlates(S, { standard: true }, 10)
    expect(platesView(S).source).toBe('standard')
    expect(S.plates.lb._ts).toBe(11)   // after the change before it, whatever the clock says
    expect(S.plates.kg).toEqual({ 20: 2, _ts: 5 })
  })

  test('refuses a list the app could not hold', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const ask = p => setEquipmentTool.handler(p, { env, fetchImpl })
    expect((await ask({})).problems[0].field).toBe('plates')
    expect((await ask({ plates: HOME, standard_plates: true })).problems[0].field).toBe('plates')
    expect((await ask({ plates: [{ weight: 45.1, pairs: 1 }] })).problems[0].field).toBe('plates[0].weight')
    expect((await ask({ plates: [HOME[0], HOME[0]] })).problems[0].field).toBe('plates[1]')
    expect(s.puts).toHaveLength(0)
  })

  test('with several gyms, the app gives the list to the gym in use and to no other', () => {
    const start = syncGymInventory({ ...profile(), activeEquipId: 'home', equipProfiles: [{ id: 'home', name: 'Home', equipment: [] }, { id: 'big', name: 'Big gym', equipment: [] }] }, null, 1000)
    const S = structuredClone(start)
    setPlates(S, { plates: HOME }, 2000)
    expect(platesView(S).gym).toBe('Home')
    const after = syncGymInventory(structuredClone(S), S, 3000)
    expect(after.plates.lb).toMatchObject({ 45: 1, 25: 2 })
    expect(after.equipProfiles[0].plates.lb).toMatchObject({ 45: 1, 25: 2 })
    expect(after.equipProfiles[1].plates?.lb).toBeUndefined()
  })
})

describe('set_loading for a kind of equipment, and create_exercise with its loading', () => {
  beforeEach(() => _resetWriteWindow())
  test('cables on one stack, and a bar of any weight', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const ask = p => setLoadingTool.handler(p, { env, fetchImpl })
    expect(await ask({ equipment: 'cable', loading: 'single_stack' })).toMatchObject({ saved: true, equipment: 'cable', loading: 'single_stack' })
    expect(loadingOf(s.doc, { id: '0007' }, 70)).toMatchObject({ one_side: [{ weight: 45, count: 1 }, { weight: 25, count: 1 }] })
    expect(await ask({ equipment: 'barbell', base_weight: 33 })).toMatchObject({ saved: true, base_weight: 33 })
    expect(loadingOf(s.doc, { id: SQUAT }, 135)).toMatchObject({ short_by: 1, plates_make: 133 })
    expect(platesView(s.doc)).toMatchObject({ bars: { barbell: 33 }, loading_by_equipment: { cable: 'single_stack' } })
    expect((await ask({ equipment: 'cable', loading: 'loadable_dumbbell' })).problems[0].field).toBe('loading')
    expect((await ask({ equipment: 'cable', base_weight: 5 })).problems[0].field).toBe('base_weight')
    expect((await ask({ equipment: 'cable', exercise: SQUAT, loading: 'none' })).problems[0].field).toBe('exercise')
    expect((await ask({ loading: 'none' })).problems[0].field).toBe('exercise')
    expect(s.puts).toHaveLength(2)
  })
  test('an exercise of your own is made with it', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const res = await createExerciseTool.handler({ name: 'Garage cable tower row', body_part: 'back', equipment: 'cable', loading: 'single_stack', base_weight: 7 }, { env, fetchImpl })
    expect(res.saved).toBe(true)
    expect(s.doc.loadKind[res.exercise.id]).toMatchObject({ kind: 'single' })
    expect(s.doc.barWeights[res.exercise.id]).toBe(7)
  })
})

describe('set_equipment and set_gym: the rest of the Equipment page', () => {
  beforeEach(() => _resetWriteWindow())
  const LEG_PRESS = Object.values(EXIDX).find(e => e.eq === 'sled machine').id

  test('several things in one save, and what is left out stays', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const ask = p => setEquipmentTool.handler(p, { env, fetchImpl })
    const res = await ask({
      plates: [{ weight: 45, pairs: 2 }], dumbbells: [50, 20, 35], bench: 'flat',
      bands: [{ name: 'Red', resistance: 22 }, { name: 'Black', level: 'Heavy' }], stack: { exercise: LEG_PRESS, weights: [90, 70, 110] },
    })
    expect(res).toMatchObject({
      saved: true, plates: [{ weight: 45, pairs: 2 }], dumbbells: [20, 35, 50], bench: 'flat',
      bands: [{ name: 'Red', resistance: 22 }, { name: 'Black', level: 'Heavy' }], stacks: [{ exercise_id: LEG_PRESS, unit: 'lb', weights: [70, 90, 110] }],
    })
    expect(s.puts).toHaveLength(1)
    expect(await ask({ dumbbells: 'none' })).toMatchObject({ dumbbells: 'none', bench: 'flat', plates: [{ weight: 45 }] })
    expect(await ask({ dumbbells: 'any' })).toMatchObject({ dumbbells: 'any' })
  })

  test('a band sent back or renamed keeps the id its logged sets name', async () => {
    const { s, env, fetchImpl } = stubApi({ ...profile(), bands: [{ id: 'b-red', name: 'Red', color: '#eb5757', kg: 10 }] })
    const ask = bands => setEquipmentTool.handler({ bands }, { env, fetchImpl })
    await ask([{ name: 'red' }, { name: 'Blue' }])
    expect(s.doc.bands[0]).toMatchObject({ id: 'b-red', color: '#eb5757' })
    expect(s.doc.bands[1].id).not.toBe('b-red')
    await ask([{ id: 'b-red', name: 'Light' }])
    expect(s.doc.bands).toEqual([{ id: 'b-red', name: 'Light', color: '#eb5757' }])
    expect((await ask([{ id: 'nope', name: 'X' }])).problems[0].field).toBe('bands[0].id')
  })

  test('refuses what makes no sense, and saves nothing', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const field = async p => (await setEquipmentTool.handler(p, { env, fetchImpl })).problems[0].field
    expect(await field({ dumbbells: [] })).toBe('dumbbells')
    expect(await field({ stack: { exercise: SQUAT, weights: [10] } })).toBe('stack.exercise')
    expect(await field({ filter_by_equipment: true })).toBe('filter_by_equipment')
    const gym = async p => (await setGymTool.handler(p, { env, fetchImpl })).problems[0].field
    expect(await gym({ name: 'Home' })).toBe('equipment')
    expect(await gym({ gym: 'Nowhere', active: true })).toBe('gym')
    expect(await gym({ delete: true })).toBe('gym')
    expect(s.puts).toHaveLength(0)
  })

  test('gyms: each keeps its own plates through a switch, filters, and goes', async () => {
    const { s, env, fetchImpl } = stubApi(profile())
    const eq = p => setEquipmentTool.handler(p, { env, fetchImpl })
    const gym = p => setGymTool.handler(p, { env, fetchImpl })
    await eq({ plates: [{ weight: 45, pairs: 1 }] })
    const home = await gym({ name: 'Home', equipment: ['barbell', 'adjustable bench'], machines: [] })
    expect(home.equipment.gyms).toMatchObject([{ name: 'Home', active: true, equipment: ['barbell', 'adjustable bench', 'bench'], machines: [] }])
    await gym({ name: 'Work', equipment: ['barbell', 'dumbbell'], machines: ['leg-press'], kit: ['Sandbag'], active: true })
    await eq({ plates: [{ weight: 45, pairs: 5 }], filter_by_equipment: true })
    expect(equipmentView(s.doc)).toMatchObject({ gym: 'Work', plates: [{ weight: 45, pairs: 5 }] })
    const back = await gym({ gym: 'home', active: true })
    expect(back.equipment).toMatchObject({ gym: 'Home', plates: [{ weight: 45, pairs: 1 }], filter_by_equipment: true })
    expect(exAvailable(s.doc, EXIDX['0294'])).toBe(false)   // Home has no dumbbells
    // The app's own pass over the document finds nothing left to put right.
    const app = syncGymInventory(structuredClone(s.doc), s.doc, Date.now() + 1000)
    expect(equipmentView(app)).toEqual(equipmentView(s.doc))
    // Filling one field leaves the rest of the gym alone.
    await gym({ gym: 'Work', name: 'Office' })
    expect(equipmentView(s.doc).gyms[1]).toMatchObject({ name: 'Office', kit: ['Sandbag'], machines: ['leg-press'] })
    expect((await gym({ gym: 'Office', name: 'Home' })).problems[0].field).toBe('name')
    expect(await gym({ gym: 'Home', delete: true })).toMatchObject({ saved: true, deleted: 'Home', equipment: { gym: 'Office', plates: [{ weight: 45, pairs: 5 }] } })
    expect(s.doc.equipProfiles).toHaveLength(1)
  })

  test('while a gym filters, the bench is that gym’s', async () => {
    const S = profile()
    setGym(S, { name: 'Home', equipment: ['barbell', 'bench', 'adjustable bench'] })
    const { s, env, fetchImpl } = stubApi({ ...S, equipFilterOn: true })
    expect(await setEquipmentTool.handler({ bench: 'none' }, { env, fetchImpl })).toMatchObject({ bench: 'none', gyms: [{ equipment: ['barbell'] }] })
    expect(s.doc.bench).toBeUndefined()
  })
})
