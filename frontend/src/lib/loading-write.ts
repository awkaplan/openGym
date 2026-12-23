// An exercise's loading as the MCP server reads and changes it: how the weight goes on (S.loadKind),
// the bar or handle under it (S.barWeights) and the saved setups (S.weightSetups). The three things
// Plate loading edits in the app (sheets.jsx BarWeightEditor), through the same writers. Weights are
// in the exercise's own unit (lib/ex-unit.js), which every answer names.
import type { ExerciseCfg } from '../types/training.ts'
import type { State } from '../types/model.ts'
import { exView, storedBar } from './ex-unit.js'
import { BAR_TYPES, barTypeWeight, hasBarOverride, usesBar, withBarDefault } from './bar.ts'
import { ownedKindFor } from './dumbbells.ts'
import { baseWeightFor, isPlateSize, loadFor, loadFrame, defaultLoadKind, withLoadKind, tooFewFor, inventoryFor, ownsPlates, withPlateList, withStandardPlates, LOAD_EQ_ROWS, eqLoadKind, withEqLoad } from './plates.ts'
import { gymsOf, gymLabel } from './gym-inventory.ts'
import { loadText, stackText } from './plate-text.js'
import { plateCounts, setupSum, setupsFor, withSetup, withoutSetup, SETUPS_MAX, SETUP_PLATES_MAX } from './weight-setups.ts'

/** The loading kinds in the tools' words, by what the app stores. */
export const LOADINGS = { pairs: 'per_side', single: 'single_stack', dumbbell: 'loadable_dumbbell', none: 'none' } as const
export const LOADING_INPUTS = [...Object.values(LOADINGS), 'default'] as const

interface PlateInput { weight: number; count?: number }
export interface LoadingInput {
  loading?: (typeof LOADING_INPUTS)[number]
  /** The bar, the empty handle of one dumbbell or the machine itself; null goes back to the default. */
  base_weight?: number | null
  /** Every setup the exercise keeps, each the plates of one side. Replaces what it had. */
  setups?: { plates: PlateInput[] }[]
}
type Problem = { field: string; problem: string }

const countsOf = (plates: number[]) => plateCounts(plates).map(p => ({ weight: p.w, count: p.n }))

/** One weight of an exercise as plates on ONE side, or null when there is nothing to load. `S` is the stored state. */
export function loadingOf(S: State, cfg: ExerciseCfg, weight: number) {
  const V = exView(S, cfg.id)
  const L = loadFor(V, cfg, weight)
  if (!L) return null
  return {
    weight,
    text: loadText(V, cfg, weight, { first: true }) as string,
    ...(L.kind === 'hands' ? { each_hand: L.each } : { one_side: countsOf(L.plates) }),
    ...(L.plates.length ? { source: L.own ? 'setup' : 'automatic' } : {}),
    ...(L.few ? { own_too_few: L.few } : {}),
    ...(L.missing > 0 ? { short_by: L.missing } : {}),
    ...(L.makes ? { plates_make: L.makes } : {}),
  }
}

const few = (sizes: number[]) => (sizes.length ? { own_too_few: sizes } : {})

/** How an exercise is loaded, its setups each with the weight it comes to. */
export function loadingView(S: State, cfg: ExerciseCfg) {
  const V = exView(S, cfg.id)
  const { kind, base, ends, bells } = loadFrame(V, cfg)
  return {
    loading: LOADINGS[kind],
    unit: V.unit === 'lb' ? 'lb' : 'kg',
    ...(kind !== 'none' ? {
      base_weight: baseWeightFor(V, cfg.id),
      base_weight_source: hasBarOverride(V, cfg.id as string) ? 'exercise' : 'default',
    } : {}),
    ...(kind === 'dumbbell' ? { dumbbells: bells } : {}),
    ...(ownedKindFor(V, cfg) === 'stack' ? { weight_stack: true } : {}),
    setups: setupsFor(V, cfg.id).map(p => ({
      weight: Math.round((base + ends * setupSum(p)) * 100) / 100,
      one_side: countsOf(p),
      text: stackText(p) as string,
      ...few(tooFewFor(V, cfg, p)),
    })),
  }
}

/** Changes the loading of `exId` in `S` (a copy the caller saves), or says what is wrong and changes nothing. */
export function setLoading(S: State, exId: string, p: LoadingInput, now: number = Date.now()): { problems: Problem[] } | { problems?: undefined } {
  const problems: Problem[] = []
  if (p.loading === undefined && p.base_weight === undefined && p.setups === undefined) problems.push({ field: 'loading', problem: 'nothing to change: give loading, base_weight or setups' })
  const lists = (p.setups || []).map((s, i) => {
    const plates = (s.plates || []).flatMap(x => Array<number>(Math.min(x.count ?? 1, SETUP_PLATES_MAX + 1)).fill(x.weight))
    if (!plates.length) problems.push({ field: `setups[${i}].plates`, problem: 'a setup needs at least one plate' })
    if (plates.some(w => !isPlateSize(w))) problems.push({ field: `setups[${i}].plates`, problem: 'plates come in steps of 0.25, under 100' })
    if (plates.length > SETUP_PLATES_MAX) problems.push({ field: `setups[${i}].plates`, problem: `at most ${SETUP_PLATES_MAX} plates on one side` })
    return plates
  })
  if (lists.length > SETUPS_MAX) problems.push({ field: 'setups', problem: `at most ${SETUPS_MAX} setups` })
  const sums = lists.map(setupSum)
  sums.forEach((n, i) => { if (sums.indexOf(n) !== i) problems.push({ field: `setups[${i}]`, problem: 'weighs the same as another setup; an exercise keeps one per weight' }) })
  if (p.loading === 'loadable_dumbbell' && usesBar(exId)) problems.push({ field: 'loading', problem: 'this exercise is done with a bar: use per_side' })
  if (problems.length) return { problems }

  if (p.loading !== undefined) {
    const kind = (Object.keys(LOADINGS) as (keyof typeof LOADINGS)[]).find(k => LOADINGS[k] === p.loading) ?? null
    // Restating the equipment's own loading leaves the exercise on it, as the app's editor does.
    S.loadKind = withLoadKind(S.loadKind, exId, kind === defaultLoadKind(S, exId) ? null : kind, now)
  }
  if (p.base_weight !== undefined) {
    // An explicit 0 means "no bar", which only a bar exercise can say; elsewhere 0 is the default.
    const bars = { ...(S.barWeights || {}) }
    if (p.base_weight === null || (p.base_weight === 0 && !usesBar(exId))) delete bars[exId]
    else bars[exId] = p.base_weight === 0 ? 0 : storedBar(S, exId, p.base_weight)
    S.barWeights = bars
  }
  if (p.setups !== undefined) {
    const unit = exView(S, exId).unit
    const at = () => ({ unit, weightSetups: S.weightSetups })
    for (const old of setupsFor(at(), exId)) S.weightSetups = withoutSetup(at(), exId, setupSum(old), now)
    for (const plates of lists) S.weightSetups = withSetup(at(), exId, plates, now)
  }
  return {}
}

// ---- the plates the profile owns (Settings, Equipment, Plates) ----
export const PAIRS_MAX = 99
export interface PlatesInput {
  unit?: 'kg' | 'lb'
  /** Every size owned, in pairs. Replaces the list; [] is "none". */
  plates?: { weight: number; pairs: number }[]
  /** Back to the standard set. */
  standard?: boolean
}
const unitFor = (S: State, unit?: string) => (unit === 'kg' || unit === 'lb' ? unit : S.unit === 'lb' ? 'lb' : 'kg')

/** The plates automatic loading works with, at the gym in use when the profile has several. */
export function platesView(S: State, unit?: 'kg' | 'lb') {
  const V = { unit: unitFor(S, unit), plates: S.plates } as Partial<State>
  // S.plates is the copy of the gym `invGym` names (lib/gym-inventory.ts).
  const gyms = gymsOf(S)
  const gym = gyms.find(p => p.id === (S.invGym ?? S.activeEquipId))
  return {
    unit: V.unit,
    ...(gym ? { gym: gymLabel(gym) } : {}),
    source: ownsPlates(V) ? 'own' : 'standard',
    plates: inventoryFor(V).map(p => ({ weight: p.w, pairs: p.n })),
    // What each kind of bar weighs, and the equipment set to load another way than usual.
    bars: Object.fromEntries(BAR_TYPES.map(eq => [eq, barTypeWeight({ unit: V.unit, barDefaults: S.barDefaults } as State, eq)])),
    loading_by_equipment: Object.fromEntries(LOAD_EQ_ROWS.flatMap(r => r.eqs).filter(eq => eqLoadKind(S, eq)).map(eq => [eq, LOADINGS[eqLoadKind(S, eq)!]])),
  }
}

/**
 * Sets the plates owned in `S` (a copy the caller saves), or says what is wrong and changes nothing.
 * Only S.plates is written, stamped: the app gives it to the gym in use, as it does an older app's edit.
 */
export function setPlates(S: State, p: PlatesInput, now: number = Date.now()): { problems: Problem[] } | { problems?: undefined } {
  const problems: Problem[] = []
  if (p.standard ? p.plates !== undefined : p.plates === undefined) problems.push({ field: 'plates', problem: 'give either plates or standard: true' })
  const list = p.plates || []
  list.forEach((x, i) => {
    if (!isPlateSize(x.weight)) problems.push({ field: `plates[${i}].weight`, problem: 'plates come in steps of 0.25, under 100' })
    if (!Number.isInteger(x.pairs) || x.pairs < 0 || x.pairs > PAIRS_MAX) problems.push({ field: `plates[${i}].pairs`, problem: `a whole number of pairs, 0 to ${PAIRS_MAX}` })
    if (list.findIndex(y => y.weight === x.weight) !== i) problems.push({ field: `plates[${i}]`, problem: 'this size is already in the list' })
  })
  if (problems.length) return { problems }
  const at = { unit: unitFor(S, p.unit), plates: S.plates } as Partial<State>
  S.plates = p.standard ? withStandardPlates(at, Math.max(now, (Number(S.plates?.[at.unit!]?._ts) || 0) + 1)) : withPlateList(at, list.map(x => ({ w: x.weight, n: x.pairs })), now)
  return {}
}

/** The equipment set_loading takes in place of an exercise. */
export const LOADING_EQUIPMENT: string[] = LOAD_EQ_ROWS.flatMap(r => r.eqs)

/**
 * How every exercise with this equipment is loaded: Settings, Equipment, Plate loading by equipment
 * (S.loadEq) and Your bars (S.barDefaults). Changes `S`, or says what is wrong and changes nothing.
 */
export function setEquipmentLoading(S: State, eq: string, p: LoadingInput): { problems: Problem[] } | { problems?: undefined } {
  const problems: Problem[] = []
  const row = LOAD_EQ_ROWS.find(r => r.eqs.includes(eq))
  const kind = (Object.keys(LOADINGS) as (keyof typeof LOADINGS)[]).find(k => LOADINGS[k] === p.loading) ?? null
  if (p.loading === undefined && p.base_weight === undefined) problems.push({ field: 'loading', problem: 'nothing to change: give loading or base_weight' })
  if (p.setups !== undefined) problems.push({ field: 'setups', problem: 'setups belong to one exercise: name it with exercise' })
  if (kind && !row?.kinds.includes(kind)) problems.push({ field: 'loading', problem: `${eq} takes ${[...(row?.kinds || []).map(k => LOADINGS[k]), 'default'].join(', ')}` })
  if (p.base_weight !== undefined && !BAR_TYPES.includes(eq)) problems.push({ field: 'base_weight', problem: 'only a kind of bar has one weight for every exercise: name the exercise instead' })
  if (p.base_weight === 0) problems.push({ field: 'base_weight', problem: 'no bar at all is set per exercise; null goes back to the standard bar' })
  if (problems.length) return { problems }
  if (p.loading !== undefined) S.loadEq = withEqLoad(S, eq, kind)
  if (p.base_weight !== undefined) {
    const bars = withBarDefault(S, eq, p.base_weight ?? 0)
    if (Object.keys(bars).length) S.barDefaults = bars; else delete S.barDefaults
  }
  return {}
}
