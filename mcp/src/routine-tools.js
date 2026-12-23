/* The plan's write tools: create_routine, update_routine and delete_routine (#960, #310), and
   create_exercise (#1596), one of the user's own exercises with no routine and no session. They save
   through the openGym api like log_workout (api-client.js), with a paired session or a scoped token
   that holds Plans at "Change directly". The rules are frontend/src/lib/routine-write.js.

   The revision contract (#310): list_routines and get_routine say the profile's `revision`. An edit
   given `expected_revision` and a delete (which always needs one, and confirm: true) are written over
   exactly that revision or not at all: when the profile moved, the answer is a conflict to read again
   and put to the user, never a retry against data the user did not see. A new routine, or an edit
   without expected_revision, is built again on the current document after a conflict, like a
   logged workout. */
import crypto from 'node:crypto'
import { z } from 'zod'
import { getRoutine, withCustomsIndexed, todayIso, dayTargetsView, droppedTargetsView, opensAtView } from './tools.js'
import { localUid, invalidate, withProfile, currentProfile } from './state.js'
import { apiConfig, apiFetch, profilePaths } from './api-client.js'
import { savesOf, writeLimit } from './write-tools.js'
import { createRoutine, updateRoutine, removeRoutine, routineWeekdays, planDay, weekdayIds, DAY_TARGET_MAX_SETS, ROUTINE_LIMITS, WARMUP_LIMITS, WEEKDAYS, POLICY_INPUTS, TM_LIMITS, PLAN_DAY_AHEAD, TARGET_RIR_MAX, INTENSIFIER_LIMITS } from '../../frontend/src/lib/routine-write.ts'
import { MAX_PYRAMID_SETS } from '../../frontend/src/lib/pyramid.js'
import { ROUTINE_POLICIES } from '../../frontend/src/lib/progression.ts'
import { TM_DEFAULTS } from '../../frontend/src/lib/training-max.ts'
import { BACKOFF_PCT_MIN, BACKOFF_PCT_MAX } from '../../frontend/src/lib/backoff.js'
import { ROUTINE_NOTE_MAX } from '../../frontend/src/lib/routine-note.ts'
import { REP_HOLD_MAX } from '../../frontend/src/lib/rep-hold.ts'
import { FOLDER_MAX } from '../../frontend/src/lib/routine-folders.js'
import { BODY_PARTS, CUSTOM_NAME_MAX, createCustomExercise } from '../../frontend/src/lib/log-workout.ts'
import { REST_MAX, TARGET_NOTE_MAX } from '../../frontend/src/lib/session-targets.js'
import { ALL_EQUIPMENT } from '../../frontend/src/lib/equipment.js'
import { MUSCLES } from '../../frontend/src/lib/muscles.ts'
import { LOADING_INPUTS, setLoading } from '../../frontend/src/lib/loading-write.ts'

const MAX_ATTEMPTS = 3
const fail = (code, message) => Object.assign(new Error(message), { code })

/**
 * Reads the profile, applies `change(S)` (→ { problems } | { result }), and writes it back over the
 * revision it read (PUT with baseRev), building again on a conflict. log_bodyweight writes this way too.
 * `exact`: a revision the write must land on, no retry. → the tool's answer.
 */
export async function writePlan({ change, exact = null, dryRun = false, env, fetchImpl, view }) {
  const cfg = apiConfig(env)
  const opts = fetchImpl ? { fetchImpl } : {}
  const paths = profilePaths(cfg)
  const now = Date.now()
  const saves = savesOf(crypto.createHash('sha256').update(cfg.token).digest('hex'), now)
  const limit = writeLimit(env ?? process.env)
  if (!dryRun && saves.length >= limit) throw fail('ERATE', `already ${limit} saves in the last hour, the most this takes in one go; nothing was saved`)
  const me = await apiFetch(cfg, paths.me, opts)
  const uid = me.body?.user?.id
  if (typeof uid !== 'string' || !uid) throw fail('EAPI', `the openGym server did not say which profile the token belongs to (GET ${paths.me}); nothing was saved`)
  const local = localUid()
  if (local && local !== uid) {
    console.error(`[opengym-mcp] the token is for profile ${uid}, this server reads ${local}`)
    throw fail('EPROFILE', 'the token belongs to another profile than the one this server reads: nothing was saved (the ids are on the server\'s stderr)')
  }
  let got = await apiFetch(cfg, paths.data, opts)
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const doc = got.body?.state
    if (!doc || typeof doc !== 'object') throw fail('ENOSTATE', 'this profile has no synced data on the server yet: open openGym and sign in on a device once, then try again')
    const rev = got.body.rev ?? 0
    if (exact != null && rev !== exact) {
      return { saved: false, conflict: true, revision: rev, message: `The profile changed since revision ${exact} (it is at ${rev} now). Nothing was saved: read what you were changing again (get_routine, get_workout or get_week_plan), show the user what it is now, and ask before trying again.` }
    }
    const S = structuredClone(doc)
    // Who is writing, for what the app shows beside a day's numbers ("from Claude"): the scoped
    // token's own name. A paired session has none, and the app then says only "planned for this day".
    const by = typeof me.body?.token?.name === 'string' && me.body.token.name.trim() ? me.body.token.name.trim() : undefined
    const out = change(S, { by })
    if (out.problems) return { saved: false, problems: out.problems, next: 'Nothing was saved. Settle these with the user (pick a candidate id, fix a number) and call again.' }
    const shown = view(S, out)
    if (dryRun) return { saved: false, dry_run: true, would_save: shown, revision: rev }
    const put = await apiFetch(cfg, paths.data, { ...opts, method: 'PUT', body: { state: S, baseRev: rev, ...(typeof got.body.wid === 'string' ? { baseWid: got.body.wid } : typeof doc._wid === 'string' ? { baseWid: doc._wid } : {}) } })
    if (put.status !== 409) {
      invalidate()
      saves.push(now)
      console.error(`[opengym-mcp] saved (${out.what}), rev ${put.body?.rev ?? '?'}`)
      return { saved: true, ...shown, revision: put.body?.rev ?? null }
    }
    if (exact != null) {
      return { saved: false, conflict: true, revision: put.body?.rev ?? null, message: 'Another device saved in between. Nothing was saved: read what you were changing again and ask the user before trying again.' }
    }
    if (!put.body?.state || typeof put.body.state !== 'object' || typeof put.body.rev !== 'number') throw fail('EAPI', 'the openGym server answered 409 without the current profile; nothing was saved')
    got = { status: 200, body: { state: put.body.state, rev: put.body.rev, wid: put.body.wid } }
  }
  throw fail('ECONFLICT', `the profile kept changing on the server (${MAX_ATTEMPTS} attempts); nothing was saved, try again in a moment`)
}

// The routine as get_routine reads it, from the document just built.
const routineView = (S, id) => {
  const p = currentProfile()
  const v = withProfile({ ...(p || {}), state: S, user: p?.user || { id: localUid() || 'profile', name: '' } }, () => getRoutine.handler({ routine_id: id }))
  delete v.revision
  return { routine: { ...v, weekdays: routineWeekdays(S, id) } }
}

// The routine, and the user's own exercises the call made for it, so a preview shows both.
const planView = (S, out, id) => ({
  ...routineView(S, id),
  ...(out.created?.length ? { new_custom_exercises: out.created.map(c => ({ id: c.id, name: c.n, body_part: c.bp })) } : {}),
})

const warmupRowSchema = z.looseObject({
  reps: z.number().int().min(1).max(WARMUP_LIMITS.maxReps).describe('Reps of this warm-up set.'),
  percent: z.number().min(0).max(WARMUP_LIMITS.maxPct).optional().describe(`Load as a percent of the work weight (${WARMUP_LIMITS.minPct}-${WARMUP_LIMITS.maxPct}); 0 is the body alone on a weighted bodyweight lift.`),
  weight: z.number().min(0).optional().describe('Load in `unit`; saved as a percent of the exercise\'s work weight (the `weight` in the same call, else the planned one), so the exercise needs one.'),
  bar: z.literal(true).optional().describe('The empty bar.'),
})
const warmupsSchema = z.union([z.array(warmupRowSchema).max(WARMUP_LIMITS.maxRows), z.enum(['auto', 'none'])])
  .describe(`Warm-up sets before the work sets, lightest first, at most ${WARMUP_LIMITS.maxRows}, each with reps and exactly one of percent, weight or bar. Saved as percents of the work weight, as the app's "Keep these warm-ups" does, so they climb with progression. "auto": the app's generated ramp. "none" or []: no warm-ups. Omit to keep what the slot has. Rep exercises only.`)

// One effort value, a [low, high] range, or [] to take the target away.
const effortValue = (lo, hi) => z.number().min(lo).max(hi)
const effortSchema = (lo, hi) => z.union([effortValue(lo, hi), z.array(effortValue(lo, hi)).max(2)])
const intensifierSchema = z.union([
  z.literal('none'),
  z.looseObject({
    type: z.enum(['dropset', 'restpause', 'cluster', 'none']).describe('dropset, restpause or cluster; none takes it away.'),
    on: z.enum(['last', 'every', 'one_set']).optional().describe('Which sets. dropset: "every" (the default) or "last". restpause: "one_set" (the default, the whole exercise is one long rest-pause set) or "last" (the planned sets stay straight and the last one goes on in bursts, "set 3 rest-pause"). Not for cluster.'),
    drops: z.number().int().min(INTENSIFIER_LIMITS.drops[0]).max(INTENSIFIER_LIMITS.drops[1]).optional().describe('dropset: drops after the set, with no rest (default 1).'),
    percent: z.number().int().min(INTENSIFIER_LIMITS.percent[0]).max(INTENSIFIER_LIMITS.percent[1]).optional().describe('dropset: how much lighter each drop is, percent (default 20).'),
    extra_reps: z.number().int().min(1).max(ROUTINE_LIMITS.maxReps).optional().describe('restpause: the reps wanted past the set\'s own, split into short bursts (default the set\'s reps). Not with to_total.'),
    to_total: z.number().int().min(2).max(ROUTINE_LIMITS.maxReps).optional().describe('restpause: the set\'s reps in all, bursts included, for "add reps to 15 total": the bursts are whatever the set\'s own reps leave (12 reps, then 3 in bursts), wherever progression puts those reps. Not with extra_reps.'),
    mini_set_reps: z.number().int().min(1).max(50).optional().describe('cluster: reps in each mini-set (default about a third of the reps).'),
    rest_sec: z.number().int().min(INTENSIFIER_LIMITS.restSec[0]).max(INTENSIFIER_LIMITS.restSec[1]).optional().describe('restpause: rest before each burst (default 15). cluster: rest between mini-sets (default 20).'),
  }),
]).describe('A drop-set, rest-pause or cluster set, as the app\'s Set type plans it, e.g. {type: "restpause", on: "last", extra_reps: 6, rest_sec: 15}, or {type: "restpause", on: "last", to_total: 15} for "set 3 rest-pause, add reps to 15 total". Numbers left out keep what the slot has. Rep exercises without pyramid sets; "none" takes it away.')

const exerciseSchema = z.looseObject({
  exercise: z.string().min(1).max(120).describe('Exercise name as the user said it ("barbell squat"), or an exercise id from search_exercises or an earlier answer (an id never matches the wrong exercise).'),
  create_custom: z.boolean().optional().describe(`Make this the user's own exercise when the library has nothing matching, as log_workout does (named with its first ${CUSTOM_NAME_MAX} characters). Only after the user confirms the name; listed under new_custom_exercises. Not for cardio: make that with create_exercise first.`),
  body_part: z.enum(BODY_PARTS).optional().describe('Body part of a new custom exercise, when its name does not say.'),
  sets: z.number().int().min(1).max(ROUTINE_LIMITS.maxSets).optional().describe('Number of sets. Omit for the profile\'s default (3 unless they set their own).'),
  reps: z.number().int().min(1).max(ROUTINE_LIMITS.maxReps).optional().describe('Reps per set, for a rep exercise. With reps_min it is the top of the rep range.'),
  reps_min: z.number().int().min(1).max(ROUTINE_LIMITS.maxReps).optional().describe('The bottom of a rep range, below reps: "8 to 12" is reps_min 8, reps 12 (what get_routine reads back as reps_min and reps). Only under double, steady or triple progression, set by `policy` here or on the routine.'),
  policy: z.enum(POLICY_INPUTS).optional().describe('This exercise\'s own progression rule, over the routine\'s (get_routine: policy_override). linear, greyskull, double, steady, triple, undulating, density, ladder, wendler (5/3/1), accumulation (accumulation / intensification) or off for reps; time or off for a hold. default takes the override away. wendler and accumulation run on a training max and are set per exercise only. off: no rule at all; it opens at its stored numbers, or at the last session\'s when the profile starts planned sessions from the last session (preview_session: starts_from). To lock an exercise\'s loads for an outside coach whatever the profile says, use managed_by "external" instead.'),
  managed_by: z.enum(['external', 'app']).optional().describe('Who sets this exercise\'s loads (the app\'s "Keep the numbers set here"). external: it always opens at exactly the sets, reps and weight stored here, or at the date\'s own numbers (plan_day targets), never at the progression rule\'s prescription, whatever the profile\'s starts_from; no programme or deload week moves it either. The rule stays set and its suggestion still shows in preview_session (prescription_applied: false); the sessions are logged, count in history, PRs and 1RMs as usual. app (the default): the rule decides. Reps exercises and holds only.'),
  training_max: z.number().positive().optional().describe('The training max (TM) wendler and accumulation work every set out of, in `unit`. Omit to start from 90 % of the best estimated 1RM, or to keep the one the slot has. Setting it starts the rule again from week 1 / accumulation.'),
  training_max_increment: z.number().positive().optional().describe('What the training max goes up by each new cycle, in `unit`. Omit for the exercise\'s weight step.'),
  accumulation_percent: z.number().min(TM_LIMITS.pct[0]).max(TM_LIMITS.pct[1]).optional().describe(`accumulation only: the share of the training max the accumulation sets use, percent (default ${TM_DEFAULTS.accPct}). Their reps climb from reps_min to reps.`),
  intensification_sets: z.number().int().min(TM_LIMITS.intSets[0]).max(TM_LIMITS.intSets[1]).optional().describe(`accumulation only: sets of an intensification session (default ${TM_DEFAULTS.intSets}).`),
  intensification_reps: z.number().int().min(TM_LIMITS.intReps[0]).max(TM_LIMITS.intReps[1]).optional().describe(`accumulation only: reps of each intensification set (default ${TM_DEFAULTS.intReps}).`),
  intensification_percent: z.number().min(TM_LIMITS.pct[0]).max(TM_LIMITS.pct[1]).optional().describe(`accumulation only: the share of the training max for intensification, percent (default ${TM_DEFAULTS.intPct}).`),
  intensification_sessions: z.number().int().min(TM_LIMITS.intWins[0]).max(TM_LIMITS.intWins[1]).optional().describe(`accumulation only: good intensification sessions before the training max goes up and accumulation starts over (default ${TM_DEFAULTS.intWins}).`),
  back_off_percent: z.number().min(0).max(BACKOFF_PCT_MAX).optional().describe(`Top set, then back-off sets: every set after the first at this percent of the top set (${BACKOFF_PCT_MIN} to ${BACKOFF_PCT_MAX}), e.g. 90 for "100 kg, then 3 × 90 kg". 0 goes back to stepping each set down by the weight step. Rep exercises without pyramid sets or rest-pause.`),
  back_off_reps: z.number().int().min(0).max(ROUTINE_LIMITS.maxReps).optional().describe('Reps of the back-off sets, when they differ from the top set\'s (e.g. top set 5, back-off sets 8). Needs back_off_percent; 0 gives them the top set\'s reps again.'),
  sets_to_failure: z.union([z.enum(['last', 'all']), z.array(z.number().int().min(1).max(ROUTINE_LIMITS.maxSets)).max(ROUTINE_LIMITS.maxSets)]).optional().describe('Sets planned to failure: "last", "all", or the set numbers (1 is the first set), e.g. [3, 4]. [] for none. Omit to keep what the slot has.'),
  superset: z.string().max(20).optional().describe('A superset label ("A", "B"). Exercises next to each other with the same label are done as one superset (a pair, a tri-set, a circuit) and rest once, after the round, taking the longest rest_sec of the group. "" takes the exercise out of its superset; omitted, update_routine keeps the group the slot had.'),
  bands: z.array(z.string().min(1).max(40)).max(4).optional().describe('The resistance bands each set starts with, by the profile\'s band names or ids (they climb to heavier bands once every set reaches the top of the reps). [] takes them away. Do not give a band\'s resistance as weight: on a band exercise a weight is refused, since it would stop the bands from moving up.'),
  seconds: z.number().int().min(1).max(ROUTINE_LIMITS.maxSec).optional().describe('Seconds per set, for a hold (plank). Not with reps.'),
  minutes: z.number().int().min(1).max(360).optional().describe('Cardio target duration in whole minutes. Only for cardio-mode slots; distance-mode slots are rejected. A note does not set this numeric target.'),
  speed: z.number().positive().optional().describe('Positive cardio target speed in speed_unit, or the profile speed unit when omitted. Omit to keep the existing/default speed. For cardio-mode slots only; distance-mode slots are rejected.'),
  incline: z.number().min(0).max(40).optional().describe('Cardio incline in percent (0–40), only on incline-capable cardio such as treadmill/walking in cardio mode. Distance-mode slots are rejected; 0 clears an existing incline.'),
  weight: z.number().min(0).optional().describe('Planned load in `unit`; omit or 0 to start from what the user lifted last time. Not on an exercise loaded with bands (use bands). On cardio it is the load carried through it, a weighted vest or a pack (0 for none): {exercise: "walking", minutes: 45, weight: 10}.'),
  side: z.boolean().optional().describe('Per side (lunges, one-arm rows, side planks). For reps, `reps` stays the TOTAL of both sides, as the app logs it: 3 × 16 per side is 8 each side, and an odd total is rounded up to even. For a hold, the whole hold is done once per side. false switches it off. One-limb exercises start per side already.'),
  bodyweight: z.boolean().optional().describe('Done with the body as the load (no weight asked per set). true sets the weight to 0 unless you pass `weight` too, which is then the load added (a dip belt). Omit to keep what the library says.'),
  increment: z.number().positive().optional().describe('This exercise\'s own progression step: the weight added each time it moves up, in `unit` (e.g. 2.5), or seconds for a hold. Omitted, the step is the profile\'s own (Settings → Weight step) if it set one, the one for this kind of equipment (barbell, dumbbell, cable, machine, added load on a bodyweight lift) before the one for every lift, else the app\'s default for the lift: in lb 10 for legs and back on a barbell or machine and 5 for everything else (dumbbells and kettlebells always 5), in kg 5 and 2.5; a hold goes up by 5 s. A dumbbell or a machine whose weights the gym lists steps to the next one listed. get_routine shows the step in use as increment_effective with increment_source.'),
  warmups: warmupsSchema.optional(),
  rest_sec: z.number().int().min(0).max(ROUTINE_LIMITS.maxRestSec).optional().describe('Rest after each set, seconds. 0 or omitted: the global rest timer.'),
  hold_sec: z.number().int().min(0).max(REP_HOLD_MAX).optional().describe(`Hold each rep: seconds every rep stops in the position before going back to rest (1 to ${REP_HOLD_MAX}), as rehab plans write "3 × 10, hold 5 s". Rep exercises only. 0 takes it away; omitted, update_routine keeps what the slot has.`),
  tempo: z.string().max(20).optional().describe('Lifting tempo, lowering-pause-lift-pause in seconds, each 0 to 9 or X for explosive: "3-1-1-0", or "3-0-1-0" for "3-second lowering". The workout shows it and can count it out. Rep exercises only; "" takes it away.'),
  pyramid: z.array(z.union([z.number().int().min(1).max(ROUTINE_LIMITS.maxReps), z.literal('max')])).max(MAX_PYRAMID_SETS).optional().describe(`One rep target per work set, in order, when sets differ: [12, 10, 8], or "max" for as many reps as possible (at most ${MAX_PYRAMID_SETS} sets). It sets sets and reps, so give it instead of them; [] goes back to sets × reps. As in the app's pyramid sets, the exercise is then not progressed automatically. Per side: each target is the total of both sides.`),
  pyramid_weight: z.array(z.number().min(0)).max(MAX_PYRAMID_SETS).optional().describe('Each work set\'s own load in `unit`, one per pyramid target, e.g. "40 for set 1, then 35, 35" is pyramid [12, 15, 15] with pyramid_weight [40, 35, 35]. 0 for a set starts it from what that set lifted last time. Not on a bodyweight exercise. [] takes them away.'),
  pyramid_rest_sec: z.array(z.number().int().min(0).max(ROUTINE_LIMITS.maxRestSec)).max(MAX_PYRAMID_SETS).optional().describe('The rest after each work set, seconds, one per pyramid target; 0 uses the exercise\'s rest_sec. "150 s before set 3" is [0, 150, 0]. [] takes them away.'),
  target_rir: effortSchema(0, TARGET_RIR_MAX).optional().describe(`How hard the work sets should feel, in reps in reserve (0 is failure, at most ${TARGET_RIR_MAX}, half steps): 2 for "~2 RIR", or a range [1, 3] for "1 to 3 in reserve". The workout shows it in the scale the user logs. Rep exercises only; [] takes it away. Not with target_rpe.`),
  target_rpe: effortSchema(6, 10).optional().describe('The same target as RPE (6 to 10, half steps): 8, or a range [7, 9]. Rep exercises only; [] takes it away. Not with target_rir.'),
  intensifier: intensifierSchema.optional(),
  note: z.string().max(ROUTINE_LIMITS.maxNote).optional().describe(`A note shown with this exercise in the workout (at most ${ROUTINE_LIMITS.maxNote} characters): cues, how to load it, a demo link, when to roll back. Give targets the fields above can hold (rest, tempo, holds, per-set reps and loads) in those fields rather than here.`),
})
// One slot changed in place (update_routine patch_exercises): the slot by position or exercise,
// and the fields to change, as an exercise takes them.
const patchExerciseSchema = exerciseSchema.extend({
  exercise: z.string().min(1).max(120).optional().describe('The slot to change, by the exercise it holds: an id from get_routine or its name. The routine must hold it once; when it holds it twice, give position.'),
  position: z.number().int().min(1).max(ROUTINE_LIMITS.maxExercises).optional().describe('The slot to change, by its 1-based place in the routine (get_routine: position). With exercise too, they must agree.'),
})
const weekdaysSchema = z.array(z.enum(WEEKDAYS)).max(7)
// The length is judged on the tidied name (routine-write.ts), which answers with a problem to
// settle; the bound here only keeps a runaway string out.
const folderSchema = z.string().max(FOLDER_MAX * 3)
// The training-max rules need a TM per lift, so a whole routine never takes them (ROUTINE_POLICIES).
const routinePolicySchema = z.enum([...ROUTINE_POLICIES, 'default']).describe('The routine\'s progression rule for its exercises (get_routine: policy): linear, greyskull, double, steady, triple, undulating, density, ladder or off. default follows the profile\'s. An exercise\'s own policy wins over it. wendler and accumulation are only an exercise\'s own policy.')
const noteSchema = z.string().max(ROUTINE_NOTE_MAX * 2)
const excludeSchema = z.boolean().describe('The app\'s "Keep out of progression" for the whole routine (a deload or rehab block): every exercise opens at exactly its stored numbers whatever the profile\'s settings, AND its sessions are kept out of progression: they move no exercise\'s next weight, here or in other routines. That is not the coach lock: to have the app open some or all exercises at the loads you write while their sessions still count, give those exercises managed_by "external".')

export const createRoutineTool = {
  name: 'create_routine',
  description: [
    'Create a routine in the user\'s openGym plan (it syncs to all their devices), e.g. "squat 5 × 5 at 100 kg, plank 3 × 60 s, Tuesdays and Fridays".',
    'Exercises are matched against the library like log_workout: when a name matches several or none, nothing is saved and `problems` lists candidates to put to the user.',
    'Each exercise starts the way picking it in the app starts it; only what you pass is set on top. For cardio, set numeric targets on that exercise, for example {exercise: "treadmill", minutes: 10, speed: 5, incline: 1}. `minutes` is 1–360 whole minutes; `incline` is 0–40 percent on incline-capable cardio. A note is text only and does not set duration. Do not set these fields on a slot already configured in distance mode; change its mode in the app first. `speed` uses top-level `speed_unit` (`kmh` or `mph`), defaulting to the profile unit. `weekdays` puts it on those days of the weekly plan, next to whatever is planned there already.',
    'Rep ranges and progression: `policy` on the routine or an exercise ("double"), and `reps_min` with `reps` for the range, e.g. {exercise: "bench press", reps_min: 8, reps: 12}, and `increment` for its own weight step. `side: true` plans it per side, with `reps` the total of both sides (8 each side is reps 16); `bodyweight: true` for a bodyweight exercise, where `weight` is the load added. Supersets: the same `superset` label on exercises next to each other. Band exercises: `bands` by the profile\'s band names, never a weight.',
    'Warm-ups: `warmups` on an exercise, e.g. [{bar: true, reps: 10}, {percent: 50, reps: 5}, {percent: 75, reps: 3}], or "auto" / "none".',
    'Tempo: `tempo` ("3-0-1-0" for a three-second lowering). Sets that differ: `pyramid` (reps per set) with `pyramid_weight` (load per set) and `pyramid_rest_sec` (rest after each set), e.g. {exercise: "hammer curl", pyramid: [12, 15, 15], pyramid_weight: [40, 35, 35]}; such an exercise is not progressed automatically. Effort: `target_rir` (2, or [1, 3]) or `target_rpe`. Drop-sets, rest-pause and clusters: `intensifier`, e.g. {type: "restpause", on: "last", extra_reps: 6} for "set 3 rest-pause". An exercise `note` holds up to 2000 characters for cues and links.',
    'An exercise the user confirms is not in the library is made as their own with create_custom (and body_part when the name does not say); the answer lists it under new_custom_exercises. A name close to one library exercise is planned as that one, so check the names in the answer.',
    '`folder` files it under that folder in Plan: when the user keeps related routines in a folder (a programme, a training block), put the new one there too, and ask when it is not clear which.',
    'Training max rules, per exercise: {exercise: "squat", policy: "wendler", training_max: 140} runs 5/3/1 (5s, 3s, 5/3/1 with the last set as many reps as possible, then a deload week); policy "accumulation" with reps_min and reps builds reps at a share of the training max, then a few heavy intensification sessions. Top set and back-off: back_off_percent (and back_off_reps). sets_to_failure: "last", "all" or set numbers.',
    '`note` is a note for the whole routine, shown at the top of its workout.',
    'The answer is the routine as get_routine reads it, dry runs included: each exercise\'s `opens_at` is what the app will really open it at today, and `overridden_by_policy` flags one the progression or history opens at other numbers than you wrote. Check those before calling a save right.',
    'Call with dry_run: true first when you interpreted anything, show the preview, and save once the user agrees.',
  ].join(' '),
  schema: {
    name: z.string().min(1).max(ROUTINE_LIMITS.maxName).describe('The routine\'s name; another routine may not have it already.'),
    folder: folderSchema.optional().describe(`The folder Plan lists it under, by name (at most ${FOLDER_MAX} characters). list_routines has the folders in use: an existing one\'s name (in any case) files it there in that folder\'s spelling, a new name starts a folder. Omit for no folder.`),
    note: noteSchema.optional().describe(`A note for the whole routine (how to run it), shown at the top of its workout. Plain text, line breaks kept, at most ${ROUTINE_NOTE_MAX} characters.`),
    exercises: z.array(exerciseSchema).min(1).max(ROUTINE_LIMITS.maxExercises).describe('The exercises in order, each set up as described above.'),
    policy: routinePolicySchema.optional(),
    exclude_from_progression: excludeSchema.optional(),
    weekdays: weekdaysSchema.optional().describe('The weekdays to plan it on.'),
    unit: z.enum(['kg', 'lb']).optional().describe('The unit weights are given in; defaults to the profile\'s.'),
    speed_unit: z.enum(['kmh', 'mph']).optional().describe('The unit cardio speed is given in; defaults to the profile speed unit.'),
    dry_run: z.boolean().optional().describe('Show the answer as it would be, without saving.'),
  },
  handler: async (p, { env = process.env, fetchImpl } = {}) => writePlan({
    env, fetchImpl, dryRun: p.dry_run === true,
    change: S => withCustomsIndexed(S, () => { const r = createRoutine(S, p); return r.problems ? r : { ...r, what: `new routine ${r.routine.id}` } }),
    view: (S, out) => planView(S, out, out.routine.id),
  }),
}

export const updateRoutineTool = {
  name: 'update_routine',
  description: [
    'Change a routine: rename it, change some of its exercises in place, replace its exercise list, append exercises, move it to another folder, or move it to other weekdays. Use routine_id from list_routines.',
    '`patch_exercises` changes some slots in place without restating the list: [{position: 3, weight: 10}] or [{exercise: "0027", managed_by: "external"}]; each names its slot by position or exercise and gives only the fields to change, and the order and every other slot stay exactly as they are. Use it for any change to one or a few exercises. Not with `exercises`.',
    '`exercises` is the whole new list in order; an exercise named again keeps everything its slot had (rest, warm-ups, progression, notes) except what you pass. For cardio, set numeric targets on the exercise itself, e.g. {exercise: "treadmill", minutes: 10, speed: 5, incline: 1}. `minutes` is 1–360 whole minutes; `incline` is 0–40 percent when supported. Notes are text only and do not set duration. Do not set these fields on a slot already configured in distance mode; change its mode in the app first. `speed` uses top-level `speed_unit` (`kmh` or `mph`), defaulting to the profile unit. `add_exercises` appends. `weekdays` is every day it should be on (it leaves the others); omit it to leave the schedule alone.',
    'Each exercise takes the same reps_min, policy, training_max (and the other training-max numbers), back_off_percent, back_off_reps, sets_to_failure, superset, bands, side, bodyweight, increment, hold_sec, tempo, pyramid, pyramid_weight, pyramid_rest_sec, target_rir, target_rpe, intensifier, warmups and create_custom as in create_routine; `policy` at the top changes the routine\'s own rule.',
    '`folder` moves it to that folder (an existing one from list_routines, or a new name) and "" takes it out of its folder; omit it to leave it where it is.',
    '`note` replaces the routine\'s own note and "" clears it; omit it to leave the note as it is.',
    '`exclude_from_progression` switches the routine\'s "Keep out of progression" on or off (its sessions then feed no progression); managed_by "external" on an exercise locks its loads to the numbers written (or the date\'s plan_day targets) while its sessions still count. An exercise\'s progression step is its own increment, else the profile\'s weight step for its kind of equipment, else the profile\'s step for every lift, else the app\'s default for the lift (get_routine: increment_effective, increment_source, increment_equipment). The profile\'s steps are set in the app (Settings → Units & language → Weight step and Weight step by equipment), not here.',
    'The answer, dry runs included, is the routine as get_routine reads it after the change, with each exercise\'s `opens_at` (what the app will really open it at today) and `overridden_by_policy`: a correct-looking save can still open at other numbers, so read those.',
    'Pass expected_revision (from get_routine) when the user confirmed a change against what they saw: if the profile moved since, nothing is saved and you get a conflict to read again.',
  ].join(' '),
  schema: {
    routine_id: z.string().min(1).describe('The routine to change, by its id from list_routines.'),
    name: z.string().min(1).max(ROUTINE_LIMITS.maxName).optional().describe('A new name; another routine may not have it already.'),
    folder: folderSchema.optional().describe(`The folder to move it to, as in create_routine (at most ${FOLDER_MAX} characters). "" takes it out of its folder. Omit to leave it where it is.`),
    note: noteSchema.optional().describe(`The routine's note, as in create_routine (at most ${ROUTINE_NOTE_MAX} characters). "" clears it. Omit to leave it as it is.`),
    exercises: z.array(exerciseSchema).min(1).max(ROUTINE_LIMITS.maxExercises).optional().describe('The whole new exercise list, in order. An exercise named again keeps everything its slot had except what you pass; one left out is taken out. Not with patch_exercises.'),
    patch_exercises: z.array(patchExerciseSchema).min(1).max(ROUTINE_LIMITS.maxExercises).optional().describe('Slots changed in place: each names one by position or exercise, with only the fields to change. Order and every other slot stay as they are. Not with exercises; it never adds, removes or moves a slot.'),
    add_exercises: z.array(exerciseSchema).min(1).max(ROUTINE_LIMITS.maxExercises).optional().describe('Exercises appended at the end, as in create_routine.'),
    policy: routinePolicySchema.optional(),
    exclude_from_progression: excludeSchema.optional(),
    weekdays: weekdaysSchema.optional().describe('Every weekday it should be on (it is taken off the others). Omit to leave the schedule alone.'),
    unit: z.enum(['kg', 'lb']).optional().describe('The unit weights are given in; defaults to the profile\'s.'),
    speed_unit: z.enum(['kmh', 'mph']).optional().describe('The unit cardio speed is given in; defaults to the profile speed unit.'),
    expected_revision: z.number().int().min(0).optional().describe('Save only over this revision (from get_routine); a conflict to read again otherwise.'),
    dry_run: z.boolean().optional().describe('Show the routine as it would be, without saving.'),
  },
  handler: async (p, { env = process.env, fetchImpl } = {}) => {
    if (p.name == null && p.exercises == null && p.patch_exercises == null && p.add_exercises == null && p.weekdays == null && p.policy == null && p.folder == null && p.note == null && p.exclude_from_progression == null) {
      return { saved: false, problems: [{ field: 'routine', problem: 'nothing to change: pass name, exercises, patch_exercises, add_exercises, policy, exclude_from_progression, folder, note or weekdays' }] }
    }
    return writePlan({
      env, fetchImpl, dryRun: p.dry_run === true, exact: p.expected_revision ?? null,
      change: S => withCustomsIndexed(S, () => { const r = updateRoutine(S, p.routine_id, p); return r.problems ? r : { ...r, what: `routine ${p.routine_id} changed` } }),
      view: (S, out) => planView(S, out, p.routine_id),
    })
  },
}

export const deleteRoutineTool = {
  name: 'delete_routine',
  description: 'Delete a routine from the plan, and from every weekday and date it was planned on. Logged workouts stay. Only after the user said yes to deleting that routine by name: pass confirm: true and expected_revision from get_routine or list_routines. If the profile changed since, nothing is deleted and you get a conflict to read again.',
  schema: {
    routine_id: z.string().min(1).describe('The routine to delete, by its id from list_routines.'),
    confirm: z.literal(true).describe('The user agreed to delete this routine.'),
    expected_revision: z.number().int().min(0).describe('The revision the user saw (get_routine or list_routines): nothing is deleted if the profile changed since.'),
    dry_run: z.boolean().optional().describe('Show the answer as it would be, without saving.'),
  },
  handler: async (p, { env = process.env, fetchImpl } = {}) => {
    if (p.confirm !== true) return { saved: false, problems: [{ field: 'confirm', problem: 'ask the user first, then pass confirm: true' }] }
    if (!Number.isInteger(p.expected_revision)) return { saved: false, problems: [{ field: 'expected_revision', problem: 'read the routine first (get_routine) and pass its revision' }] }
    return writePlan({
      env, fetchImpl, dryRun: p.dry_run === true, exact: p.expected_revision,
      change: S => { const r = removeRoutine(S, p.routine_id); return r.problems ? r : { ...r, what: `routine ${p.routine_id} deleted` } },
      view: (S, out) => ({ deleted: { id: out.routine.id, name: out.routine.name }, ...(Object.keys(out.dropped || {}).length ? { dates_cleared: Object.keys(out.dropped) } : {}) }),
    })
  },
}

const made = r => ({ ...r, what: `new exercise ${r.exercise.id}` })

export const createExerciseTool = {
  name: 'create_exercise',
  description: [
    'Add an exercise of the user\'s own to their openGym library (it syncs to their devices, and only they see it), for something the library does not have, e.g. "Tindeq 20 mm half crimp pull".',
    'Search with search_exercises first. A name the library or the user already has, a common name for one ("skull crusher") or another spelling ("push up") is refused with the id to use; a name that means several ("pull up") comes back with the candidates to ask about.',
    'A name a word or two short of library names is still made, with those in close_matches: show them in the dry run, and use one of their ids instead if it is the same exercise.',
    'body_part is needed when the name does not say it. primary_muscles and secondary_muscles are optional, as in the app; without them muscle_balance counts it from its body part. The new id works in create_routine, update_routine and log_workout at once.',
    'Call with dry_run: true first, show the user the name, and save once they agree.',
  ].join(' '),
  schema: {
    name: z.string().min(1).max(CUSTOM_NAME_MAX).describe(`The exercise's name, at most ${CUSTOM_NAME_MAX} characters.`),
    body_part: z.enum(BODY_PARTS).optional().describe('Body part, when the name does not say.'),
    equipment: z.enum(ALL_EQUIPMENT).optional().describe('What it is done with. Omit when none of these fit.'),
    description: z.string().max(1000).optional().describe('How to do it, shown on the exercise in the app.'),
    primary_muscles: z.array(z.enum(MUSCLES)).max(MUSCLES.length).optional().describe('The muscles it mainly works, as the app\'s form picks them.'),
    secondary_muscles: z.array(z.enum(MUSCLES)).max(MUSCLES.length).optional().describe('Muscles it works less.'),
    loading: z.enum(LOADING_INPUTS).optional().describe('How plates go on it, as in set_loading: per_side, single_stack, loadable_dumbbell, none, or default (what its equipment says).'),
    base_weight: z.number().min(0).max(500).optional().describe('The bar, handle or machine before any plate, in the profile\'s unit. Any weight.'),
    dry_run: z.boolean().optional().describe('Show the answer as it would be, without saving.'),
  },
  handler: async (p, { env = process.env, fetchImpl } = {}) => writePlan({
    env, fetchImpl, dryRun: p.dry_run === true,
    change: S => {
      const r = createCustomExercise(S, p)
      if (r.problems || (p.loading === undefined && p.base_weight === undefined)) return r.problems ? r : made(r)
      // Indexed first: how it loads depends on its equipment.
      const out = withCustomsIndexed(S, () => setLoading(S, r.exercise.id, { loading: p.loading, base_weight: p.base_weight }))
      return out.problems ? out : made(r)
    },
    view: (S, { exercise: c, close_matches }) => ({
      exercise: {
        id: c.id, name: c.n, body_part: c.bp, equipment: c.eq, ...(c.desc ? { description: c.desc } : {}),
        ...(c.primaries ? { primary_muscles: c.primaries, secondary_muscles: c.secondaries } : {}),
      },
      ...(close_matches ? { close_matches } : {}),
    }),
  }),
}

// What a date holds, with the routines' names, for plan_day's answer.
const dayView = (S, v) => {
  if (!v) return { follows: 'weekly_plan' }
  if (v.rest) return { rest: true }
  const name = id => (S.routines || []).find(r => r && r.id === id)?.name ?? null
  return { routine_ids: v.routine_ids, routine_names: v.routine_ids.map(name) }
}

const daySetSchema = z.looseObject({
  weight: z.number().min(0).max(2000).optional().describe('The load in `unit`: needed on a rep exercise (0 for none; on a bodyweight exercise, the load added), optional on a timed one.'),
  reps: z.number().int().min(1).max(200).optional().describe('Reps, on a rep exercise (1 to 100). On a per-side one, both sides together, split left first; or give left_reps and right_reps.'),
  left_reps: z.number().int().min(1).max(100).optional().describe('A per-side exercise (one-arm, single-leg): the left side\'s reps. With right_reps, instead of reps.'),
  right_reps: z.number().int().min(1).max(100).optional().describe('A per-side exercise: the right side\'s reps. With left_reps.'),
  left: z.looseObject({ reps: z.number().int().min(1).max(100).describe('Reps on this side.'), weight: z.number().min(0).max(2000).optional().describe('The set\'s weight, if given: a day\'s per-side set has one.') }).optional().describe('A per-side exercise in log_workout\'s shape: {reps} for the left side (weight, if given, must be the set\'s). Instead of left_reps.'),
  right: z.looseObject({ reps: z.number().int().min(1).max(100).describe('Reps on this side.'), weight: z.number().min(0).max(2000).optional().describe('The set\'s weight, if given: a day\'s per-side set has one.') }).optional().describe('The right side, as left.'),
  type: z.enum(['straight', 'restpause', 'dropset']).optional().describe('This working set\'s own Set type for the day. straight: a plain set, whatever the routine says. restpause: this set goes on in short bursts (to_total or extra_reps, burst_rest_sec). dropset: drops after it (drops, percent). Omitted: the routine\'s Set type for that position, as before. Numbers left out are the routine\'s own for that type, else to_total 3 past the set\'s reps, 15 s bursts, one drop of 20 %.'),
  to_total: z.number().int().min(2).max(200).optional().describe('type restpause: the set\'s reps in all, bursts included ("add reps to 15 total": reps 12, to_total 15 opens 12+2+1). Reps already at or over it: no bursts. Not with extra_reps.'),
  extra_reps: z.number().int().min(1).max(200).optional().describe('type restpause: the reps the bursts add after the set\'s own (15 becomes 8+4+2+1). Not with to_total.'),
  burst_rest_sec: z.number().int().min(5).max(120).optional().describe('type restpause: the rest before each burst, 5 to 120 s. (rest_sec stays the rest after the whole set.)'),
  drops: z.number().int().min(1).max(5).optional().describe('type dropset: how many drops, 1 to 5.'),
  percent: z.number().int().min(5).max(50).optional().describe('type dropset: how much lighter each drop is, 5 to 50 %.'),
  seconds: z.number().int().min(1).max(3600).optional().describe('Seconds, on a timed exercise (a hold).'),
  rest_sec: z.number().int().min(0).max(REST_MAX).optional().describe(`The rest after this set, 0 to ${REST_MAX} s (0: no timer). Omitted: the exercise's own rest.`),
  warmup: z.literal(true).optional().describe('A warm-up set: shown first, typed as a warm-up.'),
})
const dayExerciseSchema = z.looseObject({
  exercise_id: z.string().min(1).max(80).describe('The exercise, as get_routine lists it in the routine.'),
  position: z.number().int().min(1).optional().describe('Its 1-based position in the routine, to pick one of an exercise the routine holds twice. Omitted: the first.'),
  sets: z.array(daySetSchema).min(1).max(DAY_TARGET_MAX_SETS).describe(`That day's sets in order, 1 to ${DAY_TARGET_MAX_SETS}, warm-ups first, at least one working set.`),
  note: z.string().max(TARGET_NOTE_MAX).optional().describe('A note on this exercise for that day only ("strap from set 2", plate math for that load). The routine\'s own exercise note still shows.'),
})
const dayTargetSchema = z.looseObject({
  routine_id: z.string().min(1).max(80).describe('A routine the date holds (planned in this call or already).'),
  note: z.string().max(TARGET_NOTE_MAX).optional().describe('A note for that day\'s session ("Session 55", "squat 243 only if the knee check is 0-1"), shown at the top of the workout.'),
  exercises: z.array(dayExerciseSchema).max(60).optional().describe('The exercises whose numbers differ that day. The rest of the routine opens as usual.'),
})

export const planDayTool = {
  name: 'plan_day',
  description: [
    'Plan one date in the user\'s openGym plan, as the app\'s day sheet does: the routines to train that day (several are trained as one session, in the order given), a rest day, or back to the weekly plan, and optionally that day\'s own numbers. It syncs to their devices; get_week_plan reads it back as "override", with the numbers under `targets`.',
    'For a plan that runs by date rather than by weekday (a calendar, an A/B rotation, a session moved to Friday), create the routines first, then plan each date. A date can be today or up to a year ahead; a session already done is logged with log_workout, not planned.',
    'routine_ids from list_routines; [] puts the date back on the weekly plan, and so does naming just the routines its weekday already has. rest: true makes it a rest day. The answer has `before` and `after` for that date.',
    'targets: the sets (weight and reps, or seconds, a rest, warm-ups) and notes for that date only, per routine. Put one session\'s loads, plate math and session notes here, not in the routine, which stays the template for every other day; the workout opens at these sets that day and the routine and its progression are left as they are. A per-side exercise takes left_reps and right_reps per set, or log_workout\'s {weight, left: {reps}, right: {reps}}, or reps for both together; it opens per side at those numbers and its progression rule stays as it is. The routine\'s Set type shapes the day\'s sets as it shapes its own: rest-pause on the last set, a drop-set, sets to failure stay what they are, so give the set\'s own reps and let the routine\'s intensifier add the bursts. A working set can take its own type instead (type: straight, restpause with to_total or extra_reps, dropset with drops and percent). Cardio and per-side holds are not supported: the call is refused if targets name one; leave them out and they open from the routine. targets replaces every number the date had: a routine the date holds and targets does not name loses its numbers, an exercise a named routine had numbers for and targets leaves out loses them, and [] takes them all away. With merge: true, targets changes only the exercises it names (and a routine\'s day note when given) and every other number the date has stays: use it to change 3 of 8 exercises without restating the rest. Omit targets to keep what the date has. targets alone (no routine_ids) sets numbers for the routines the date already holds.',
    'The answer, dry runs included, has `opens_at`: per routine on that date, every exercise\'s opening sets as the app will build them, so check what will open, not only what you sent. `dropped_targets` lists every exercise that had numbers for that date and has none after the call (targets that did not name it, or its routine taken off the date): read it before saving, and pass merge: true or name them again if they were meant to stay.',
    'Call with dry_run: true first when you interpreted anything. Pass expected_revision (from list_routines or get_routine) to save only over the plan the user saw.',
  ].join(' '),
  schema: {
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD').describe(`The date to plan, YYYY-MM-DD: today or up to ${PLAN_DAY_AHEAD} days ahead.`),
    routine_ids: z.array(z.string().min(1).max(80)).max(20).optional().describe('The routines for that date, in order. [] for the weekly plan again. Not with rest.'),
    rest: z.literal(true).optional().describe('Make the date a rest day. Not with routine_ids or targets.'),
    targets: z.array(dayTargetSchema).max(20).optional().describe('That date\'s own numbers, one entry per routine it holds; [] takes them away. Omit to keep them.'),
    merge: z.boolean().optional().describe('With targets: true changes only the exercises targets names (each one\'s sets replaced, and a routine\'s day note when given) and keeps every other number the date has, other routines\' included. false or omitted: targets replaces all of the date\'s numbers (dropped_targets says which went).'),
    unit: z.enum(['kg', 'lb']).optional().describe('The unit targets weights are in; defaults to the profile\'s.'),
    expected_revision: z.number().int().min(0).optional().describe('Save only over this revision (from list_routines or get_routine); a conflict to read again otherwise.'),
    dry_run: z.boolean().optional().describe('Show the answer as it would be, without saving.'),
  },
  handler: async (p, { env = process.env, fetchImpl, today = todayIso() } = {}) => writePlan({
    env, fetchImpl, dryRun: p.dry_run === true, exact: p.expected_revision ?? null,
    change: (S, ctx = {}) => { const r = planDay(S, p, today, ctx.by); return r.problems ? r : { ...r, what: `plan for ${r.date}` } },
    view: (S, out) => {
      const after = dayView(S, out.after)
      const ids = out.after?.rest ? [] : out.after?.routine_ids || weekdayIds(S, out.date)
      const targets = dayTargetsView(S, out.date, ids)
      return {
        date: out.date,
        before: dayView(S, out.before),
        after,
        weekly_plan: dayView(S, { routine_ids: weekdayIds(S, out.date) }),
        ...(targets.length ? { targets } : {}),
        ...(out.targets_cleared ? { targets_removed: out.targets_cleared } : {}),
        dropped_targets: droppedTargetsView(S, out.dropped_targets),
        // What each routine will open at that date, built from the document as saved (or as it
        // would be): the day's own numbers, the Set types and progression all applied.
        opens_at: ids.map(id => (S.routines || []).find(r => r && r.id === id)).filter(Boolean)
          .map(r => ({ routine_id: r.id, routine_name: r.name, exercises: opensAtView(S, r, out.date) })),
      }
    },
  }),
}

export const ROUTINE_TOOLS = [createRoutineTool, updateRoutineTool, deleteRoutineTool, createExerciseTool, planDayTool]
