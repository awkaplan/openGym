// A routine described rather than built in the editor ("squat 3 × 8 at 60 kg, plank 3 × 45 s,
// Mondays and Thursdays"), for the MCP server's create_routine, update_routine and delete_routine
// tools. Pure and beside its test, like log-workout.js, because it decides what lands in the plan.
//
// It builds what the routine editor would have built: an exercise starts the way picking it in the
// editor starts it (pickedExerciseConfig: the profile's own defaults, a hold as a hold, per side
// for a one-arm lift), and only what the description says is set on top. An edit keeps everything
// a slot already had that the description does not mention (rest, warm-ups, progression, notes),
// slot by slot, and a routine's place on the weekdays is changed only when weekdays are given.
// Names resolve like log_workout's (resolveExercise): a name the library spells twice, or one it
// does not have, comes back as a problem with candidates instead of a guess, unless the description
// says create_custom: then it becomes one of the profile's own exercises, as log_workout makes it.
import { resolveExercise, newCustomExercise } from './log-workout.ts'
import { pickedExerciseConfig, cleanupSg, modeOf, isBw, isPerSide, NOTE_MAX, effectiveRoutineIds } from './history.ts'
import { deleteRoutine } from './routines.ts'
import { exerciseOf, isCardio, isBodyweightEq } from './exercises.ts'
import { fromSpeed, speedUnitOf } from './speed.js'
import { clampIncline, inclineFits } from './incline.js'
import { POLICIES_FOR, ROUTINE_POLICIES, policyFor, profileRule } from './progression.ts'
import { normalizeRepRange } from './rep-range.js'
import { tidyFolder, cleanFolder, foldersOf, FOLDER_MAX } from './routine-folders.js'
import { cleanOwnRow, MAX_OWN_WARMUPS, OWN_PCT_MIN, OWN_PCT_MAX, OWN_REPS_MAX } from './warmup-ramp.js'
import { bandsOf, usesBands, MAX_SET_BANDS } from './bands.js'
import { isTmPolicy } from './training-max.ts'
import { isBackoff, backoffPctOf, BACKOFF_PCT_MIN, BACKOFF_PCT_MAX } from './backoff.js'
import { failureFieldsOf } from './failure-selection.ts'
import type { FailureSelection } from './failure-selection.ts'
import { cleanRoutineNote, ROUTINE_NOTE_MAX } from './routine-note.ts'
import { convertStep, convertExact, EXACT_STORE } from './units.js'
import { normalizeTempo } from './tempo.js'
import { isPyramid, normalizePyramid, normalizePyramidRest, normalizePyramidWeight, flatFromPyramid, PYRAMID_MAX, MAX_PYRAMID_SETS } from './pyramid.js'
import { dayPick, setDayPick } from './day-pick.ts'
import type { ISODate, State, WeightUnit, SessionTargetEx, SessionTargetRow } from '../types/model.ts'
import { setDayTarget, clearDayTargets, targetFor, targetFits, slotOf as targetSlotOf } from './day-session.ts'
import { TARGET_MAX_ROWS, REST_MAX, ROW_TYPE_LIMITS } from './session-targets.js'
import { cleanRepHold, REP_HOLD_MAX } from './rep-hold.ts'
import { effortTargetFields, rirToRpe } from './effort-target.ts'
import { carriedMax } from './carried-load.ts'
import type { EffortTarget } from './effort-target.ts'
import type { LogProfile, CustomExercise } from './log-workout.ts'
import type { Routine, RoutineSlot } from '../types/model.ts'

/** A routine's exercise as the editor stores it, with what this file sets on it. */
export interface PlanSlot extends RoutineSlot {
  mode?: string
  /** The slot's own progression rule; '' takes it away. */
  prog?: string
  side?: unknown
  bodyweight?: boolean
  inc?: number
  bands?: string[]
  restSec?: number
  /** Hold each rep, seconds (lib/rep-hold.ts). */
  repHold?: number
  min?: number
  speed?: number
  incline?: number | null
  weight?: number
  sg?: string
  sgName?: string
  sgRest?: number
  sgGap?: number
  sgCircuit?: unknown
  warmup?: string
  warmupRows?: { wb?: boolean; wp?: number; r: number }[]
  warmupSets?: number
  intensifier?: { type?: string; on?: string; count?: number; pct?: number; totalReps?: number; restSec?: number; size?: number; toTotal?: boolean } | null
  /** How hard the work sets should feel, as RPE (lib/effort-target.ts); 0 is none. */
  rpeMin?: number
  rpeMax?: number
  pyramid?: unknown
  pyramidRest?: number[]
  pyramidWeight?: number[]
  /** Lifting tempo, "3-1-1-0" (lib/tempo.js). */
  tempo?: string
  /** Training-max rules (lib/training-max.ts) and % back-off (lib/backoff.js), as the editor stores them. */
  tm?: number
  tmU?: 'kg' | 'lb'
  tmInc?: number
  accPct?: number
  intSets?: number
  intReps?: number
  intPct?: number
  intWins?: number
  backoff?: boolean
  backoffPct?: number
  backoffReps?: number
  /** Sets to failure (lib/failure-selection.ts); null and false are the cleared values. */
  lastToFailure?: boolean
  failureSets?: 'all' | number[] | null
}

export interface PlanRoutine extends Routine {
  ex: PlanSlot[]
  prog?: string
}

/** The profile, with what writing a routine reads beyond log-workout's. */
export interface RoutineProfile extends LogProfile {
  routines: PlanRoutine[]
  /** Bands switched off per exercise (false). */
  bandEx?: Record<string, boolean>
}

/** One described exercise (the MCP tools' schema; numbers are checked here again). */
export interface RoutineExerciseInput {
  exercise?: unknown
  sets?: unknown
  reps?: unknown
  seconds?: unknown
  reps_min?: unknown
  policy?: string | null
  managed_by?: unknown
  superset?: unknown
  bands?: unknown
  weight?: unknown
  rest_sec?: unknown
  hold_sec?: unknown
  minutes?: unknown
  speed?: unknown
  incline?: unknown
  note?: unknown
  side?: unknown
  bodyweight?: unknown
  increment?: unknown
  create_custom?: unknown
  body_part?: unknown
  warmups?: unknown
  training_max?: unknown
  training_max_increment?: unknown
  accumulation_percent?: unknown
  intensification_sets?: unknown
  intensification_reps?: unknown
  intensification_percent?: unknown
  intensification_sessions?: unknown
  back_off_percent?: unknown
  back_off_reps?: unknown
  sets_to_failure?: unknown
  tempo?: unknown
  pyramid?: unknown
  pyramid_weight?: unknown
  pyramid_rest_sec?: unknown
  target_rir?: unknown
  target_rpe?: unknown
  intensifier?: unknown
  [key: string]: unknown
}

export interface RoutineInput {
  name?: unknown
  exercises?: RoutineExerciseInput[]
  policy?: string | null
  weekdays?: unknown
  unit?: string | null
  speed_unit?: string | null
  folder?: unknown
  /** Kept out of progression (the app's routine setting): it opens at its own numbers, and its sessions move nothing. */
  exclude_from_progression?: unknown
  note?: unknown
}

export interface RoutinePatch extends RoutineInput {
  add_exercises?: RoutineExerciseInput[]
  /** Slots to change in place, by `position` (1-based) or `exercise`; the rest stay as they are. */
  patch_exercises?: (RoutineExerciseInput & { position?: unknown })[]
}

export interface RoutineProblem {
  field: string
  problem: string
  input?: unknown
  candidates?: unknown[]
}

const LB_TO_KG = 0.45359237
export const WARMUP_LIMITS = { maxRows: MAX_OWN_WARMUPS, minPct: OWN_PCT_MIN, maxPct: OWN_PCT_MAX, maxReps: OWN_REPS_MAX }
export const ROUTINE_LIMITS = { maxExercises: 40, maxSets: 20, maxReps: 100, maxSec: 3600, maxRestSec: 900, maxKg: 2000, maxName: 80, maxNote: NOTE_MAX, maxIncKg: 50, maxIncSec: 600 }
// JS getDay() order, the state's own (S.week is keyed 0 Sunday … 6 Saturday).
export const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

// The rules whose reps climb a range (`repsMin` .. `reps`), the ones the editor shows "Reps from"
// and "Reps up to" for (sheets.jsx climbsRange).
// Accumulation climbs one too, from the bottom of the range to its top (lib/training-max.ts).
export const RANGE_POLICIES = ['double', 'steady', 'triple', 'accumulation']
// A rule given as `policy`: one of the app's, or 'default' to take the override away (the slot
// follows its routine, the routine follows the profile).
export const POLICY_INPUTS = [...POLICIES_FOR.reps, 'time', 'default']
const SG_LABEL_MAX = 20

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const clean = (v: unknown, n: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) : '')

/** The weekday indexes a description names ('monday' or 1), or a problem. */
type Weekdays = { problem: string; days?: undefined } | { days: number[] | null; problem?: undefined }
export function weekdaysOf(list: unknown): Weekdays {
  if (!Array.isArray(list)) return { problem: 'weekdays must be a list' }
  const out = new Set<number>()
  for (const d of list) {
    const i = typeof d === 'number' ? d : WEEKDAYS.indexOf(String(d).toLowerCase().trim())
    if (!Number.isInteger(i) || i < 0 || i > 6) return { problem: `not a weekday: ${JSON.stringify(d)}` }
    out.add(i)
  }
  return { days: [...out].sort() }
}

// One described exercise as a slot. `base` is the slot it edits (its settings stay), else a fresh
// pick. Weight is in `unit` and stored in the profile's.
function slotOf(S: RoutineProfile, ex: RoutineExerciseInput | null | undefined, base: PlanSlot | null, unit: string, speedUnit: string, at: string, problems: RoutineProblem[], routine: { prog?: string } | null = null, made: CustomExercise[] = []): PlanSlot | null {
  const want = ex?.exercise
  let hit: { id?: string; problem?: string; candidates?: unknown[] }
  if (base && (want == null || want === base.id)) hit = { id: base.id }
  else {
    // One made earlier in the same call counts as the profile's: a name twice is one exercise.
    const found = resolveExercise({ ...S, customEx: [...(S.customEx || []), ...made] }, want)
    hit = found
    if (found.problem && !found.ambiguous && ex?.create_custom === true && String(want ?? '').trim()) {
      const out = newCustomExercise(want, ex.body_part)
      if (out.problem) { problems.push({ field: at + '.body_part', problem: out.problem }); return null }
      // A cardio slot is planned from the catalogue's speeds, which an exercise made in this call
      // has none of: it would be planned as sets of reps.
      if (out.custom!.bp === 'cardio') { problems.push({ field: at + '.body_part', problem: 'a new cardio exercise cannot be planned in the call that makes it: make it with create_exercise first, then pass its id' }); return null }
      made.push(out.custom!)
      hit = { id: out.custom!.id }
    }
    if (hit.problem) { problems.push({ field: at + '.exercise', input: want ?? null, problem: hit.problem, ...(hit.candidates ? { candidates: hit.candidates } : {}) }); return null }
  }
  // (hit.problem is never '': past it, hit is an exercise)
  const cardioEx = (S.customEx || []).find(item => item?.id === hit.id) || exerciseOf(hit.id)
  const cardio = isCardio(cardioEx)
  const timed = ex?.seconds != null
  if (timed && ex?.reps != null) { problems.push({ field: at, problem: 'give reps or seconds, not both' }); return null }
  if (cardio && (ex?.reps != null || timed)) { problems.push({ field: at, problem: 'a cardio exercise is planned in minutes in the app; leave reps and seconds out' }); return null }
  if (!cardio && ['minutes', 'speed', 'incline'].some(k => ex?.[k] != null)) {
    for (const k of ['minutes', 'speed', 'incline']) if (ex?.[k] != null) problems.push({ field: `${at}.${k}`, problem: 'cardio targets can only be set on a cardio exercise' })
    return null
  }
  if (cardio && base?.mode === 'distance' && ['minutes', 'speed', 'incline'].some(k => ex?.[k] != null)) {
    problems.push({ field: at, problem: 'this cardio exercise is configured in distance mode; change it to cardio mode in the app before setting minutes, speed, or incline' })
    return null
  }
  const slot: PlanSlot = base && base.id === hit.id ? { ...base } : { id: hit.id!, ...pickedExerciseConfig(hit.id, timed ? 'time' : undefined, S) }
  if (timed && slot.mode !== 'time') { slot.mode = 'time'; delete slot.reps; delete slot.repsMin }
  if (ex?.reps != null && slot.mode === 'time') { slot.mode = 'reps'; delete slot.sec }
  const check = (k: string, v: unknown, lo: number, hi: number): number | undefined => {
    if (v == null) return undefined
    const n = num(v)
    if (n == null || n < lo || n > hi) { problems.push({ field: `${at}.${k}`, problem: `must be ${lo} to ${hi}` }); return undefined }
    return n
  }
  const sets = check('sets', ex?.sets, 1, ROUTINE_LIMITS.maxSets)
  if (sets != null) slot.sets = Math.round(sets)
  const reps = check('reps', ex?.reps, 1, ROUTINE_LIMITS.maxReps)
  if (reps != null) { slot.reps = Math.round(reps); if (slot.repsMin! >= slot.reps) delete slot.repsMin }
  const sec = check('seconds', ex?.seconds, 1, ROUTINE_LIMITS.maxSec)
  if (sec != null) slot.sec = Math.round(sec)
  // Per side and bodyweight, the editor's two switches (#1614). Per side keeps `reps` the total of
  // both sides, as the app logs it, rounded up to even the way the switch rounds it: half of an
  // odd total is a rep one side does not get. On a hold it means the whole hold once per side.
  if (ex?.side != null || ex?.bodyweight != null) {
    if (cardio || slot.mode === 'distance') {
      for (const k of ['side', 'bodyweight']) if (ex?.[k] != null) problems.push({ field: `${at}.${k}`, problem: 'not for a cardio exercise' })
    } else {
      if (ex?.side != null) { if (ex.side === true) slot.side = true; else delete slot.side }
      if (ex?.bodyweight != null) {
        const bw = ex.bodyweight === true
        // Written only when it differs from what the library says, as the editor writes it.
        if (bw === isBodyweightEq(hit.id)) delete slot.bodyweight; else slot.bodyweight = bw
        // Switched on, the weight starts at nothing, as the switch does; a weight given in the same
        // call is then the load added (a dip belt).
        if (bw && ex?.weight == null) slot.weight = 0
      }
    }
  }
  if (slot.side && slot.mode !== 'time' && !cardio && (ex?.side != null || reps != null) && slot.reps) {
    slot.reps = Math.ceil(slot.reps / 2) * 2
    if (ex?.reps_min == null && slot.repsMin! > 0) Object.assign(slot, normalizeRepRange(slot.reps, slot.repsMin, 2))
  }
  // The slot's own weight step (the editor's "Step"): in `unit` for a weight, seconds for a hold.
  if (ex?.increment != null) {
    const v = num(ex.increment)
    if (cardio) problems.push({ field: `${at}.increment`, problem: 'not for a cardio exercise' })
    else if (slot.mode === 'time') {
      if (v == null || !Number.isInteger(v) || v < 1 || v > ROUTINE_LIMITS.maxIncSec) problems.push({ field: `${at}.increment`, problem: `whole seconds, 1 to ${ROUTINE_LIMITS.maxIncSec}, for a hold` })
      else slot.inc = v
    } else {
      const kg = v == null ? null : unit === 'lb' ? v * LB_TO_KG : v
      if (v == null || v <= 0 || kg! > ROUTINE_LIMITS.maxIncKg) problems.push({ field: `${at}.increment`, problem: `more than 0 and at most ${ROUTINE_LIMITS.maxIncKg} kg` })
      else {
        const profileUnit = S.unit === 'lb' ? 'lb' : 'kg'
        slot.inc = unit === profileUnit ? v : Math.round((unit === 'lb' ? v * LB_TO_KG : v / LB_TO_KG) * 100) / 100
      }
    }
  }
  // The slot's own rule (#1258), what get_routine reads back as policy_override.
  const mode = modeOf(slot)
  // Who sets its loads: 'external' (a coach) opens it at its own numbers or the day's, never the
  // rule's (session-start.js keepPlan); 'app' gives them back to the rule. Written as false, not
  // deleted, so a sync from a device that has not seen it yet cannot put it back.
  if (ex?.managed_by != null) {
    if (ex.managed_by !== 'external' && ex.managed_by !== 'app') problems.push({ field: `${at}.managed_by`, problem: '"external" (the loads set here or for the day, never the rule\'s) or "app" (the rule decides)' })
    else if (mode !== 'reps' && mode !== 'time') problems.push({ field: `${at}.managed_by`, problem: 'for an exercise done in reps or a hold, not cardio' })
    else slot.keepPlan = ex.managed_by === 'external'
  }
  if (ex?.policy != null) {
    const allowed: string[] = (POLICIES_FOR as Record<string, string[] | undefined>)[mode] || ['off']
    if (ex.policy === 'default') slot.prog = ''
    else if (!allowed.includes(ex.policy!)) problems.push({ field: `${at}.policy`, problem: `not a rule for a ${mode} exercise; one of ${allowed.join(', ')}, or default` })
    else slot.prog = ex.policy!
  }
  // A rep range, the editor's "Reps from" (reps is "Reps up to"): only where the rule climbs one.
  if (ex?.reps_min != null) {
    const low = check('reps_min', ex.reps_min, 1, ROUTINE_LIMITS.maxReps)
    const policy = policyFor(slot, routine, mode, profileRule(S))
    if (low == null) { /* said above */ }
    else if (mode !== 'reps') problems.push({ field: `${at}.reps_min`, problem: 'a rep range is for an exercise done in reps' })
    else if (!RANGE_POLICIES.includes(policy)) problems.push({ field: `${at}.reps_min`, problem: `a rep range only climbs under double, steady, triple or accumulation progression and this exercise follows ${policy}; pass policy (on the exercise or the routine) as well` })
    else if (!(Math.round(low) < (slot.reps || 0))) problems.push({ field: `${at}.reps_min`, problem: 'must be below reps, which is the top of the range' })
    else {
      const range = normalizeRepRange(slot.reps, Math.round(low), slot.side ? 2 : 1)
      slot.reps = range.reps
      slot.repsMin = range.repsMin
    }
  }
  // The bands each set starts with (#1371, lib/bands.js), by id or by name from the profile's own.
  if (ex?.bands != null) {
    const list: { id: string; name: string; kg?: number }[] = bandsOf(S)
    const ids: string[] = []
    for (const [k, want] of (Array.isArray(ex.bands) ? ex.bands : [ex.bands]).entries()) {
      const key = String(want ?? '').trim().toLowerCase()
      const hitBand = list.find(b => b.id.toLowerCase() === key) || list.find(b => b.name.toLowerCase() === key)
      if (!hitBand) { problems.push({ field: `${at}.bands[${k}]`, input: want ?? null, problem: list.length ? 'not one of the profile\'s bands' : 'this profile has no bands yet; add them in the app (Settings, Bands) first', ...(list.length ? { candidates: list.map(b => ({ id: b.id, name: b.name, ...(b.kg ? { kg: b.kg } : {}) })) } : {}) }); continue }
      if (!ids.includes(hitBand.id)) ids.push(hitBand.id)
    }
    if (mode !== 'reps') problems.push({ field: `${at}.bands`, problem: 'bands are for an exercise done in reps' })
    else if (S?.bandEx?.[hit.id!] === false) problems.push({ field: `${at}.bands`, problem: 'bands are switched off for this exercise in the app' })
    else if (ids.length > MAX_SET_BANDS) problems.push({ field: `${at}.bands`, problem: `at most ${MAX_SET_BANDS} bands on one set` })
    else if (ids.length) slot.bands = ids
    else if (!(Array.isArray(ex.bands) && ex.bands.length)) slot.bands = []
  }
  const rest = check('rest_sec', ex?.rest_sec, 0, ROUTINE_LIMITS.maxRestSec)
  if (rest != null) { if (rest > 0) slot.restSec = Math.round(rest); else delete slot.restSec }
  // Hold each rep (lib/rep-hold.ts), the exercise sheet's stepper: seconds, 0 takes it away.
  const hold = check('hold_sec', ex?.hold_sec, 0, REP_HOLD_MAX)
  if (hold != null) {
    if (hold > 0 && mode !== 'reps') problems.push({ field: `${at}.hold_sec`, problem: 'a hold on every rep is for an exercise done in reps' })
    else if (cleanRepHold(hold)) slot.repHold = cleanRepHold(hold)
    else emptyKey(slot, 'repHold', 0)
  }
  // Tempo (lib/tempo.js), the editor's Tempo row: "3-1-1-0" (lowering, pause, lift, pause), a
  // digit or X each. "" takes it away. The editor offers it on rep exercises only.
  if (ex?.tempo != null) {
    const raw = typeof ex.tempo === 'string' ? ex.tempo.trim() : String(ex.tempo)
    const tempo = normalizeTempo(raw)
    if (raw && mode !== 'reps') problems.push({ field: `${at}.tempo`, problem: 'a tempo is for an exercise done in reps' })
    else if (!raw) emptyKey(slot, 'tempo', '')
    else if (!tempo) problems.push({ field: `${at}.tempo`, input: ex.tempo, problem: 'four parts, lowering-pause-lift-pause, each 0 to 9 or X, not all 0: "3-1-1-0", or "3-0-1-0" for a three-second lowering' })
    else slot.tempo = tempo
  }
  applySetTargets(S, ex, slot, mode, unit, at, problems)
  applyEffortTarget(ex, slot, mode, at, problems)
  applyIntensifier(ex, slot, mode, at, problems)
  if (cardio) {
    const minutes = check('minutes', ex?.minutes, 1, 360)
    if (minutes != null) {
      if (!Number.isInteger(minutes)) problems.push({ field: `${at}.minutes`, problem: 'must be a whole number of minutes' })
      else slot.min = minutes
    }
    if (ex?.speed != null) {
      const value = num(ex.speed)
      const kmh = value == null || value < 0 ? null : fromSpeed(value, speedUnit)
      if (kmh == null || kmh <= 0 || kmh > 60) problems.push({ field: `${at}.speed`, problem: 'must be more than 0 and at most 60 km/h after converting speed_unit; omit it to keep the existing/default speed' })
      else slot.speed = kmh
    }
    if (ex?.incline != null) {
      const value = num(ex.incline)
      const incline = clampIncline(value)
      if (!inclineFits(cardioEx)) problems.push({ field: `${at}.incline`, problem: 'this cardio exercise has no incline' })
      else if (value == null || value < 0 || value > 40) problems.push({ field: `${at}.incline`, problem: 'percent, 0–40' })
      else slot.incline = incline
    }
  }
  // A weight on a band-loaded slot stops its bands from ever moving up (history.js bandSeed): a
  // band's resistance is not a load to add. Said, instead of the slot quietly losing its climb.
  // @ts-expect-error usesBands's JS default (cfg = null) infers the slot as null only
  if ((num(ex?.weight) ?? 0) > 0 && mode === 'reps' && usesBands(S, hit.id, slot)) {
    problems.push({ field: `${at}.weight`, problem: 'this exercise is loaded with bands: a weight here would stop its bands from moving up. Leave weight out and set bands; an exercise with both bands and a weight is set up in the app' })
  } else if (ex?.weight != null) {
    const w = num(ex.weight)
    const kg = w == null ? null : unit === 'lb' ? w * LB_TO_KG : w
    if (w == null || w < 0 || kg! > ROUTINE_LIMITS.maxKg) problems.push({ field: `${at}.weight`, problem: `must be 0 to ${ROUTINE_LIMITS.maxKg} kg` })
    // On cardio it is a load carried through it, a weighted vest (lib/carried-load.ts), not a lift.
    else if (cardio && kg! > carriedMax('kg')) problems.push({ field: `${at}.weight`, problem: `a load carried through cardio (a vest, a pack) is at most ${carriedMax('kg')} kg` })
    else {
      const profileUnit = S.unit === 'lb' ? 'lb' : 'kg'
      slot.weight = unit === profileUnit ? w : Math.round((unit === 'lb' ? w * LB_TO_KG : w / LB_TO_KG) * 10) / 10
    }
  }
  applyRuleFields(S, ex, slot, routine, unit, at, problems)
  if (ex?.note != null) { const n = clean(ex.note, ROUTINE_LIMITS.maxNote); if (n) slot.note = n; else delete slot.note }
  if (ex?.warmups != null) applyWarmups(S, slot, ex.warmups, unit, `${at}.warmups`, problems, num(ex?.weight))
  return slot
}

// The training-max rules' numbers, % back-off and sets to failure (giulioleuci's engine v2,
// #823-#825), as the editor stores them: `tm` and `tmInc` in the profile's unit with `tmU` saying
// which, the accumulation / intensification numbers, `backoff: true` with `backoffPct` (and
// `backoffReps`), and `lastToFailure` / `failureSets` (failure-selection.ts failureFieldsOf). Each
// is only taken under the rule that reads it, so nothing lands on a slot that would quietly ignore
// it. A cleared one is written as its empty value, never deleted: like `folder`, these are keys a
// v1.3.9 app does not drop, so the server would put a deleted one back (api/sync-stamps.js keepKeys).
// Takes a setting away by its empty value, not by deleting the key: an MCP write reaches the server
// unstamped, and keepKeys (api/sync-stamps.js) puts back any key the stored copy has that a v1.3.9
// app would not have dropped itself (V139_DROPS), which repHold, tempo and the pyramid lists are not.
// Every reader takes 0, '' and [] as "not set" (cleanRepHold, normalizeTempo, isPyramid).
function emptyKey<K extends 'repHold' | 'tempo' | 'pyramid' | 'pyramidRest' | 'pyramidWeight'>(slot: PlanSlot, k: K, empty: PlanSlot[K]): void {
  if (k in slot) slot[k] = empty
}

// How hard the work sets should feel (lib/effort-target.ts), the editor's Target effort row:
// `target_rir` 2 or [1, 3] (reps in reserve, 0 is failure), or `target_rpe` 8 or [7, 9]. Stored
// as RPE either way, so it reads in whichever scale the profile logs. [] takes it away, written
// as 0 since the server keeps a deleted key (emptyKey). Rep exercises only, as in the editor.
export const TARGET_RIR_MAX = 4
function applyEffortTarget(ex: RoutineExerciseInput | null | undefined, slot: PlanSlot, mode: string, at: string, problems: RoutineProblem[]): void {
  const rir = ex?.target_rir, rpe = ex?.target_rpe
  if (rir == null && rpe == null) return
  if (rir != null && rpe != null) { problems.push({ field: `${at}.target_rir`, problem: 'give target_rir or target_rpe, not both' }); return }
  const field = rir != null ? 'target_rir' : 'target_rpe'
  const want = rir ?? rpe
  const list = Array.isArray(want) ? want : [want]
  if (!list.length) {
    if ('rpeMin' in slot || 'rpeMax' in slot) Object.assign(slot, effortTargetFields(null))
    return
  }
  if (mode !== 'reps') { problems.push({ field: `${at}.${field}`, problem: 'an effort target is for an exercise done in reps' }); return }
  const [lo, hi] = rir != null ? [0, TARGET_RIR_MAX] : [6, 10]
  const nums = list.map(num)
  const fits = list.length <= 2 && nums.every(v => v != null && v >= lo && v <= hi && Number.isInteger(v * 2))
  if (!fits) {
    problems.push({ field: `${at}.${field}`, input: want, problem: rir != null ? `reps in reserve, ${lo} to ${hi} in half steps: 2, or a range [1, 3]; [] takes it away` : `RPE ${lo} to ${hi} in half steps: 8, or a range [7, 9]; [] takes it away` })
    return
  }
  const rpes = nums.map(v => (rir != null ? rirToRpe(v!) : v!))
  const target: EffortTarget = { rpeMin: Math.min(...rpes), rpeMax: Math.max(...rpes) }
  Object.assign(slot, effortTargetFields(target))
}

// Drop-sets, rest-pause and cluster sets (the editor's Set type): `intensifier` {type, on, ...}.
// A drop-set: `drops` (1 to 5), `percent` lighter each drop (5 to 50), on every set or `on: "last"`.
// Rest-pause: `extra_reps` past the set's own, split into bursts `rest_sec` apart (5 to 120); as one
// long set (`on: "one_set"`), or `on: "last"` for the last of the planned sets (the calendar's "set 3 rest-pause").
// Cluster: `mini_set_reps` per mini-set, `rest_sec` between. "none" takes it away (the server
// lets an MCP write drop this key: V139_DROPS). Rep exercises without pyramid sets, as in the editor.
export const INTENSIFIER_LIMITS = { drops: [1, 5], percent: [5, 50], restSec: [5, 120] } as const
function applyIntensifier(ex: RoutineExerciseInput | null | undefined, slot: PlanSlot, mode: string, at: string, problems: RoutineProblem[]): void {
  const want = ex?.intensifier as Record<string, unknown> | null | undefined
  if (want == null) return
  const field = `${at}.intensifier`
  const type = typeof want === 'string' ? want : want?.type
  if (type === 'none') { delete slot.intensifier; return }
  if (typeof want !== 'object' || !['dropset', 'restpause', 'cluster'].includes(type as string)) {
    problems.push({ field, input: want, problem: 'an object with type "dropset", "restpause" or "cluster", or "none" to take it away' }); return
  }
  if (mode !== 'reps') { problems.push({ field, problem: 'drop-sets, rest-pause and cluster sets are for an exercise done in reps' }); return }
  if (isPyramid(slot)) { problems.push({ field, problem: 'not with pyramid sets, which already shape every set: pass pyramid: [] as well to go back to sets × reps' }); return }
  const before = slot.intensifier?.type === type ? slot.intensifier : null
  const whole = (k: string, lo: number, hi: number, fallback: number): number | null => {
    if (want[k] == null) return fallback
    const v = num(want[k])
    if (v == null || !Number.isInteger(v) || v < lo || v > hi) { problems.push({ field: `${field}.${k}`, problem: `whole numbers, ${lo} to ${hi}` }); return null }
    return v
  }
  const on = want.on
  // A drop-set goes on "every" set or the "last"; rest-pause is "one_set" (one long set) or the "last" of the planned sets.
  const other = type === 'dropset' ? 'every' : 'one_set'
  if (on != null && type === 'cluster') { problems.push({ field: `${field}.on`, problem: 'a cluster cuts every set into mini-sets; leave on out' }); return }
  if (on != null && on !== 'last' && on !== other) { problems.push({ field: `${field}.on`, input: on, problem: `"last" for the last set only, or "${other}"` }); return }
  const last = on == null ? before?.on === 'last' : on === 'last'
  const [rlo, rhi] = INTENSIFIER_LIMITS.restSec
  if (type === 'dropset') {
    const count = whole('drops', INTENSIFIER_LIMITS.drops[0], INTENSIFIER_LIMITS.drops[1], before?.count || 1)
    const pct = whole('percent', INTENSIFIER_LIMITS.percent[0], INTENSIFIER_LIMITS.percent[1], before?.pct || 20)
    if (count == null || pct == null) return
    slot.intensifier = { type: 'dropset', count, pct, ...(last ? { on: 'last' } : {}) }
  } else if (type === 'restpause') {
    // extra_reps: the reps the bursts add. to_total: the whole set's reps, bursts included ("add reps
    // to 15 total"), so the bursts are what the set's own reps leave (toTotal). One or the other;
    // neither keeps what the slot had.
    if (want.extra_reps != null && want.to_total != null) { problems.push({ field: `${field}.to_total`, problem: 'give extra_reps (the reps the bursts add) or to_total (the set\'s reps in all), not both' }); return }
    const toTotal = want.to_total != null ? true : want.extra_reps != null ? false : before?.toTotal === true
    const totalReps = toTotal
      ? whole('to_total', 2, ROUTINE_LIMITS.maxReps, before?.totalReps || (slot.reps || 8) + 3)
      : whole('extra_reps', 1, ROUTINE_LIMITS.maxReps, (before?.toTotal ? null : before?.totalReps) || slot.reps || 8)
    const restSec = whole('rest_sec', rlo, rhi, before?.restSec || 15)
    if (totalReps == null || restSec == null) return
    // A set whose own reps already reach the total has no bursts and trains as a plain set
    // (build-sets.ts restPauseBursts): legal, as progression can climb the reps past it anyway.
    slot.intensifier = { type: 'restpause', totalReps, restSec, ...(last ? { on: 'last' } : {}), ...(toTotal ? { toTotal: true } : {}) }
  } else {
    const size = whole('mini_set_reps', 1, 50, before?.size || Math.min(3, Math.max(1, Math.round((slot.reps || 9) / 3))))
    const restSec = whole('rest_sec', rlo, rhi, before?.restSec || 20)
    if (size == null || restSec == null) return
    slot.intensifier = { type: 'cluster', size, restSec }
  }
}

// One target per set (lib/pyramid.js), the editor's pyramid: `pyramid` lists each work set's reps
// (a number, or "max" for as many as you can) and `pyramid_weight` each set's own load in `unit`
// ("40 for set 1, then 35, 35") and `pyramid_rest_sec` the rest after each set, 0 for the
// exercise's own ("150 s before set 3" is [0, 150, 0]). The list is the prescription: sets and reps follow it, the way
// the editor writes them (flatFromPyramid), and an intensifier goes, as the editor never keeps one
// beside a list. [] goes back to sets × reps. As in the app, a pyramid is never progressed.
function applySetTargets(S: RoutineProfile, ex: RoutineExerciseInput | null | undefined, slot: PlanSlot, mode: string, unit: string, at: string, problems: RoutineProblem[]): void {
  const stride = slot.side ? 2 : 1
  if (ex?.pyramid == null) {
    // sets or reps alone would be overruled by the list the slot keeps: say so rather than drop them.
    if (isPyramid(slot) && (ex?.sets != null || ex?.reps != null)) problems.push({ field: at, problem: 'this exercise plans every set on its own (pyramid): pass pyramid with one target per set, or pyramid: [] to go back to sets × reps' })
  } else if (!Array.isArray(ex.pyramid)) {
    problems.push({ field: `${at}.pyramid`, input: ex.pyramid, problem: 'a list with one rep target per set, e.g. [12, 10, 8] or [10, 10, "max"]' })
  } else if (!ex.pyramid.length) {
    for (const k of ['pyramid', 'pyramidRest', 'pyramidWeight'] as const) emptyKey(slot, k, [])
  } else if (mode !== 'reps') {
    problems.push({ field: `${at}.pyramid`, problem: 'targets per set are for an exercise done in reps' })
  } else if (ex.pyramid.length > MAX_PYRAMID_SETS) {
    problems.push({ field: `${at}.pyramid`, problem: `at most ${MAX_PYRAMID_SETS} sets` })
  } else if (!ex.pyramid.every(v => v === PYRAMID_MAX || (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= ROUTINE_LIMITS.maxReps))) {
    problems.push({ field: `${at}.pyramid`, input: ex.pyramid, problem: `each target is whole reps, 1 to ${ROUTINE_LIMITS.maxReps}, or "${PYRAMID_MAX}"` })
  } else if (ex.sets != null && ex.sets !== ex.pyramid.length) {
    problems.push({ field: `${at}.sets`, input: ex.sets, problem: `pyramid has ${ex.pyramid.length} targets, one per set: leave sets out, or give one target per set` })
  } else {
    const list = normalizePyramid(ex.pyramid, stride)
    Object.assign(slot, flatFromPyramid(list), { pyramid: list })
    // The per-set rests and weights it had stay with their sets, sized to the new list.
    const rest = normalizePyramidRest(slot.pyramidRest, list.length)
    if (rest.length) slot.pyramidRest = rest; else emptyKey(slot, 'pyramidRest', [])
    const kept = normalizePyramidWeight(slot.pyramidWeight, list.length)
    if (kept.length) slot.pyramidWeight = kept; else emptyKey(slot, 'pyramidWeight', [])
    delete slot.intensifier
  }
  applyPyramidRest(ex, slot, at, problems)
  if (ex?.pyramid_weight == null) return
  const field = `${at}.pyramid_weight`
  const weights = ex.pyramid_weight
  if (!Array.isArray(weights)) { problems.push({ field, input: weights, problem: 'a list with one weight per set, in the order of pyramid' }); return }
  if (!isPyramid(slot)) { problems.push({ field, problem: 'needs pyramid, one rep target per set, in the same call or already on the exercise' }); return }
  if (!weights.length) { emptyKey(slot, 'pyramidWeight', []); return }
  // The editor offers no per-set load on a bodyweight exercise (its weight is the body's).
  if (isBw(slot)) { problems.push({ field, problem: 'not on a bodyweight exercise; give the added load as weight instead' }); return }
  const n = (slot.pyramid as unknown[]).length
  if (weights.length !== n) { problems.push({ field, input: weights, problem: `one weight per set: this exercise has ${n}` }); return }
  const profileUnit = S.unit === 'lb' ? 'lb' : 'kg'
  const out: number[] = []
  for (const w of weights) {
    const v = num(w)
    const kg = v == null ? null : unit === 'lb' ? v * LB_TO_KG : v
    if (v == null || v < 0 || kg! > ROUTINE_LIMITS.maxKg) { problems.push({ field, input: weights, problem: `each must be 0 to ${ROUTINE_LIMITS.maxKg} kg (0: that set starts from what it lifted last time)` }); return }
    out.push(unit === profileUnit ? v : Math.round((unit === 'lb' ? v * LB_TO_KG : v / LB_TO_KG) * 10) / 10)
  }
  const kept = normalizePyramidWeight(out, n)
  if (kept.length) slot.pyramidWeight = kept; else emptyKey(slot, 'pyramidWeight', [])
}

function applyPyramidRest(ex: RoutineExerciseInput | null | undefined, slot: PlanSlot, at: string, problems: RoutineProblem[]): void {
  const rests = ex?.pyramid_rest_sec
  if (rests == null) return
  const field = `${at}.pyramid_rest_sec`
  if (!Array.isArray(rests)) { problems.push({ field, input: rests, problem: 'a list with the rest after each set, in seconds, in the order of pyramid' }); return }
  if (!isPyramid(slot)) { problems.push({ field, problem: 'needs pyramid, one rep target per set, in the same call or already on the exercise' }); return }
  if (!rests.length) { emptyKey(slot, 'pyramidRest', []); return }
  const n = (slot.pyramid as unknown[]).length
  if (rests.length !== n) { problems.push({ field, input: rests, problem: `one rest per set: this exercise has ${n}` }); return }
  if (!rests.every(v => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= ROUTINE_LIMITS.maxRestSec)) { problems.push({ field, input: rests, problem: `whole seconds, 0 to ${ROUTINE_LIMITS.maxRestSec} (0: the exercise's own rest)` }); return }
  const kept = normalizePyramidRest(rests, n)
  if (kept.length) slot.pyramidRest = kept; else emptyKey(slot, 'pyramidRest', [])
}

export const TM_LIMITS = { pct: [30, 100], intSets: [1, 10], intReps: [1, 30], intWins: [1, 20] }
const ACC_FIELDS: [keyof RoutineExerciseInput, 'accPct' | 'intSets' | 'intReps' | 'intPct' | 'intWins', number, number, boolean][] = [
  ['accumulation_percent', 'accPct', TM_LIMITS.pct[0]!, TM_LIMITS.pct[1]!, false],
  ['intensification_sets', 'intSets', TM_LIMITS.intSets[0]!, TM_LIMITS.intSets[1]!, true],
  ['intensification_reps', 'intReps', TM_LIMITS.intReps[0]!, TM_LIMITS.intReps[1]!, true],
  ['intensification_percent', 'intPct', TM_LIMITS.pct[0]!, TM_LIMITS.pct[1]!, false],
  ['intensification_sessions', 'intWins', TM_LIMITS.intWins[0]!, TM_LIMITS.intWins[1]!, true],
]
function applyRuleFields(S: RoutineProfile, ex: RoutineExerciseInput | null | undefined, slot: PlanSlot, routine: { prog?: string } | null, unit: string, at: string, problems: RoutineProblem[]): void {
  if (!ex) return
  const mode = modeOf(slot)
  const policy = mode === 'reps' ? policyFor(slot, routine, mode, profileRule(S)) : 'off'
  const profileUnit: 'kg' | 'lb' = S.unit === 'lb' ? 'lb' : 'kg'
  const toKg = (v: number): number => (unit === 'lb' ? v * LB_TO_KG : v)
  const own = (v: number, per: number): number => (unit === profileUnit ? v : Math.round((unit === 'lb' ? v * LB_TO_KG : v / LB_TO_KG) * per) / per)
  const tmRule = 'a training max is for 5/3/1 (wendler) or accumulation, on an exercise done in reps; pass policy on the exercise as well'
  if (ex.training_max != null) {
    const v = num(ex.training_max)
    if (!isTmPolicy(policy)) problems.push({ field: `${at}.training_max`, problem: tmRule })
    else if (v == null || v <= 0 || toKg(v) > ROUTINE_LIMITS.maxKg) problems.push({ field: `${at}.training_max`, problem: `more than 0 and at most ${ROUTINE_LIMITS.maxKg} kg` })
    else {
      // A step stored in the TM's old unit moves with it, so `tmU` says the truth for both.
      const was = slot.tmU === 'kg' || slot.tmU === 'lb' ? slot.tmU : profileUnit
      if (was !== profileUnit && Number(slot.tmInc) > 0) slot.tmInc = Number(convertStep(Number(slot.tmInc), was, profileUnit))
      slot.tm = own(v, 10)
      slot.tmU = profileUnit
    }
  }
  if (ex.training_max_increment != null) {
    const v = num(ex.training_max_increment)
    if (!isTmPolicy(policy)) problems.push({ field: `${at}.training_max_increment`, problem: tmRule })
    else if (v == null || v <= 0 || toKg(v) > ROUTINE_LIMITS.maxIncKg) problems.push({ field: `${at}.training_max_increment`, problem: `more than 0 and at most ${ROUTINE_LIMITS.maxIncKg} kg` })
    else {
      // In the unit the slot's TM is kept in, so the two never disagree.
      const tmU = slot.tmU === 'kg' || slot.tmU === 'lb' ? slot.tmU : profileUnit
      const inProfile = own(v, 100)
      slot.tmInc = tmU === profileUnit ? inProfile : Number(convertStep(inProfile, profileUnit, tmU))
      if (!slot.tmU) slot.tmU = tmU
    }
  }
  for (const [key, field, lo, hi, whole] of ACC_FIELDS) {
    if (ex[key] == null) continue
    const v = num(ex[key])
    if (policy !== 'accumulation') problems.push({ field: `${at}.${key}`, problem: 'only for accumulation / intensification; pass policy: "accumulation" on the exercise as well' })
    else if (v == null || v < lo || v > hi || (whole && !Number.isInteger(v))) problems.push({ field: `${at}.${key}`, problem: `${whole ? 'whole numbers, ' : ''}${lo} to ${hi}` })
    else slot[field] = v
  }
  // Top set, then every back-off set at a share of it. 0 goes back to stepping down by the weight step.
  if (ex.back_off_percent != null) {
    const v = num(ex.back_off_percent)
    const could = isBackoff({ ...slot, backoff: true })
    if (!could) problems.push({ field: `${at}.back_off_percent`, problem: 'back-off sets are for an exercise done in reps, without pyramid sets or rest-pause' })
    else if (v == null || (v !== 0 && (v < BACKOFF_PCT_MIN || v > BACKOFF_PCT_MAX))) problems.push({ field: `${at}.back_off_percent`, problem: `${BACKOFF_PCT_MIN} to ${BACKOFF_PCT_MAX} percent of the top set, or 0 to step down by the weight step` })
    else if (v === 0) {
      if ('backoffPct' in slot) slot.backoffPct = 0
      if ('backoffReps' in slot) slot.backoffReps = 0
    } else { slot.backoff = true; slot.backoffPct = v }
  }
  if (ex.back_off_reps != null) {
    const v = num(ex.back_off_reps)
    if (!backoffPctOf(slot)) problems.push({ field: `${at}.back_off_reps`, problem: 'back-off reps go with back_off_percent' })
    else if (v == null || !Number.isInteger(v) || v < 0 || v > ROUTINE_LIMITS.maxReps) problems.push({ field: `${at}.back_off_reps`, problem: `whole reps, 1 to ${ROUTINE_LIMITS.maxReps}, or 0 for the top set's reps` })
    else if (v > 0) slot.backoffReps = v
    else if ('backoffReps' in slot) slot.backoffReps = 0
  }
  if (ex.sets_to_failure != null) {
    const want = ex.sets_to_failure
    const sets = Math.max(1, Number(slot.sets) || 1)
    let sel: FailureSelection | null = null
    if (mode === 'cardio' || mode === 'distance') problems.push({ field: `${at}.sets_to_failure`, problem: 'not for a cardio exercise' })
    else if (want === 'last' || want === 'all') sel = want
    else if (Array.isArray(want) && want.every(n => Number.isInteger(n) && n >= 1 && n <= sets)) sel = [...new Set(want as number[])].sort((a, b) => a - b)
    else problems.push({ field: `${at}.sets_to_failure`, problem: `"last", "all", or a list of set numbers from 1 to ${sets} ([] for none)` })
    if (sel) {
      const fields = failureFieldsOf(sel, sets)
      // The flag and the list never ride together; the one not written is emptied, not deleted
      // (null: failureSetsOf then reads the flag).
      if (fields.lastToFailure) slot.lastToFailure = true
      else if ('lastToFailure' in slot) slot.lastToFailure = false
      if (fields.failureSets) slot.failureSets = fields.failureSets
      else if ('failureSets' in slot) slot.failureSets = null
    }
  }
}

// A slot's warm-ups (#1631), stored the way "Keep these warm-ups" stores them (routines.js
// keepOwnWarmups): `warmup: 'own'` and each row a percent of the work weight, so the block climbs
// with progression. 'auto' is the generator, 'none' (or []) no warm-ups. A load in `unit` becomes a
// percent of the work weight: the one this same call typed (`typedWork`, before it was converted
// and rounded), else the slot's planned one. Problems go to `problems` and leave the slot as it was.
function applyWarmups(S: RoutineProfile, slot: PlanSlot, want: unknown, unit: string, at: string, problems: RoutineProblem[], typedWork: number | null): void {
  if (modeOf(slot) !== 'reps') { problems.push({ field: at, problem: 'warm-up sets are for an exercise done in reps (not a hold or cardio)' }); return }
  if (slot.intensifier?.type === 'restpause' && slot.intensifier.on !== 'last') { problems.push({ field: at, problem: 'a rest-pause exercise done as one long set builds its own warm-up set' }); return }
  if (want === 'auto' || want === 'none' || (Array.isArray(want) && !want.length)) {
    slot.warmup = want === 'auto' ? 'auto' : 'none'
    // Emptied, not taken away: the server puts a missing key back for a writer without stamps
    // (api/sync-stamps.js keepKeys), and `warmupRows` is no key a v1.3.9 app drops. Rows are only
    // read under 'own', so [] and an absent list read the same. `warmupSets` is one it drops.
    if ('warmupRows' in slot) slot.warmupRows = []
    delete slot.warmupSets
    return
  }
  if (!Array.isArray(want)) { problems.push({ field: at, problem: 'a list of warm-up sets, "auto" or "none"' }); return }
  if (want.length > MAX_OWN_WARMUPS) { problems.push({ field: at, problem: `at most ${MAX_OWN_WARMUPS} warm-up sets` }); return }
  const work = Number(slot.weight) || 0
  const profileUnit = S.unit === 'lb' ? 'lb' : 'kg'
  const rows: { wb?: boolean; wp?: number; r: number }[] = []
  want.forEach((row: Record<string, unknown> | null, j: number) => {
    const here = `${at}[${j}]`
    const reps = num(row?.reps)
    if (reps == null || !Number.isInteger(reps) || reps < 1 || reps > OWN_REPS_MAX) { problems.push({ field: `${here}.reps`, problem: `whole reps, 1 to ${OWN_REPS_MAX}` }); return }
    const given = ['percent', 'weight', 'bar'].filter(k => row?.[k] != null)
    if (given.length !== 1) { problems.push({ field: here, problem: 'give exactly one of percent, weight or bar' }); return }
    let out: { wb?: true; wp?: number; r: number }
    if (given[0] === 'bar') {
      if (row!.bar !== true) { problems.push({ field: `${here}.bar`, problem: 'bar: true, or leave it out' }); return }
      out = { wb: true, r: reps }
    } else {
      let pct = num(row!.percent)
      if (given[0] === 'weight') {
        const w = num(row!.weight)
        if (w == null || w < 0) { problems.push({ field: `${here}.weight`, problem: 'must be 0 or more' }); return }
        const own = unit === profileUnit ? w : (unit === 'lb' ? w * LB_TO_KG : w / LB_TO_KG)
        if (own === 0) pct = 0
        else if (typedWork != null && typedWork > 0) pct = (w / typedWork) * 100
        else if (!(work > 0)) { problems.push({ field: `${here}.weight`, problem: 'this exercise has no planned weight to measure the load against: give percent, or a weight for the exercise' }); return }
        else pct = (own / work) * 100
      }
      // Checked before rounding, to a millionth first so float error does not refuse an exact 5 %:
      // a load just above zero is not the body alone, nor 95.4 % a 95 % row.
      if (pct != null) pct = Math.round(pct * 1e6) / 1e6
      if (pct == null || (pct !== 0 && (pct < OWN_PCT_MIN || pct > OWN_PCT_MAX))) {
        problems.push({ field: here, problem: `the load is ${pct == null ? '?' : Math.round(pct * 10) / 10}% of the work weight; a warm-up sits between ${OWN_PCT_MIN}% and ${OWN_PCT_MAX}% (0: the body alone)` })
        return
      }
      out = { wp: Math.round(pct), r: reps }
    }
    const kept = cleanOwnRow(out)
    if (kept) rows.push(kept); else problems.push({ field: here, problem: 'not a warm-up set' })
  })
  if (rows.length !== want.length) return
  slot.warmup = 'own'
  slot.warmupRows = rows
  delete slot.warmupSets
}

// The slots a list of described exercises stands for. With `old` (an edit), each exercise named
// again takes the next unused slot of that exercise, so repeated slots keep their own settings.
function slotsOf(S: RoutineProfile, list: RoutineExerciseInput[] | null | undefined, old: PlanSlot[] | null, unit: string, speedUnit: string, field: string, problems: RoutineProblem[], routine: { prog?: string } | null = null, made: CustomExercise[] = []): PlanSlot[] {
  if (!Array.isArray(list) || !list.length) { problems.push({ field, problem: 'at least one exercise' }); return [] }
  if (list.length > ROUTINE_LIMITS.maxExercises) { problems.push({ field, problem: `at most ${ROUTINE_LIMITS.maxExercises}` }); return [] }
  const used = new Set<number>()
  const slots = list.map((ex, i) => {
    let base: PlanSlot | null = null
    if (old) {
      const ref = ex?.exercise
      const id = ref == null ? null : (old.find((s, j) => !used.has(j) && s.id === ref) ? ref : resolveExercise(S, ref).id)
      const j = old.findIndex((s, k) => !used.has(k) && s.id === id)
      if (j >= 0) { used.add(j); base = old[j]! }
    }
    return slotOf(S, ex, base, unit, speedUnit, `${field}[${i}]`, problems, routine, made)
  })
  groupSupersets(list, slots, field, problems)
  return slots.filter((s): s is PlanSlot => Boolean(s))
}

// Superset labels (#1257): consecutive exercises with the same `superset` ("A", "B") are one
// group, a pair, a tri-set or a whole circuit. An empty label takes the exercise out of its group;
// no label at all keeps whatever group the slot had. A group whose members already shared one
// group keeps it, its name and its rest between rounds; a new one gets a fresh id (the routine
// editor's 'sg' + id) and none of the meta its members brought from elsewhere.
// What this file writes instead of taking a key away. A routine written through the MCP goes to the
// server without `stamped: true`, so keepKeys (api/sync-stamps.js) puts back every key the stored
// copy has and the sent one lacks — and V139_DROPS cannot name these, since a v1.3.9 app does not
// know them and would wipe them (#1746). The empty value is what every reader already takes as "not
// set", the way routine-folders.js stores `folder: ''` (#1740). `sg` itself is in that list and is
// still dropped: a slot out of its group is one every older app reads the same way.
const EMPTY_META = { sgName: '', sgRest: 0, sgGap: 0, sgCircuit: null }

function clearGroupMeta(e: PlanSlot): void {
  delete e.sg
  Object.assign(e, EMPTY_META)
}

// The meta `cleanupSg` took away from a slot that had it, back as the empty value.
function keepCleared(before: PlanSlot[], ex: PlanSlot[]): void {
  ex.forEach((s, i) => {
    const o = before[i]
    if (!o) return
    for (const [k, v] of Object.entries(EMPTY_META)) if (k in o && !(k in s)) s[k] = v
  })
}

function groupSupersets(list: (RoutineExerciseInput | null | undefined)[], slots: (PlanSlot | null)[], field: string, problems: RoutineProblem[]): void {
  const labels = list.map(ex => (ex?.superset == null ? null : clean(String(ex.superset), SG_LABEL_MAX).toLowerCase()))
  if (labels.every(l => l == null)) return
  const runs = new Map<string, number[]>()
  labels.forEach((l, i) => {
    if (!l) return
    const run = runs.get(l)
    if (run && run[run.length - 1] !== i - 1) { problems.push({ field: `${field}[${i}].superset`, input: list[i]!.superset, problem: 'the exercises of one superset go next to each other' }); return }
    if (run) run.push(i); else runs.set(l, [i])
  })
  if (problems.length) return
  const taken = new Set(slots.map(s => s?.sg).filter(Boolean))
  labels.forEach((l, i) => {
    if (l === '' && slots[i]) clearGroupMeta(slots[i])
  })
  for (const run of runs.values()) {
    // (no problem said: every member's slot is there)
    const members = run.map(i => slots[i]!)
    const kept = members[0]!.sg
    if (kept && members.every(m => m.sg === kept) && slots.filter(x => x?.sg === kept).length === members.length) continue
    let sg: string
    do sg = 'sg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7)
    while (taken.has(sg))
    taken.add(sg)
    for (const m of members) { clearGroupMeta(m); m.sg = sg }
  }
}

// The exercises a call made, into the profile, once nothing in the call has a problem.
function keepMade(S: RoutineProfile, made: CustomExercise[]): void {
  if (made.length) S.customEx = [...(S.customEx || []), ...made]
}

function placeOnWeekdays(S: RoutineProfile, id: string, days: number[]): void {
  S.week = S.week && typeof S.week === 'object' ? S.week : {}
  for (let d = 0; d < 7; d++) {
    const ids = ([] as (string | null)[]).concat((S.week as Record<number, string[] | undefined>)[d] ?? []).filter(x => x != null && x !== '')
    const has = ids.includes(id)
    const want = days.includes(d)
    if (has === want) continue
    const next = want ? [...ids, id] : ids.filter(x => x !== id)
    if (next.length) (S.week as Record<number, string[]>)[d] = next as string[]; else delete (S.week as Record<number, string[]>)[d]
  }
}

// The folder a routine is filed in (#1740, lib/routine-folders.js), as Plan stores it: the name
// tidied, a longer one than Plan takes said rather than cut, and in the spelling of a folder already
// in use when one matches without case, so "abf" joins "ABF" the way Plan groups them. `others`: the
// routines to match against (not the one being changed). → the name ('' for none), or null after a
// problem was said.
function routineFolder(v: unknown, others: PlanRoutine[], problems: RoutineProblem[]): string | null {
  if (typeof v !== 'string') { problems.push({ field: 'folder', problem: 'a folder is a name, or "" for no folder' }); return null }
  const name = tidyFolder(v)
  if (name.length > FOLDER_MAX) { problems.push({ field: 'folder', problem: `at most ${FOLDER_MAX} characters` }); return null }
  return foldersOf(others).find((f: string) => f.toLowerCase() === name.toLowerCase()) || cleanFolder(name)
}

// The note for the whole routine (#1742, lib/routine-note.ts), cleaned the way the editor cleans
// it. → the note ('' for none), or null after a problem was said.
function routineNoteInput(v: unknown, problems: RoutineProblem[]): string | null {
  if (v == null) return ''
  if (typeof v !== 'string') { problems.push({ field: 'note', problem: 'a note is text, or "" for none' }); return null }
  if (v.trim().length > ROUTINE_NOTE_MAX) { problems.push({ field: 'note', problem: `at most ${ROUTINE_NOTE_MAX} characters` }); return null }
  return cleanRoutineNote(v)
}

// The routine's own rule (#1258): one of the reps rules, or 'default' for the profile's. → the
// rule to store, or null (none given, 'default', or a problem said).
// The routine's "Keep out of progression" (RoutineEdit): true or false.
function excludedInput(v: unknown, problems: RoutineProblem[]): boolean | null {
  if (v == null) return null
  if (typeof v !== 'boolean') { problems.push({ field: 'exclude_from_progression', input: v, problem: 'true or false' }); return null }
  return v
}

function routinePolicy(v: string | null | undefined, problems: RoutineProblem[]): string | null {
  if (v == null || v === 'default') return null
  // A training-max rule needs a TM per lift: it is an exercise's own rule, never a routine's.
  if (!ROUTINE_POLICIES.includes(v)) { problems.push({ field: 'policy', problem: `one of ${ROUTINE_POLICIES.join(', ')}, or default` }); return null }
  return v
}

/**
 * A new routine into `S` (mutated), and the exercises it made (`created`, create_custom). `input`:
 * { name, exercises: [{ exercise, create_custom?, body_part?, sets?, reps? | seconds?,
 * reps_min?, policy?, superset?, bands?, weight?, rest_sec?, minutes?, speed?, incline?, note?,
 * training_max?, training_max_increment?, accumulation_percent?, intensification_*?,
 * back_off_percent?, back_off_reps?, sets_to_failure? }], policy?, folder?, note?, weekdays?, unit?,
 * speed_unit? }. → { routine } or { problems } (S untouched).
 */
export function createRoutine(S: RoutineProfile, input: RoutineInput | null | undefined, { id }: { id?: string } = {}): { routine: PlanRoutine; created: CustomExercise[]; problems?: undefined } | { problems: RoutineProblem[]; routine?: undefined } {
  const problems: RoutineProblem[] = []
  const name = clean(input?.name, ROUTINE_LIMITS.maxName)
  if (!name) problems.push({ field: 'name', problem: 'a routine needs a name' })
  if ((S.routines || []).some(r => r && String(r.name || '').toLowerCase() === name.toLowerCase())) {
    problems.push({ field: 'name', problem: 'a routine with this name exists already; update it, or pick another name' })
  }
  const unit = input?.unit === 'lb' || input?.unit === 'kg' ? input.unit : S.unit === 'lb' ? 'lb' : 'kg'
  const speedUnit = input?.speed_unit === 'kmh' || input?.speed_unit === 'mph' ? input.speed_unit : speedUnitOf(S)
  const prog = routinePolicy(input?.policy, problems)
  const made: CustomExercise[] = []
  const ex = slotsOf(S, input?.exercises, null, unit, speedUnit, 'exercises', problems, prog ? { prog } : null, made)
  const days: Weekdays = input?.weekdays == null ? { days: null } : weekdaysOf(input.weekdays)
  if (days.problem) problems.push({ field: 'weekdays', problem: days.problem })
  const folder = input?.folder == null ? null : routineFolder(input.folder, S.routines || [], problems)
  const note = routineNoteInput(input?.note, problems)
  const excluded = excludedInput(input?.exclude_from_progression, problems)
  if (problems.length) return { problems }
  const routine: PlanRoutine = { id: id || 'mr' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, emoji: 'figureStrength', ...(prog ? { prog } : {}), ...(folder ? { folder } : {}), ...(note ? { note } : {}), ...(excluded ? { excludeFromProgression: true } : {}), ex }
  cleanupSg(routine.ex)
  keepMade(S, made)
  S.routines = [...(S.routines || []), routine]
  if (days.days) placeOnWeekdays(S, routine.id, days.days)
  return { routine, created: made }
}

/**
 * update_routine's `patch_exercises` as the whole exercise list it means: every slot named by its
 * own id, in its place (which keeps all it has, slotsOf), with each patch's fields on the slot it
 * names, by `position` (1-based) or `exercise` (an id or a name, the first such slot; `position`
 * picks one the routine holds twice). → { exercises, from: the patch index of each place } or null
 * with problems. A patch changes a slot: it never adds, takes away or moves one.
 */
function patchedList(S: RoutineProfile, old: PlanSlot[], raw: unknown, problems: RoutineProblem[]): { exercises: RoutineExerciseInput[], from: (number | undefined)[] } | null {
  if (!Array.isArray(raw) || !raw.length) { problems.push({ field: 'patch_exercises', problem: 'a list of the slots to change, each with exercise or position' }); return null }
  const list: RoutineExerciseInput[] = old.map(s => ({ exercise: s.id }))
  const from: (number | undefined)[] = []
  const at = (k: number): string => `patch_exercises[${k}]`
  const candidates = old.map((s, j) => ({ position: j + 1, id: s.id }))
  const n = problems.length
  ;(raw as (RoutineExerciseInput & { position?: unknown })[]).forEach((p, k) => {
    const pos = p?.position
    if (pos != null && !(Number.isInteger(pos) && (pos as number) >= 1 && (pos as number) <= old.length)) { problems.push({ field: `${at(k)}.position`, input: pos, problem: `the exercise's place in the routine, 1 to ${old.length}` }); return }
    const ref = p?.exercise
    if (pos == null && (typeof ref !== 'string' || !ref.trim())) { problems.push({ field: at(k), problem: 'exercise (an id or name in the routine) or position (1-based)' }); return }
    let j = pos != null ? (pos as number) - 1 : -1
    if (typeof ref === 'string' && ref.trim()) {
      const id = old.some(s => s.id === ref) ? ref : resolveExercise(S, ref).id
      const hits = old.map((s, i) => (s.id === id ? i : -1)).filter(i => i >= 0)
      if (pos != null && old[j]!.id !== id) { problems.push({ field: `${at(k)}.exercise`, input: ref, problem: 'not the exercise at that position', candidates }); return }
      if (pos == null) {
        if (!hits.length) { problems.push({ field: `${at(k)}.exercise`, input: ref, problem: 'not in this routine: patch_exercises changes slots it has (add one with add_exercises, swap one with exercises)', candidates }); return }
        if (hits.length > 1) { problems.push({ field: at(k), input: ref, problem: 'the routine holds this exercise more than once: give position', candidates }); return }
        j = hits[0]!
      }
    }
    if (from[j] != null) { problems.push({ field: at(k), input: pos ?? ref, problem: `the same slot as patch_exercises[${from[j]}]` }); return }
    if (p?.create_custom != null) { problems.push({ field: `${at(k)}.create_custom`, problem: 'a patch changes a slot the routine has; make a new exercise with add_exercises or exercises' }); return }
    const { position: _drop, ...fields } = p
    list[j] = { ...fields, exercise: old[j]!.id }
    from[j] = k
  })
  return problems.length > n ? null : { exercises: list, from }
}

/**
 * An existing routine changed in `S` (mutated). `patch`: { name?, exercises? (the whole new list),
 * add_exercises? (appended), policy?, folder? ('' takes it out of its folder), note? ('' clears
 * it), weekdays? (the days
 * it is on, all of them), unit?, speed_unit? }.
 */
export function updateRoutine(S: RoutineProfile, routineId: string, patch: RoutinePatch | null | undefined): { routine: PlanRoutine; created: CustomExercise[]; problems?: undefined } | { problems: RoutineProblem[]; routine?: undefined } {
  const i = (S.routines || []).findIndex(r => r && r.id === routineId)
  if (i < 0) return { problems: [{ field: 'routine_id', problem: 'no routine with this id; list_routines has them' }] }
  const old = S.routines[i]!
  const problems: RoutineProblem[] = []
  const next: PlanRoutine = { ...old }
  if (patch?.name != null) {
    const name = clean(patch.name, ROUTINE_LIMITS.maxName)
    if (!name) problems.push({ field: 'name', problem: 'a routine needs a name' })
    else if (S.routines.some((r, j) => j !== i && r && String(r.name || '').toLowerCase() === name.toLowerCase())) problems.push({ field: 'name', problem: 'another routine has this name' })
    else next.name = name
  }
  const unit = patch?.unit === 'lb' || patch?.unit === 'kg' ? patch.unit : S.unit === 'lb' ? 'lb' : 'kg'
  const speedUnit = patch?.speed_unit === 'kmh' || patch?.speed_unit === 'mph' ? patch.speed_unit : speedUnitOf(S)
  if (patch?.policy != null) {
    const prog = routinePolicy(patch.policy, problems)
    if (prog) next.prog = prog
    else if (patch!.policy === 'default') next.prog = ''
  }
  const oldEx = Array.isArray(old.ex) ? old.ex : []
  const made: CustomExercise[] = []
  if (patch?.exercises != null && patch?.patch_exercises != null) problems.push({ field: 'patch_exercises', problem: 'exercises (the whole new list) or patch_exercises (some slots changed in place), not both' })
  else if (patch?.exercises != null) next.ex = slotsOf(S, patch.exercises, oldEx, unit, speedUnit, 'exercises', problems, next, made)
  else if (patch?.patch_exercises != null) {
    const list = patchedList(S, oldEx, patch.patch_exercises, problems)
    if (list) {
      const mine: RoutineProblem[] = []
      next.ex = slotsOf(S, list.exercises, oldEx, unit, speedUnit, 'exercises', mine, next, made)
      // Said against the call: the k-th patch, not the slot's place in the whole list.
      problems.push(...mine.map(pr => ({ ...pr, field: pr.field.replace(/^exercises\[(\d+)\]/, (m, j) => (list.from[Number(j)] != null ? `patch_exercises[${list.from[Number(j)]}]` : `exercises[${j}]`)) })))
    }
  }
  if (patch?.add_exercises != null) next.ex = [...(next.ex || oldEx), ...slotsOf(S, patch.add_exercises, null, unit, speedUnit, 'add_exercises', problems, next, made)]
  if ((next.ex || []).length > ROUTINE_LIMITS.maxExercises) problems.push({ field: 'exercises', problem: `at most ${ROUTINE_LIMITS.maxExercises}` })
  const days: Weekdays = patch?.weekdays == null ? { days: null } : weekdaysOf(patch.weekdays)
  if (days.problem) problems.push({ field: 'weekdays', problem: days.problem })
  if (patch?.folder != null) {
    const folder = routineFolder(patch.folder, S.routines.filter((_, j) => j !== i), problems)
    // Out of its folder is the name emptied, never the key taken away: the MCP writes without
    // stamps, and for such a writer the server puts back a key the stored copy has and the sent one
    // lacks (api/sync-stamps.js keepKeys; `folder` is no key a v1.3.9 app drops, #1746), so the
    // folder would come back. Every reader takes '' as no folder (folderOf). A routine that never
    // had one gets no key at all.
    if (folder != null && (folder || 'folder' in old)) next.folder = folder
  }
  if (patch?.exclude_from_progression != null) {
    // Off by value (false), never the key taken away, for the same reason as the folder below.
    const excluded = excludedInput(patch.exclude_from_progression, problems)
    if (excluded != null && (excluded || 'excludeFromProgression' in old)) next.excludeFromProgression = excluded
  }
  if (patch?.note != null) {
    // Cleared by value for the same reason: `note: ''`, which routineNoteOf reads as none.
    const note = routineNoteInput(patch.note, problems)
    if (note != null && (note || 'note' in old)) next.note = note
  }
  if (problems.length) return { problems }
  if (next.ex !== old.ex) {
    next.ex = next.ex.map(s => ({ ...s }))
    const before = next.ex.map(s => ({ ...s }))
    cleanupSg(next.ex)
    keepCleared(before, next.ex)
  }
  const routines = [...S.routines]
  routines[i] = next
  S.routines = routines
  keepMade(S, made)
  if (days.days) placeOnWeekdays(S, routineId, days.days)
  return { routine: next, created: made }
}

/** A routine gone from `S` (mutated), off every weekday and date it was planned on. */
export function removeRoutine(S: RoutineProfile, routineId: string): { routine: PlanRoutine; dropped: unknown; problems?: undefined } | { problems: RoutineProblem[]; routine?: undefined } {
  const r = (S.routines || []).find(x => x && x.id === routineId)
  if (!r) return { problems: [{ field: 'routine_id', problem: 'no routine with this id; list_routines has them' }] }
  S.routines = [...S.routines]
  S.week = { ...(S.week || {}) }
  S.dayPlan = { ...(S.dayPlan || {}) }
  if (S.dayPlanIds) S.dayPlanIds = { ...S.dayPlanIds }
  const dropped = deleteRoutine(S, routineId)
  return { routine: r, dropped }
}

/** The weekdays a routine is planned on, as names. */
export const routineWeekdays = (S: RoutineProfile | null | undefined, id: unknown): string[] => WEEKDAYS.filter((_, d) => ([] as unknown[]).concat((S?.week as Record<number, unknown> | undefined)?.[d] ?? []).includes(id))

// A date's own plan (the Day sheet; lib/day-pick.ts), for the MCP server's plan_day: what the
// Day sheet does when a date is tapped. One routine or several (trained as one session), a rest
// day, or back to the weekly plan. A pick that is just the weekday's routines is the weekly plan
// again, as the Day sheet stores it, so a date never holds an override that changes nothing.
export const PLAN_DAY_AHEAD = 366

export interface PlanDayInput {
  date?: unknown
  routine_ids?: unknown
  rest?: unknown
  /** The day's own numbers per routine (lib/day-session.ts): [] takes them all away. */
  targets?: unknown
  /** The unit `targets` weights are in; the profile's when omitted. */
  unit?: unknown
  /** true: `targets` changes only the exercises (and notes) it names, the date's other numbers stay. */
  merge?: unknown
}

/** An exercise whose numbers for the date a plan_day call took away (plan_day's dropped_targets). */
export interface DroppedTarget { routine_id: string, exercise_id: string, position: number }

// The exercises each routine has numbers for on `iso`, by routine and slot.
function dayNumbers(S: State, iso: ISODate, rids: string[]): Map<string, DroppedTarget> {
  const out = new Map<string, DroppedTarget>()
  for (const rid of rids) {
    const routine = (S.routines || []).find(r => r && r.id === rid)
    const t = targetFor(S, rid, iso)
    if (!routine || !t || !targetFits(t, routine)) continue
    for (const e of t.ex || []) {
      const slot = targetSlotOf(routine, e)
      out.set(`${rid}|${slot}`, { routine_id: rid, exercise_id: e.id, position: slot + 1 })
    }
  }
  return out
}

/** At most this many sets an exercise's day target holds (lib/session-targets.js). */
export const DAY_TARGET_MAX_SETS = TARGET_MAX_ROWS

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const realDate = (iso: string): boolean => {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date(Date.UTC(y!, m! - 1, d!))
  return t.getUTCFullYear() === y && t.getUTCMonth() === m! - 1 && t.getUTCDate() === d
}
const daysBetween = (a: ISODate, b: ISODate): number => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000)

/** The weekday plan's routines for a date (S.week, the ids that still name a routine). */
export function weekdayIds(S: RoutineProfile, iso: ISODate): string[] {
  const wd = new Date(iso + 'T12:00:00Z').getUTCDay()
  const ids = ([] as unknown[]).concat((S.week as Record<number, unknown> | undefined)?.[wd] ?? [])
  return ids.filter((id): id is string => typeof id === 'string' && (S.routines || []).some(r => r && r.id === id))
}

/** What a date holds by hand: { rest: true }, { routine_ids }, or null (it follows the weekly plan). */
export function dayOverride(S: RoutineProfile, iso: ISODate): { rest: true } | { routine_ids: string[] } | null {
  if ((S.dayPlan as Record<string, unknown> | undefined)?.[iso] === 'rest') return { rest: true }
  const ids = dayPick(S, iso)
  return ids.length ? { routine_ids: ids } : null
}

/**
 * Plans `input.date` (today or later, at most PLAN_DAY_AHEAD days on) in `S` (mutated): the
 * routines in `routine_ids`, in that order, or a rest day (`rest: true`), or `routine_ids: []` for
 * the weekly plan again. → { date, before, after } or { problems }.
 */
export function planDay(S: RoutineProfile, input: PlanDayInput | null | undefined, today: ISODate, by?: string): { date: ISODate; before: ReturnType<typeof dayOverride>; after: ReturnType<typeof dayOverride>; targets_set: string[]; targets_cleared: number; dropped_targets: DroppedTarget[]; problems?: undefined } | { problems: RoutineProblem[] } {
  const problems: RoutineProblem[] = []
  const date = typeof input?.date === 'string' ? input.date.trim() : ''
  if (!ISO_DATE.test(date) || !realDate(date)) problems.push({ field: 'date', input: input?.date ?? null, problem: 'a date as YYYY-MM-DD' })
  else if (date < today) problems.push({ field: 'date', input: date, problem: `${date} is in the past (today is ${today}); a past session is logged with log_workout, not planned` })
  else if (daysBetween(today, date) > PLAN_DAY_AHEAD) problems.push({ field: 'date', input: date, problem: `at most ${PLAN_DAY_AHEAD} days ahead` })
  const rest = input?.rest === true
  const given = input?.routine_ids
  if (rest && given != null && !(Array.isArray(given) && !given.length)) problems.push({ field: 'rest', problem: 'a rest day holds no routines: pass rest: true or routine_ids, not both' })
  if (!rest && given == null && input?.targets == null) problems.push({ field: 'routine_ids', problem: 'pass routine_ids (the routines for that day, [] for the weekly plan again), rest: true, or targets for the routines the date already holds' })
  const ids: string[] = []
  if (!rest && given != null) {
    if (!Array.isArray(given)) problems.push({ field: 'routine_ids', input: given, problem: 'a list of routine ids from list_routines' })
    else {
      for (const [i, id] of given.entries()) {
        const hit = (S.routines || []).find(r => r && r.id === id)
        if (!hit) problems.push({ field: `routine_ids[${i}]`, input: id ?? null, problem: 'no routine with this id', candidates: (S.routines || []).filter(Boolean).map(r => ({ id: r.id, name: r.name })) })
        else if (!ids.includes(hit.id)) ids.push(hit.id)
      }
    }
  }
  if (input?.merge != null && typeof input.merge !== 'boolean') problems.push({ field: 'merge', input: input.merge, problem: 'true or false' })
  if (input?.merge === true && input?.targets == null) problems.push({ field: 'merge', problem: 'merge goes with targets: it says to keep the date\'s numbers targets does not name' })
  if (problems.length) return { problems }
  const merge = input?.merge === true
  const before = dayOverride(S, date)
  const beforeIds = effectiveRoutineIds(S as unknown as State, date, today)
  const had = dayNumbers(S as unknown as State, date, beforeIds)
  // With targets the change is made on a copy first: their problems leave the date as it was.
  const W = input?.targets != null ? structuredClone(S) : S
  if (rest || given != null) {
    W.dayPlan = { ...(W.dayPlan || {}) }
    if (W.dayPlanIds) W.dayPlanIds = { ...W.dayPlanIds }
    const weekly = weekdayIds(W, date)
    setDayPick(W, date, rest ? 'rest' : !ids.length || ids.join('\n') === weekly.join('\n') ? null : ids)
  }
  const Wt = W as unknown as State
  const planned = effectiveRoutineIds(Wt, date, today)
  const now = Date.now()
  // A routine the date no longer holds takes its numbers for the date with it.
  let cleared = 0
  for (const rid of beforeIds) if (!planned.includes(rid)) cleared += clearDayTargets(Wt, date, rid, now)
  const set: string[] = []
  if (input?.targets != null) {
    const out = applyDayTargets(Wt, date, planned, input.targets, input.unit, by, now, merge)
    if (out.problems) return { problems: out.problems }
    cleared += out.cleared
    set.push(...out.set)
  }
  if (W !== S) {
    const s = S as Record<string, unknown>, w = W as Record<string, unknown>
    for (const k of ['dayPlan', 'dayPlanIds', 'sessionTargets']) { if (k in w) s[k] = w[k]; else delete s[k] }
  }
  // Every exercise that had numbers for the date and has none now, whichever way it lost them: a
  // routine taken off the date, or targets that did not name it (without merge).
  const has = dayNumbers(S as unknown as State, date, effectiveRoutineIds(S as unknown as State, date, today))
  const dropped = [...had].filter(([k]) => !has.has(k)).map(([, v]) => v)
  return { date, before, after: dayOverride(S, date), targets_set: set, targets_cleared: cleared, dropped_targets: dropped }
}

interface DayTargetSetInput { weight?: unknown, reps?: unknown, left_reps?: unknown, right_reps?: unknown, left?: unknown, right?: unknown, seconds?: unknown, rest_sec?: unknown, warmup?: unknown, type?: unknown, to_total?: unknown, extra_reps?: unknown, burst_rest_sec?: unknown, drops?: unknown, percent?: unknown }
/**
 * A day's set of its own Set type (session-targets.js typedRows), in the MCP's words: type
 * 'straight', 'restpause' (to_total, the set's reps in all, or extra_reps, the reps the bursts
 * add; burst_rest_sec) or 'dropset' (drops, percent). Numbers left out are the routine's own for
 * that type, else a rest-pause to three past the set's reps and one drop of 20 %. No type keeps
 * the routine's Set type for the set.
 */
function dayRowType(x: DayTargetSetInput, row: SessionTargetRow, mode: string, sat: string, problems: RoutineProblem[]): void {
  const own: Record<string, string[]> = { restpause: ['to_total', 'extra_reps', 'burst_rest_sec'], dropset: ['drops', 'percent'], straight: [] }
  const all = ['to_total', 'extra_reps', 'burst_rest_sec', 'drops', 'percent'] as const
  const type = x?.type
  if (type == null) {
    for (const k of all) if (x?.[k] != null) problems.push({ field: `${sat}.${k}`, input: x[k], problem: 'give type ("restpause" or "dropset") with it' })
    return
  }
  if (typeof type !== 'string' || !own[type]) { problems.push({ field: `${sat}.type`, input: type, problem: '"straight", "restpause" or "dropset"' }); return }
  if (row.warmup) { problems.push({ field: `${sat}.type`, input: type, problem: 'a warm-up set has no Set type' }); return }
  if (mode !== 'reps') { problems.push({ field: `${sat}.type`, input: type, problem: 'only a rep exercise has a Set type' }); return }
  for (const k of all) if (x[k] != null && !own[type]!.includes(k)) problems.push({ field: `${sat}.${k}`, input: x[k], problem: `not for a ${type} set` })
  if (x.to_total != null && x.extra_reps != null) problems.push({ field: `${sat}.to_total`, input: x.to_total, problem: 'to_total (the set\'s reps in all) or extra_reps (the reps the bursts add), not both' })
  const L = ROW_TYPE_LIMITS
  const num = (k: typeof all[number], lim: readonly number[], key: keyof SessionTargetRow): void => {
    const v = x[k]
    if (v == null || !own[type]!.includes(k)) return
    if (!Number.isInteger(v) || (v as number) < lim[0]! || (v as number) > lim[1]!) problems.push({ field: `${sat}.${k}`, input: v, problem: `a whole number, ${lim[0]} to ${lim[1]}` })
    else (row as Record<string, unknown>)[key] = v
  }
  row.type = type as SessionTargetRow['type']
  num('to_total', L.total, 'total'); num('extra_reps', L.extra, 'extra'); num('burst_rest_sec', L.burstRest, 'burstRest')
  num('drops', L.drops, 'drops'); num('percent', L.pct, 'pct')
}

interface DayTargetExInput { exercise_id?: unknown, position?: unknown, note?: unknown, sets?: unknown }
interface DayTargetInput { routine_id?: unknown, note?: unknown, exercises?: unknown }

/**
 * plan_day's `targets`, in the MCP's words, onto the date (S mutated): each routine's numbers for
 * that day (lib/day-session.ts setDayTarget), checked whole before anything is written. They
 * replace the date's numbers: a routine the date holds and `targets` does not name has its taken
 * away, and [] takes them all away. With `merge`, only what `targets` names changes: each named
 * exercise's sets (and the routine's day note when given) over the numbers the date had, which are
 * kept (in this call's unit), and a routine it does not name keeps its own.
 */
function applyDayTargets(S: State, date: ISODate, planned: string[], raw: unknown, rawUnit: unknown, by: string | undefined, now: number, merge = false): { problems: RoutineProblem[], set?: undefined, cleared?: undefined } | { problems?: undefined, set: string[], cleared: number } {
  const problems: RoutineProblem[] = []
  if (!Array.isArray(raw)) return { problems: [{ field: 'targets', input: raw, problem: 'a list, one entry per routine ([] takes the date\'s numbers away)' }] }
  const unit: WeightUnit = rawUnit === 'kg' || rawUnit === 'lb' ? rawUnit : S.unit === 'lb' ? 'lb' : 'kg'
  if (rawUnit != null && rawUnit !== 'kg' && rawUnit !== 'lb') problems.push({ field: 'unit', input: rawUnit, problem: 'kg or lb' })
  const named = new Set<string>()
  const built: { rid: string, ex: SessionTargetEx[], note: string, keepNote?: true }[] = []
  ;(raw as DayTargetInput[]).forEach((t, i) => {
    const at = `targets[${i}]`
    const rid = typeof t?.routine_id === 'string' ? t.routine_id : ''
    const routine = (S.routines || []).find(r => r && r.id === rid)
    if (!routine) { problems.push({ field: `${at}.routine_id`, input: t?.routine_id ?? null, problem: 'no routine with this id', candidates: (S.routines || []).filter(Boolean).map(r => ({ id: r.id, name: r.name })) }); return }
    if (!planned.includes(rid)) { problems.push({ field: `${at}.routine_id`, input: rid, problem: `${date} does not hold this routine: plan it for the date (routine_ids) in the same call` }); return }
    if (named.has(rid)) { problems.push({ field: `${at}.routine_id`, input: rid, problem: 'named twice' }); return }
    named.add(rid)
    if (t?.note != null && typeof t.note !== 'string') problems.push({ field: `${at}.note`, input: t.note, problem: 'text' })
    const list = t?.exercises == null ? [] : t.exercises
    if (!Array.isArray(list)) { problems.push({ field: `${at}.exercises`, input: list, problem: 'a list of exercises' }); return }
    const ex: SessionTargetEx[] = []
    ;(list as DayTargetExInput[]).forEach((e, k) => {
      const eat = `${at}.exercises[${k}]`
      const exs = routine.ex || []
      const pos = e?.position
      if (pos != null && !(Number.isInteger(pos) && (pos as number) >= 1 && (pos as number) <= exs.length)) { problems.push({ field: `${eat}.position`, input: pos, problem: `the exercise's place in the routine, 1 to ${exs.length}` }); return }
      const slot = pos != null ? (pos as number) - 1 : exs.findIndex(x => x && x.id === e?.exercise_id)
      const cfg = exs[slot]
      if (!cfg || (e?.exercise_id != null && cfg.id !== e.exercise_id)) {
        problems.push({ field: `${eat}.exercise_id`, input: e?.exercise_id ?? null, problem: pos != null ? 'not the exercise at that position' : 'not in this routine', candidates: exs.map((x, j) => ({ position: j + 1, id: x.id })) })
        return
      }
      const mode = modeOf(cfg)
      if (mode === 'cardio' || mode === 'distance') { problems.push({ field: eat, input: cfg.id, problem: 'cardio is not supported in plan_day targets: leave it out and it opens from the routine, or change its minutes, speed and incline on the routine with update_routine' }); return }
      if (mode === 'time' && isPerSide(cfg)) { problems.push({ field: eat, input: cfg.id, problem: 'a hold done once per side is not supported in plan_day targets: leave it out and it opens from the routine' }); return }
      if (e?.note != null && typeof e.note !== 'string') problems.push({ field: `${eat}.note`, input: e.note, problem: 'text' })
      const sets = Array.isArray(e?.sets) ? e.sets as DayTargetSetInput[] : []
      if (!sets.length || sets.length > DAY_TARGET_MAX_SETS) { problems.push({ field: `${eat}.sets`, input: e?.sets ?? null, problem: `1 to ${DAY_TARGET_MAX_SETS} sets` }); return }
      const rows: SessionTargetRow[] = []
      sets.forEach((x, j) => {
        const sat = `${eat}.sets[${j}]`
        const w = x?.weight, r = x?.reps, sec = x?.seconds, rest = x?.rest_sec
        const row: SessionTargetRow = {}
        if (w != null) { if (typeof w !== 'number' || !(w >= 0) || w > 2000) problems.push({ field: `${sat}.weight`, input: w, problem: `0 to 2000 ${unit}` }); else row.w = w }
        if (mode === 'time') {
          if (!Number.isInteger(sec) || (sec as number) < 1 || (sec as number) > 3600) problems.push({ field: `${sat}.seconds`, input: sec ?? null, problem: 'seconds, 1 to 3600: this exercise is timed' })
          else row.sec = sec as number
        } else if (isPerSide(cfg) && (x?.left_reps != null || x?.right_reps != null || x?.left != null || x?.right != null)) {
          // A per-side exercise: each side's own reps ("8 left, 7 right"), as left_reps and
          // right_reps or in log_workout's shape, left: {reps}, right: {reps}, at the set's weight.
          const sideIn = (k: 'left' | 'right'): unknown => {
            const flat = x?.[`${k}_reps`], obj = x?.[k] as { reps?: unknown, weight?: unknown } | null | undefined
            if (obj == null) return flat
            if (flat != null) { problems.push({ field: `${sat}.${k}`, input: obj, problem: `${k} or ${k}_reps, not both` }); return flat }
            if (typeof obj !== 'object') { problems.push({ field: `${sat}.${k}`, input: obj, problem: '{reps}' }); return undefined }
            if (obj.weight != null && obj.weight !== w) problems.push({ field: `${sat}.${k}.weight`, input: obj.weight, problem: 'a day\'s per-side set has one weight: give it as the set\'s weight' })
            return obj.reps
          }
          const side = (v: unknown, k: string): number | null => (Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 100 ? v as number : (problems.push({ field: `${sat}.${k}`, input: v ?? null, problem: 'reps on this side, 1 to 100' }), null))
          const L = side(sideIn('left'), x?.left != null ? 'left.reps' : 'left_reps'), R = side(sideIn('right'), x?.right != null ? 'right.reps' : 'right_reps')
          if (r != null) problems.push({ field: `${sat}.reps`, input: r, problem: 'left_reps and right_reps, or reps (both sides together), not both' })
          if (L != null && R != null) { row.L = L; row.R = R }
          if (w == null) problems.push({ field: `${sat}.weight`, problem: `the weight in ${unit}, 0 for none (on a bodyweight exercise, the load added)` })
        } else {
          if (x?.left_reps != null || x?.right_reps != null || x?.left != null || x?.right != null) problems.push({ field: `${sat}.left_reps`, problem: 'this exercise is not done per side in the routine: give reps' })
          const most = isPerSide(cfg) ? 200 : 100
          if (!Number.isInteger(r) || (r as number) < 1 || (r as number) > most) problems.push({ field: `${sat}.reps`, input: r ?? null, problem: isPerSide(cfg) ? 'reps of both sides together, 2 to 200, or left_reps and right_reps' : 'reps, 1 to 100' })
          else row.r = r as number
          if (w == null) problems.push({ field: `${sat}.weight`, problem: `the weight in ${unit}, 0 for none (on a bodyweight exercise, the load added)` })
        }
        if (rest != null) { if (!Number.isInteger(rest) || (rest as number) < 0 || (rest as number) > REST_MAX) problems.push({ field: `${sat}.rest_sec`, input: rest, problem: `0 to ${REST_MAX} seconds` }); else row.rest = rest as number }
        if (x?.warmup === true) row.warmup = true
        dayRowType(x, row, mode, sat, problems)
        rows.push(row)
      })
      ex.push({ id: cfg.id, slot, rows, ...(typeof e?.note === 'string' && e.note.trim() ? { note: e.note } : {}) })
    })
    built.push({ rid, ex, note: typeof t?.note === 'string' ? t.note : '', ...(merge && t?.note == null ? { keepNote: true } : {}) })
  })
  if (problems.length) return { problems }
  // merge: the numbers the date had for each named routine, under the ones this call sets.
  if (merge) {
    for (const b of built) {
      const routine = (S.routines || []).find(r => r && r.id === b.rid)!
      const cur = targetFor(S, b.rid, date)
      if (!cur || !targetFits(cur, routine)) continue
      const conv = (w: number | undefined): number | undefined => (w == null || cur.unit === unit ? w : convertExact(w, cur.unit, unit, EXACT_STORE))
      const mine = new Set(b.ex.map(e => e.slot))
      const kept = (cur.ex || []).map(e => ({ ...e, slot: targetSlotOf(routine, e) })).filter(e => !mine.has(e.slot))
        .map(e => ({ ...e, rows: e.rows.map(r => ({ ...r, w: conv(r.w) })) }))
      b.ex = [...kept, ...b.ex].sort((x, y) => (x.slot ?? 0) - (y.slot ?? 0))
      if (b.keepNote) b.note = cur.note || ''
    }
  }
  // Checked whole on a copy first: nothing is written unless every routine's numbers apply.
  const trial = structuredClone({ routines: S.routines, unit: S.unit, sessionTargets: S.sessionTargets }) as State
  for (const b of built) {
    const r = setDayTarget(trial, b.rid, date, { unit, ex: b.ex, note: b.note, ...(by ? { by } : {}) }, now)
    if (!r.ok) problems.push(...r.errors.map(e => ({ field: `targets[${built.indexOf(b)}]`, input: b.rid, problem: e })))
  }
  if (problems.length) return { problems }
  let cleared = 0
  if (!merge) for (const rid of planned) if (!named.has(rid)) cleared += clearDayTargets(S, date, rid, now)
  const set: string[] = []
  for (const b of built) {
    const r = setDayTarget(S, b.rid, date, { unit, ex: b.ex, note: b.note, ...(by ? { by } : {}) }, now)
    if (r.ok && r.id) set.push(b.rid)
  }
  return { set, cleared }
}
