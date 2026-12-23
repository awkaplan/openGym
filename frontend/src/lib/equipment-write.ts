// Settings, Equipment as something other than a tap changes it: the MCP server's get_equipment,
// set_equipment and set_gym, and the parts of the page the app shares with them (the bench, saving
// and removing a gym). Plates, bars and loading by equipment are in loading-write.ts.
import type { State } from '../types/model.ts'
import type { GymDoc } from '../types/sync.ts'
import { exView } from './ex-unit.js'
import { EXIDX } from './exercises.ts'
import { ACC_V, ALL_EQUIPMENT, BENCH_KINDS, KIT_MAX, benchKindOf, cleanKit, kitOf, newProfile, profileEquipment, withBench } from './equipment.js'
import { KIND_IDS, MACHINE_EQ, machineFields, machinesOf } from './machine-kinds.js'
import { BAND_COLORS, BAND_LEVEL_MAX, BAND_NAME_MAX, MAX_BANDS, bandsOf, cleanBands, newBandId } from './bands.js'
import { canHaveStack, dumbbellsOf, ownsNoDumbbells, stackOf, withDumbbells, withNoDumbbells, withStack } from './dumbbells.ts'
import { gymLabel, gymsOf, switchGym, syncGymInventory } from './gym-inventory.ts'
import { highestStamp } from './sync-merge.ts'
import { platesView, setPlates, type PlatesInput } from './loading-write.ts'

export const GYM_NAME_MAX = 40
export const GYMS_MAX = 20
export const WEIGHTS_LIST_MAX = 100
/** What a gym's `equipment` can list: the checklist of the app's own sheet, machines apart. */
export const GYM_EQUIPMENT: string[] = ALL_EQUIPMENT.filter((e: string) => !MACHINE_EQ.includes(e))
export { BENCH_KINDS, KIND_IDS, KIT_MAX, BAND_COLORS, BAND_LEVEL_MAX, BAND_NAME_MAX, MAX_BANDS }

type Problem = { field: string; problem: string }
type Result = { problems: Problem[] } | { problems?: undefined }
type Unit = 'kg' | 'lb'
type Profile = Record<string, unknown> & { id: string; name: string; equipment: string[] }

const LB_KG = 0.45359237
const unitOf = (S: State): Unit => (S.unit === 'lb' ? 'lb' : 'kg')
const profilesOf = (S: State): Profile[] => gymsOf(S as unknown as GymDoc) as unknown as Profile[]

// ---- shared with the app's own page ----

/** Sets the bench where the Bench row edits it: on the gym that filters, else for the profile. */
export function setBenchKind(S: State, kind: string): void {
  const p = S.equipFilterOn ? profilesOf(S).find(x => x.id === S.activeEquipId) : null
  if (p) { p.equipment = withBench(profileEquipment(p), kind); p.accV = ACC_V }
  // Kept as a value even when it is the default, so the change wins a sync like any setting.
  else S.bench = kind
}

export interface GymFields { name: string; equipment: string[]; machines?: string[] | null; kit?: string[] }
/** Saves a gym as its sheet does: a new one with no `id` (the first becomes the active one). */
export function saveGym(S: State, id: string | null, { name, equipment, machines = null, kit = [] }: GymFields): string | null {
  const fields: { equipment: string[]; machines?: string[] } = machines ? machineFields(equipment, machines) : { equipment }
  const p = id == null ? newProfile(name) as unknown as Profile : profilesOf(S).find(x => x.id === id)
  if (!p) return null
  Object.assign(p, { name, equipment: fields.equipment, accV: ACC_V })
  if (fields.machines && (id != null || fields.machines.length)) p.machines = fields.machines
  if (kit.length) p.kit = kit; else delete p.kit
  if (id == null) {
    S.equipProfiles = [...profilesOf(S), p] as unknown as State['equipProfiles']
    if (!S.activeEquipId) S.activeEquipId = p.id
  }
  return p.id
}

/** Removes a gym. Removing the active one makes the next one active, with its own lists. */
export function removeGym(S: State, id: string): void {
  const rest = profilesOf(S).filter(x => x.id !== id)
  if (S.activeEquipId === id && rest[0]) switchGym(S as unknown as GymDoc, rest[0].id)
  S.equipProfiles = profilesOf(S).filter(x => x.id !== id) as unknown as State['equipProfiles']
  if (S.activeEquipId === id) S.activeEquipId = null
  if (S.invGym === id) delete S.invGym
}

// ---- for the MCP server ----

// One change to the whole document, with the gyms' own lists kept in step as the app's store does
// after each of its own (useStore update). `S` is a copy the caller saves.
function applied(S: State, change: (now: number) => Result): Result {
  const prev = structuredClone(S) as unknown as GymDoc
  const now = Math.max(Date.now(), highestStamp(prev as never) + 1)
  const out = change(now)
  if (!out.problems) syncGymInventory(S as unknown as GymDoc, prev, now)
  return out
}

const gymView = (S: State, p: Profile) => ({
  id: p.id,
  name: gymLabel(p as never),
  ...(p.id === S.activeEquipId ? { active: true } : {}),
  equipment: (profileEquipment(p) as string[]).filter(e => !MACHINE_EQ.includes(e)),
  machines: machinesOf({ ...p, equipment: profileEquipment(p) }) as string[],
  ...(kitOf(p).length ? { kit: kitOf(p) as string[] } : {}),
})

/** The whole Equipment page: what is owned at the gym in use, and the gyms. Weights in `unit`. */
export function equipmentView(S: State, unit: Unit = unitOf(S)) {
  const bells = dumbbellsOf({ unit, dumbbells: S.dumbbells } as State)
  const stacks = Object.keys(S.stackWeights || {}).flatMap(id => {
    const V = exView(S, id) as State
    const weights = stackOf(V, id)
    return weights.length ? [{ exercise_id: id, name: EXIDX[id]?.n || id, unit: unitOf(V), weights }] : []
  })
  return {
    ...platesView(S, unit),
    dumbbells: ownsNoDumbbells(S) ? 'none' : bells.length ? bells : 'any',
    bench: benchKindOf(S) as string,
    bands: (bandsOf(S) as { id: string; name: string; color: string; kg?: number; level?: string }[]).map(({ kg, ...b }) => ({
      ...b, ...(kg ? { resistance: unit === 'lb' ? Math.round(kg / LB_KG * 10) / 10 : kg } : {}),
    })),
    stacks,
    gyms: profilesOf(S).map(p => gymView(S, p)),
    filter_by_equipment: !!S.equipFilterOn,
  }
}

export interface BandInput { id?: string; name: string; color?: string; level?: string; resistance?: number }
export interface EquipmentInput extends PlatesInput {
  standard_plates?: boolean
  dumbbells?: number[] | 'any' | 'none'
  bench?: string
  bands?: BandInput[]
  /** `exercise` is an id here. */
  stack?: { exercise: string; weights: number[] }
  filter_by_equipment?: boolean
}
const EQUIPMENT_FIELDS = ['plates', 'standard_plates', 'dumbbells', 'bench', 'bands', 'stack', 'filter_by_equipment'] as const
const GYM_FIELDS = ['name', 'equipment', 'machines', 'kit', 'active', 'delete'] as const

const badWeights = (list: number[]) => list.some(w => !Number.isFinite(w) || w <= 0 || w >= 1000)

/** Changes what is owned at the gym in use; a field left out stays as it is. */
export function setEquipment(S: State, p: EquipmentInput): Result {
  return applied(S, now => {
    const problems: Problem[] = []
    const bad = (field: string, problem: string) => { problems.push({ field, problem }) }
    if (EQUIPMENT_FIELDS.every(k => p[k] === undefined)) bad('plates', 'nothing to change: give ' + EQUIPMENT_FIELDS.join(', '))
    const unit = p.unit || unitOf(S)

    if (p.plates !== undefined || p.standard_plates) {
      const out = setPlates(S, { unit, plates: p.plates, standard: p.standard_plates }, now)
      if (out.problems) problems.push(...out.problems)
    }
    if (p.dumbbells !== undefined) {
      const list = Array.isArray(p.dumbbells) ? p.dumbbells : []
      if (Array.isArray(p.dumbbells) && !list.length) bad('dumbbells', 'an empty list is unclear: "none" for owning none, "any" for no list')
      if (badWeights(list)) bad('dumbbells', 'weights above 0 and under 1000, each the weight of ONE dumbbell')
      const at = () => ({ unit, dumbbells: S.dumbbells } as State)
      // "None" keeps the list, as the app's switch does: turning it off again brings it back.
      if (p.dumbbells !== 'none') S.dumbbells = withDumbbells(at(), list, now) as State['dumbbells']
      if (p.dumbbells === 'none' || ownsNoDumbbells(S)) S.dumbbells = withNoDumbbells(at(), p.dumbbells === 'none', now) as State['dumbbells']
    }
    if (p.bench !== undefined) setBenchKind(S, p.bench)
    if (p.bands !== undefined) {
      const had = bandsOf(S) as { id: string; name: string; color: string }[]
      const list: Record<string, unknown>[] = []
      p.bands.forEach((b, i) => {
        const name = b.name.trim()
        // A set names its bands by id, so a band that is only sent back has to keep its own.
        const old = b.id !== undefined ? had.find(x => x.id === b.id) : had.find(x => x.name.toLowerCase() === name.toLowerCase())
        if (b.id !== undefined && !old) bad(`bands[${i}].id`, 'no such band; leave the id out for a new one')
        if (!name) bad(`bands[${i}].name`, 'a band needs a name')
        if (list.some(x => x.id === old?.id && old)) bad(`bands[${i}]`, 'this band is already in the list')
        const kg = b.resistance === undefined ? undefined : unit === 'lb' ? b.resistance * LB_KG : b.resistance
        if (kg !== undefined && !(kg > 0 && kg <= 500)) bad(`bands[${i}].resistance`, 'above 0 and at most 500 kg')
        list.push({ id: old?.id ?? newBandId([...had, ...list], now), name, color: b.color ?? old?.color ?? BAND_COLORS[i % BAND_COLORS.length], level: b.level, kg })
      })
      S.bands = cleanBands(list)
    }
    if (p.stack !== undefined) {
      const { exercise, weights } = p.stack
      if (!canHaveStack(exercise)) bad('stack.exercise', 'only a machine, a cable or one of the user’s own exercises has a weight stack')
      if (badWeights(weights)) bad('stack.weights', 'weights above 0 and under 1000')
      S.stackWeights = withStack({ unit: unitOf(exView(S, exercise) as State), stackWeights: S.stackWeights } as State, exercise, weights, now)
    }
    if (p.filter_by_equipment !== undefined) {
      if (!profilesOf(S).length) bad('filter_by_equipment', 'there is no gym to filter by: add one with set_gym')
      S.equipFilterOn = p.filter_by_equipment
    }
    return problems.length ? { problems } : {}
  })
}

export interface GymInput { gym?: string; name?: string; equipment?: string[]; machines?: string[]; kit?: string[]; active?: boolean; delete?: boolean }

/** Adds, changes, activates or removes a gym. `id` in the answer is the gym's, null once removed. */
export function setGym(S: State, p: GymInput): { problems: Problem[] } | { problems?: undefined; id: string | null; gym: string } {
  let id: string | null = null
  let label = ''
  const out = applied(S, now => {
    const fail = (field: string, problem: string): Result => ({ problems: [{ field, problem }] })
    const gyms = profilesOf(S)
    if (GYM_FIELDS.every(k => p[k] === undefined)) return fail('gym', 'nothing to change: give ' + GYM_FIELDS.join(', '))
    let cur: Profile | undefined
    if (p.gym !== undefined) {
      const key = p.gym.trim().toLowerCase()
      const hits = gyms.filter(g => g.id === p.gym)
      const named = hits.length ? hits : gyms.filter(g => gymLabel(g as never).toLowerCase() === key)
      if (named.length !== 1) return fail('gym', named.length ? 'several gyms have this name: use the id from get_equipment' : `no such gym; there ${gyms.length === 1 ? 'is' : 'are'}: ${gyms.map(g => gymLabel(g as never)).join(', ') || 'none yet'}`)
      cur = named[0]
    }
    if (p.delete) {
      if (!cur) return fail('gym', 'name the gym to delete')
      if (GYM_FIELDS.some(k => k !== 'delete' && p[k] !== undefined)) return fail('delete', 'delete takes nothing but gym')
      label = gymLabel(cur as never)
      removeGym(S, cur.id)
      return {}
    }
    const name = p.name === undefined ? cur?.name : p.name.trim()
    if (!name && (!cur || p.name !== undefined)) return fail('name', 'a gym needs a name')
    if (name && gyms.some(g => g !== cur && gymLabel(g as never).toLowerCase() === name.toLowerCase())) return fail('name', 'another gym has this name: pass it as gym to change that one')
    if (!cur && !p.equipment) return fail('equipment', 'a new gym needs the list of what it has: anything left out counts as missing when filtering by equipment')
    if (!cur && gyms.length >= GYMS_MAX) return fail('gym', `at most ${GYMS_MAX} gyms`)
    id = cur?.id ?? null
    if (['name', 'equipment', 'machines', 'kit'].some(k => p[k as keyof GymInput] !== undefined)) {
      const have = cur ? profileEquipment(cur) as string[] : []
      // The machine values follow `machines`; without it a gym keeps the machines it had.
      const equipment = p.equipment ? [...new Set(p.equipment), ...have.filter(e => MACHINE_EQ.includes(e))] : have
      // A bench that tilts is a bench: the app's own Bench row ticks both.
      if (equipment.includes('adjustable bench') && !equipment.includes('bench')) equipment.push('bench')
      id = saveGym(S, id, { name: name ?? '', equipment, machines: p.machines ?? null, kit: p.kit ? cleanKit(p.kit) : cur ? kitOf(cur) : [] })
    }
    // A new gym starts from the lists in use now, and only then can it be switched to.
    if (p.active && id) { syncGymInventory(S as unknown as GymDoc, null, now); switchGym(S as unknown as GymDoc, id, now) }
    else if (p.active === false) return fail('active', 'one gym is always in use: make another one active instead')
    label = gymLabel(profilesOf(S).find(g => g.id === id) as never)
    return {}
  })
  return out.problems ? out : { id, gym: label }
}
