/* How an exercise is loaded: get_loading (which plates, one side at a time, for a weight) and
   set_loading (the bar, how the weight goes on, the exercise's own setups). What the app shows
   under each set and edits in Plate loading; the rules are frontend/src/lib/loading-write.ts. */
import { z } from 'zod'
import { getState } from './state.js'
import { withCustomsIndexed } from './tools.js'
import { writePlan } from './routine-tools.js'
import { resolveExercise } from '../../frontend/src/lib/log-workout.ts'
import { LOADING_EQUIPMENT, LOADING_INPUTS, loadingOf, loadingView, platesView, setEquipmentLoading, setLoading } from '../../frontend/src/lib/loading-write.ts'
import { SETUPS_MAX, SETUP_PLATES_MAX } from '../../frontend/src/lib/weight-setups.ts'

const exerciseArg = z.string().min(1).max(120).describe('The exercise, by its id (get_routine, search_exercises) or its name.')
const WEIGHTS_MAX = 20

const found = (S, ref) => {
  const hit = resolveExercise(S, ref)
  return hit.id ? hit : { problems: [{ field: 'exercise', problem: hit.problem, ...(hit.candidates ? { candidates: hit.candidates } : {}) }] }
}
const viewOf = (S, hit, weights = []) => withCustomsIndexed(S, () => ({
  exercise_id: hit.id,
  name: hit.name,
  ...loadingView(S, { id: hit.id }),
  ...(weights.length ? { weights: weights.map(w => loadingOf(S, { id: hit.id }, w) || { weight: w, text: null }) } : {}),
}))

export const getLoadingTool = {
  name: 'get_loading',
  description: [
    'How an exercise is loaded: `loading` (per_side: a bar or a two-post machine; single_stack; loadable_dumbbell: plates on both ends of each dumbbell; none: fixed dumbbells, cables, pin machines), the bar, handle or machine weight under the plates (`base_weight`) and the setups the user saved.',
    'With `weights`, also which plates go on for each: `one_side` is ONE side of the bar or of one dumbbell (all of it for single_stack), never both. `source` says whether it is the user\'s own setup ("setup") or worked out from the plates they own ("automatic", get_equipment), `own_too_few` the sizes a setup needs more of than they own, `short_by` how much of a side their plates cannot make, `plates_make` the total they do come to (the one to log), and `text` null that there is nothing to load.',
    'Weights are totals, bar included, in `unit`, the exercise\'s own.',
  ].join(' '),
  schema: {
    exercise: exerciseArg,
    weights: z.array(z.number().positive().max(5000)).max(WEIGHTS_MAX).optional().describe(`Weights to work the plates out for, as logged (the total on the bar), at most ${WEIGHTS_MAX}.`),
  },
  handler: ({ exercise, weights }) => {
    const S = getState()
    if (!S) return { message: 'No synced data yet: open openGym and sign in on a device once.' }
    const hit = found(S, exercise)
    return hit.problems ? hit : viewOf(S, hit, weights)
  },
}

export const setLoadingTool = {
  name: 'set_loading',
  description: [
    'Save how the user loads an exercise, everywhere it is used: the app then shows it under each set, in rack mode and on the watch, one side at a time.',
    '`setups` are the user\'s own ways to load it, each as plates and how many of each on ONE side (one end of one dumbbell; all of it for single_stack). A set at that total shows the setup; a weight one or two small plates above it builds on it; other weights are worked out from the plates the user owns (get_equipment). A setup may need more plates than they own: it is saved, and `own_too_few` names the sizes, so tell them.',
    '`setups` replaces the whole list ([] clears it): read get_loading first and send back the ones to keep. Weights are in the exercise\'s own unit (get_loading: unit). This changes no logged or planned weight.',
    'Any weighted lift can load plates: a plate-loaded cable or machine is per_side or single_stack. For every exercise of a kind at once, give `equipment` in place of `exercise`: its `loading` (the four barbells go together), and for a bar what it weighs (`base_weight`, any weight, e.g. 33). An exercise\'s own loading and bar still win.',
    'Call with dry_run: true first, show the user the totals it comes to, and save once they agree.',
  ].join(' '),
  schema: {
    exercise: exerciseArg.optional(),
    equipment: z.enum(LOADING_EQUIPMENT).optional().describe('A kind of equipment in place of one exercise: applies to every exercise done with it.'),
    loading: z.enum(LOADING_INPUTS).optional().describe('How the weight goes on. per_side: plates split over two sides (also a machine with two pegs). single_stack: one peg or belt. loadable_dumbbell: plates on both ends of a handle. none: nothing to load. default: what its equipment says.'),
    base_weight: z.number().min(0).max(500).nullable().optional().describe('The weight before any plate: the bar, the empty handle of one dumbbell, a sled or machine arm. 0 on a bar exercise means no bar (a counterbalanced Smith machine). null goes back to the default.'),
    setups: z.array(z.looseObject({
      plates: z.array(z.looseObject({
        weight: z.number().positive().describe('The weight of one plate.'),
        count: z.number().int().min(1).max(SETUP_PLATES_MAX).optional().describe('How many of it go on that one side (default 1).'),
      })).min(1).max(SETUP_PLATES_MAX).describe('The plates on ONE side: 2 × 45 and a 10 is [{weight: 45, count: 2}, {weight: 10}].'),
    })).max(SETUPS_MAX).optional().describe(`Every setup the exercise keeps, at most ${SETUPS_MAX}, one per total. Replaces the list; [] clears it; omit to leave it.`),
    dry_run: z.boolean().optional().describe('Show the answer as it would be, without saving.'),
  },
  handler: async (p, { env = process.env, fetchImpl } = {}) => writePlan({
    env, fetchImpl, dryRun: p.dry_run === true,
    change: S => withCustomsIndexed(S, () => {
      if (!p.exercise === !p.equipment) return { problems: [{ field: 'exercise', problem: 'give either exercise or equipment' }] }
      if (p.equipment) {
        const out = setEquipmentLoading(S, p.equipment, p)
        return out.problems ? out : { what: `loading of ${p.equipment}` }
      }
      const hit = found(S, p.exercise)
      if (hit.problems) return hit
      const out = setLoading(S, hit.id, p)
      return out.problems ? out : { hit, what: `loading of ${hit.id}` }
    }),
    view: (S, { hit }) => {
      if (hit) return viewOf(S, hit)
      const { bars, loading_by_equipment, unit } = platesView(S)
      return { equipment: p.equipment, loading: loading_by_equipment[p.equipment] ?? 'default', unit, ...(p.equipment in bars ? { base_weight: bars[p.equipment] } : {}) }
    },
  }),
}

export const LOADING_TOOLS = [getLoadingTool, setLoadingTool]
