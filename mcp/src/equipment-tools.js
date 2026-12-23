/* Settings, Equipment: get_equipment reads the page, set_equipment changes what is owned at the gym
   in use, set_gym the gyms themselves. How equipment is loaded and what bars weigh is set_loading
   (loading-tools.js); the rules are frontend/src/lib/equipment-write.ts, shared with the app. */
import { z } from 'zod'
import { getState } from './state.js'
import { withCustomsIndexed } from './tools.js'
import { writePlan } from './routine-tools.js'
import { resolveExercise } from '../../frontend/src/lib/log-workout.ts'
import { PAIRS_MAX } from '../../frontend/src/lib/loading-write.ts'
import {
  BAND_LEVEL_MAX, BAND_NAME_MAX, BENCH_KINDS, GYM_EQUIPMENT, GYM_NAME_MAX, KIND_IDS, KIT_MAX, MAX_BANDS, WEIGHTS_LIST_MAX,
  equipmentView, setEquipment, setGym,
} from '../../frontend/src/lib/equipment-write.ts'

const unitArg = z.enum(['kg', 'lb']).optional().describe('The unit of plates, dumbbells and band resistance. Plates and dumbbells have a list per unit, never converted. Defaults to the profile\'s unit.')
const dryRun = z.boolean().optional().describe('Show the answer as it would be, without saving.')
const view = (S, unit) => withCustomsIndexed(S, () => equipmentView(S, unit))

export const getEquipmentTool = {
  name: 'get_equipment',
  description: [
    'What the user trains with, as in Settings, Equipment. For the gym in use (`gym`, when several are set up): `plates` in PAIRS of each size (one pair is one plate a side on a bar; `source` "standard" means they never counted theirs and a full rack is assumed), `bars` (what each kind weighs) and `loading_by_equipment` (both changed with set_loading), `dumbbells` (the weights of ONE dumbbell, "any" when not listed, "none" when they own none) and `stacks` (the weights a machine\'s pin selects, per exercise).',
    'For the whole profile: `bench`, `bands`, the `gyms` with their `equipment`, `machines` and own `kit`, and `filter_by_equipment` (whether the active gym hides what it has no equipment for).',
    'Read it before proposing weights or exercises for a home gym.',
  ].join(' '),
  schema: { unit: unitArg },
  handler: ({ unit }) => {
    const S = getState()
    return S ? view(S, unit) : { message: 'No synced data yet: open openGym and sign in on a device once.' }
  },
}

export const setEquipmentTool = {
  name: 'set_equipment',
  description: [
    'Save what the user owns: plate quantities, dumbbells, a machine\'s weight stack, the bench, resistance bands. The app then loads, steps and rounds weights to it. A field left out stays as it is.',
    'Each list replaces the one before: read get_equipment first and send back everything they still own. Plates are counted in PAIRS, not plates: four 45s are 2 pairs.',
    'With several gyms, plates, dumbbells and stacks are those of the gym in use (get_equipment: gym); switch with set_gym first to change another\'s. What a bar weighs, and which equipment takes plates, is set_loading with `equipment`.',
    'Logged and planned weights are not changed. Call with dry_run: true first, and save once the user agrees.',
  ].join(' '),
  schema: {
    unit: unitArg,
    plates: z.array(z.looseObject({
      weight: z.number().positive().describe('The weight of one plate, in steps of 0.25, under 100.'),
      pairs: z.number().int().min(0).max(PAIRS_MAX).describe('How many pairs of it.'),
    })).max(40).optional().describe('Every plate size owned; [] means none. Not with standard_plates.'),
    standard_plates: z.literal(true).optional().describe('Go back to the standard set (a full rack) in place of a list.'),
    dumbbells: z.union([z.array(z.number().positive()).max(WEIGHTS_LIST_MAX), z.enum(['any', 'none'])]).optional()
      .describe('The weights of the fixed dumbbells owned, each the weight of ONE dumbbell. "any": no list, every weight is there. "none": they own none, and dumbbell exercises are hidden.'),
    bench: z.enum(BENCH_KINDS).optional().describe('adjustable: flat, incline and decline. flat: no incline or decline work. none: no bench work. While the active gym filters, this is that gym\'s bench.'),
    bands: z.array(z.looseObject({
      id: z.string().max(40).optional().describe('The band\'s id from get_equipment, to keep it as the one logged sets name (needed to rename it). Without one, a band of the same name is kept.'),
      name: z.string().min(1).max(BAND_NAME_MAX).describe('What the user calls it, e.g. "Red".'),
      color: z.string().regex(/^#[0-9a-f]{6}$/i).optional().describe('Its colour, as #rrggbb.'),
      level: z.string().max(BAND_LEVEL_MAX).optional().describe('The strength printed on it, e.g. "Heavy".'),
      resistance: z.number().positive().optional().describe('Its resistance in `unit`, when known.'),
    })).max(MAX_BANDS).optional().describe(`Every resistance band, lightest first, at most ${MAX_BANDS}; [] for none.`),
    stack: z.looseObject({
      exercise: z.string().min(1).max(120).describe('The machine or cable exercise, by its id or name.'),
      weights: z.array(z.number().positive()).max(WEIGHTS_LIST_MAX).describe('Every weight its pin selects, in the exercise\'s own unit (get_loading: unit). [] goes back to no list.'),
    }).optional().describe('One machine\'s weight stack.'),
    filter_by_equipment: z.boolean().optional().describe('Whether the active gym\'s equipment filters the exercise library and flags routine exercises it has no equipment for. Needs a gym.'),
    dry_run: dryRun,
  },
  handler: async (p, { env = process.env, fetchImpl } = {}) => writePlan({
    env, fetchImpl, dryRun: p.dry_run === true,
    change: S => withCustomsIndexed(S, () => {
      let stack = p.stack
      if (stack) {
        const hit = resolveExercise(S, stack.exercise)
        if (!hit.id) return { problems: [{ field: 'stack.exercise', problem: hit.problem, ...(hit.candidates ? { candidates: hit.candidates } : {}) }] }
        stack = { ...stack, exercise: hit.id }
      }
      const out = setEquipment(S, { ...p, stack })
      return out.problems ? out : { what: 'equipment' }
    }),
    view: S => view(S, p.unit),
  }),
}

export const setGymTool = {
  name: 'set_gym',
  description: [
    'Add, change, switch to or delete a gym (an equipment profile: "Home", "Work gym"). Each keeps its own plates, dumbbells, bars and stacks; a new one starts with those in use now.',
    'With `gym` it changes that one, without it adds one (`name` and `equipment` needed; the first gym becomes the active one). `active: true` switches to it: its lists come into use everywhere in the app. A field left out stays as it is; `equipment`, `machines` and `kit` each replace the whole list.',
    'Call with dry_run: true first. `delete: true` removes the gym and its lists for good: only after the user\'s explicit yes.',
  ].join(' '),
  schema: {
    gym: z.string().min(1).max(GYM_NAME_MAX).optional().describe('The gym to change, by its id or name (get_equipment: gyms). Omit to add a new one.'),
    name: z.string().min(1).max(GYM_NAME_MAX).optional().describe('Its name, or its new name.'),
    equipment: z.array(z.enum(GYM_EQUIPMENT)).optional().describe('Everything it has, machines apart. Body weight is always there; a bench or pull-up bar has to be listed.'),
    machines: z.array(z.enum(KIND_IDS)).optional().describe('The machines it has; [] for none.'),
    kit: z.array(z.string().min(1).max(30)).max(KIT_MAX).optional().describe('Things the lists have no word for ("Sandbag"), which the user\'s own exercises can need.'),
    active: z.literal(true).optional().describe('Make it the gym in use.'),
    delete: z.literal(true).optional().describe('Remove it with its lists. Takes only `gym` beside it.'),
    dry_run: dryRun,
  },
  handler: async (p, { env = process.env, fetchImpl } = {}) => writePlan({
    env, fetchImpl, dryRun: p.dry_run === true,
    change: S => { const out = setGym(S, p); return out.problems ? out : { ...out, what: 'gyms' } },
    view: (S, { id, gym }) => ({ ...(id ? { gym_id: id, gym } : { deleted: gym }), equipment: view(S) }),
  }),
}

export const EQUIPMENT_TOOLS = [getEquipmentTool, setEquipmentTool, setGymTool]
