import { describe, expect, it } from 'vitest'
import { ALL_EQUIPMENT, ACCESSORIES, GYM_EXTRAS, accessoriesOf, eqAvailable, exAvailable, profileEquipment, ACC_V } from './equipment.js'
import { EXIDX } from './exercises.ts'
import { KIND_IDS } from './machine-kinds.js'

const packs = import.meta.glob('../locales/*.js', { eager: true, import: 'default' })

// A squat rack, a dual cable station and the cable attachments: a gym profile can say it has them,
// and nothing is ever hidden for want of one ("list only, no gating").
const squat = EXIDX['0043']        // barbell full squat
const ropeExt = EXIDX['1724']      // cable rope high pulley overhead tricep extension
const pullUp = EXIDX['0652']       // pull-up
const pulldown = EXIDX['2330']     // cable lat pulldown full range of motion
const catalogue = Object.values(EXIDX)
const shown = equipment => catalogue.filter(e => eqAvailable(equipment, e)).map(e => e.id)

describe('gym extras', () => {
  it('are on the checklist, after the accessories, and are not accessories', () => {
    expect(GYM_EXTRAS).toEqual(['squat rack', 'dual cable station', 'cable rope', 'cable d-handle', 'lat bar'])
    for (const x of GYM_EXTRAS) {
      expect(ALL_EQUIPMENT).toContain(x)
      expect(ACCESSORIES).not.toContain(x)
    }
    expect(ALL_EQUIPMENT.slice(-GYM_EXTRAS.length)).toEqual(GYM_EXTRAS)
    expect(ALL_EQUIPMENT.slice(-GYM_EXTRAS.length - ACCESSORIES.length, -GYM_EXTRAS.length)).toEqual(ACCESSORIES)
  })

  it('no catalogue exercise is tagged with one or needs one', () => {
    for (const e of catalogue) {
      expect(GYM_EXTRAS).not.toContain(e.eq)
      for (const a of accessoriesOf(e)) expect(GYM_EXTRAS).not.toContain(a)
    }
  })

  it('accessoriesOf never returns one, even when the catalogue `nd` names it', () => {
    expect(accessoriesOf({ n: 'bayesian curl', eq: 'cable', nd: [...GYM_EXTRAS] })).toEqual([])
    expect(accessoriesOf({ n: 'rope pushdown', eq: 'cable', nd: ['cable rope', 'bench'] })).toEqual(['bench'])
    expect(accessoriesOf({ n: 'back squat', eq: 'barbell', nd: ['squat rack'] })).toEqual([])
  })

  it('a profile without them sees what it saw before', () => {
    expect(eqAvailable(['barbell'], squat)).toBe(true)
    expect(eqAvailable(['dumbbell'], squat)).toBe(false)
    expect(eqAvailable(['cable'], ropeExt)).toBe(true)
    expect(eqAvailable(['dumbbell'], ropeExt)).toBe(false)
    expect(eqAvailable(['pull-up bar'], pullUp)).toBe(true)
    expect(eqAvailable(['dumbbell'], pullUp)).toBe(false)
    expect(eqAvailable(['cable'], pulldown)).toBe(true)
  })

  it('ticking them changes nothing: the same exercises show with or without', () => {
    const lists = [[], ['dumbbell'], ['barbell', 'bench'], ['cable', 'pull-up bar'], ALL_EQUIPMENT.filter(e => !GYM_EXTRAS.includes(e))]
    for (const have of lists) expect(shown([...have, ...GYM_EXTRAS])).toEqual(shown(have))
    // none of them stands in for what an exercise does need
    expect(eqAvailable(['squat rack'], squat)).toBe(false)
    expect(eqAvailable(['dual cable station', 'cable rope', 'lat bar'], ropeExt)).toBe(false)
    expect(eqAvailable(['lat bar'], pullUp)).toBe(false)
  })

  it('one of your own exercises tagged with one is never hidden', () => {
    const S = { equipFilterOn: true, activeEquipId: 'home', equipProfiles: [{ id: 'home', name: 'Home', equipment: ['dumbbell'], accV: ACC_V }] }
    for (const eq of GYM_EXTRAS) {
      expect(exAvailable(S, { id: 'c-' + eq, n: 'my lift', eq, custom: true })).toBe(true)
      expect(eqAvailable([], { id: 'c-' + eq, n: 'my lift', eq, custom: true })).toBe(true)
      expect(eqAvailable(['dumbbell'], { id: 'c-' + eq, n: 'my lift', eq, custom: true }, [KIND_IDS[0]])).toBe(true)
    }
  })

  it('an old profile is not given them, and a new one starts without them', () => {
    expect(profileEquipment({ equipment: ['barbell'] })).not.toEqual(expect.arrayContaining(['squat rack']))
    for (const x of GYM_EXTRAS) expect(profileEquipment({ equipment: ['barbell'], accV: 0 })).not.toContain(x)
  })

  it('every one has a label in every language pack', () => {
    expect(Object.keys(packs).length).toBeGreaterThan(20)
    for (const [file, pack] of Object.entries(packs)) for (const x of GYM_EXTRAS) expect(pack[x], `${file}: ${x}`).toBeTruthy()
  })
})
