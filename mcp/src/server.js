/* The tools as one MCP server, for either transport: stdio (index.js) and Streamable HTTP
   (http.js). With a scoped token's `scopes`, only the tools it can use are listed: a token that
   may only see workouts gets no plan tools and no write tools. The api checks every read and
   write again on its side (api/tokens.js); this list is so a client does not offer what would
   only be refused. */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { ignoredFields, withIgnored, splitIgnored, unknownFieldsError } from './ignored-fields.js'
import { TOOLS } from './tools.js'
import { WRITE_TOOLS } from './write-tools.js'
import { ROUTINE_TOOLS } from './routine-tools.js'
import { BODYWEIGHT_TOOLS } from './bodyweight-tools.js'
import { WORKOUT_TOOLS } from './workout-tools.js'
import { LOADING_TOOLS } from './loading-tools.js'
import { EQUIPMENT_TOOLS } from './equipment-tools.js'

export const VERSION = '0.2.0'
export const ALL_TOOLS = [...TOOLS, ...WRITE_TOOLS, ...WORKOUT_TOOLS, ...ROUTINE_TOOLS, ...LOADING_TOOLS, ...EQUIPMENT_TOOLS, ...BODYWEIGHT_TOOLS]

// What each tool needs of a scoped token: [category, level] (api/tokens.js TOKEN_CATEGORIES).
export const TOOL_NEEDS = {
  list_routines: ['plans', 'view'], get_routine: ['plans', 'view'], preview_session: ['plans', 'view'],
  get_week_plan: ['plans', 'view'], get_programme: ['plans', 'view'],
  list_workouts: ['workouts', 'view'], get_workout: ['workouts', 'view'], estimate_1rm: ['workouts', 'view'],
  muscle_balance: ['workouts', 'view'], get_bodyweight: ['bodyweight', 'view'],
  get_measurements: ['measurements', 'view'],
  // The library is not the user's data: any token that may see workouts or plans gets it.
  search_exercises: [['workouts', 'view'], ['plans', 'view']],
  // The starred shortlist is picked from the library, for planning and logging alike.
  list_favourites: [['workouts', 'view'], ['plans', 'view']],
  log_workout: ['workouts', 'apply'],
  // Correcting the history is changing workouts, like logging one.
  update_workout: ['workouts', 'apply'], delete_workout: ['workouts', 'apply'],
  create_routine: ['plans', 'apply'], update_routine: ['plans', 'apply'], delete_routine: ['plans', 'apply'],
  // One of the user's own exercises, for the plans an assistant builds (the api files customEx under
  // Workouts and Plans alike; this tool asks for Plans, where making exercises belongs).
  create_exercise: ['plans', 'apply'],
  log_bodyweight: ['bodyweight', 'apply'],
  plan_day: ['plans', 'apply'],
  // How an exercise is loaded is filed under Plans (api/tokens.js: loadKind, barWeights, weightSetups, plates).
  get_loading: ['plans', 'view'], set_loading: ['plans', 'apply'],
  // Any token may read the equipment (a setting); this tool answers with it under Plans, where it is changed.
  get_equipment: ['plans', 'view'], set_equipment: ['plans', 'apply'], set_gym: ['plans', 'apply'],
}
const RANK = { off: 0, view: 1, apply: 2 }
const WRITES = new Set(['log_workout', 'update_workout', 'delete_workout', 'create_routine', 'update_routine', 'delete_routine', 'create_exercise', 'log_bodyweight', 'plan_day', 'set_loading', 'set_equipment', 'set_gym'])

/* What a client shows for each tool (MCP `title`), beside the name it keys the tool by. */
export const TOOL_TITLES = {
  list_routines: 'List routines', get_routine: 'Get a routine', preview_session: 'Preview a session',
  get_week_plan: 'Get the training plan', list_workouts: 'List workouts', get_workout: 'Get a workout',
  get_bodyweight: 'Get body weight', get_measurements: 'Get body measurements', estimate_1rm: 'Estimate 1RM',
  muscle_balance: 'Muscle balance', get_programme: 'Get programmes', search_exercises: 'Search exercises',
  list_favourites: 'List favourite exercises', log_workout: 'Log a workout', update_workout: 'Correct a workout',
  delete_workout: 'Delete a workout', create_routine: 'Create a routine',
  update_routine: 'Update a routine', delete_routine: 'Delete a routine', create_exercise: 'Create an exercise',
  log_bodyweight: 'Log body weight', plan_day: 'Plan a date',
  get_loading: 'Get an exercise’s loading', set_loading: 'Set an exercise’s loading',
  get_equipment: 'Get the equipment', set_equipment: 'Set the equipment owned', set_gym: 'Add or change a gym',
}

/* MCP tool annotations: hints for a client deciding what to confirm, never a security boundary
   (the api checks every write). Every tool talks only to the user's own openGym (openWorldHint
   false). A write is destructive when it can take away or overwrite what the user had (a routine's
   exercises, a date's plan, a reading at the same time); idempotent when the same call again
   changes nothing more (log_workout refuses a duplicate, update_routine, update_workout and plan_day
   set the same values, create_exercise refuses a name it has, a workout deleted is gone).
   create_routine makes another routine each time. */
const WRITE_HINTS = {
  log_workout: { destructiveHint: false, idempotentHint: true },
  update_workout: { destructiveHint: true, idempotentHint: true },
  delete_workout: { destructiveHint: true, idempotentHint: true },
  create_routine: { destructiveHint: false, idempotentHint: false },
  update_routine: { destructiveHint: true, idempotentHint: true },
  delete_routine: { destructiveHint: true, idempotentHint: true },
  create_exercise: { destructiveHint: false, idempotentHint: true },
  log_bodyweight: { destructiveHint: true, idempotentHint: true },
  plan_day: { destructiveHint: true, idempotentHint: true },
  set_loading: { destructiveHint: true, idempotentHint: true },
  set_equipment: { destructiveHint: true, idempotentHint: true },
  set_gym: { destructiveHint: true, idempotentHint: true },
}
export function annotationsOf(name) {
  const title = TOOL_TITLES[name]
  return WRITES.has(name)
    ? { title, readOnlyHint: false, ...WRITE_HINTS[name], openWorldHint: false }
    : { title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
}

/* The most text one answer carries, about 25,000 tokens: what clients such as Claude Code accept
   from a tool before they cut it. A longer answer is refused with what to narrow, instead of
   arriving cut off as JSON that no longer parses. */
export const CHARACTER_LIMIT = 100_000
const NARROW = {
  list_workouts: 'pass a smaller limit, or from/to, and page with offset',
  get_bodyweight: 'pass from/to for a shorter window',
  get_measurements: 'pass from/to or fields',
  estimate_1rm: 'pass exercise_id for one exercise',
  search_exercises: 'pass a smaller limit or a filter',
  get_week_plan: 'pass fewer days',
}

/** Whether a token holding `scopes` can use tool `name`. No scopes (the data folder, a paired
 *  session): every tool. A tool not in TOOL_NEEDS is never offered to a scoped token. */
export function toolAllowed(name, scopes) {
  if (!scopes) return true
  const need = TOOL_NEEDS[name]
  if (!need) return false
  const alternatives = Array.isArray(need[0]) ? need : [need]
  return alternatives.some(([cat, lv]) => (RANK[scopes[cat]] || 0) >= RANK[lv])
}

/* What the assistant reads once when it connects (MCP `instructions`): how the tools fit together,
   so Claude, ChatGPT or Gemini plan with the library's ids and ask before they write. */
export const INSTRUCTIONS = [
  'openGym is the user\'s own gym tracker: their routines, weekly plan, logged workouts and body weight.',
  'Read before you advise: list_routines and get_week_plan for the plan, list_workouts and estimate_1rm for how training went, muscle_balance for what is under- or over-trained, list_favourites for the exercises the user starred, get_bodyweight and get_measurements for the body.',
  'To build or change a plan, find each exercise with search_exercises and pass its id, then call create_routine or update_routine with dry_run: true, show the user the preview and save only after they agree.',
  'An exercise the library lacks is added as the user\'s own with create_exercise (or create_custom on a routine\'s exercise), once they confirm the name.',
  'For cardio routine targets, put `minutes`, `speed`, and optional `incline` on the exercise object; use `speed_unit` for kmh or mph. A note does not set a numeric duration. Do not apply these fields to slots already in distance mode; change the mode in the app first.',
  'Routines can sit in folders in Plan (a programme, a training block): list_routines has the folders in use and each routine\'s own, and `folder` on create_routine or update_routine files one. Put a new routine beside the ones it belongs with, and ask when it is not clear which folder. A folder named Archive (or that word in the user\'s language) is for routines no longer in use: it stays folded and its routines are left off the watch, so file nothing there the user still trains with.',
  'A plan kept by date (a calendar, an A/B rotation) is routines plus plan_day for each date; get_week_plan with from and days reads a block of dates back. Targets the app holds go in their fields (rest_sec, tempo, hold_sec, pyramid with pyramid_weight and pyramid_rest_sec for sets that differ, reps_min for a range); the exercise note is for cues and links.',
  'How to load a weight (which plates, one side at a time) is get_loading, and `loading_text` on each opening set of get_routine and preview_session; the user\'s own setup for an exercise is saved with set_loading. Without a setup the plates come from what they own.',
  'What the user trains with (plate quantities, dumbbells, machine stacks, bench, bands, gyms) is get_equipment, changed with set_equipment and set_gym.',
  'To log a session the user describes, use log_workout (dry_run first if you had to guess anything), with routine_id when it was a routine\'s session; a weigh-in, log_bodyweight. To correct or delete a logged workout, update_workout or delete_workout, dry_run first.',
  'Weights are in the profile\'s unit (kg or lb) unless you say otherwise. Deleting needs the user\'s explicit yes.',
  'To change one or a few exercises of a routine, use update_routine patch_exercises (by position or exercise) rather than restating the whole list. To change some of a date\'s numbers, plan_day with merge: true; without it, targets replaces the date\'s numbers and dropped_targets names what went.',
  'A field a tool does not take is refused (EUNKNOWNFIELD, naming it) and nothing is done: check the tool\'s parameters rather than guessing a name.',
  'A tool that is missing was not granted: the user picks what you may see and change when they connect openGym.',
].join(' ')

/** A McpServer with the tools `scopes` allow. `around(fn)` runs each call (the HTTP server puts
 *  the request's profile around it). */
export function buildServer({ scopes = null, around = fn => fn() } = {}) {
  // `name` is the id clients key tools by (mcp__opengym__…); `title` is what a client shows.
  const server = new McpServer({ name: 'opengym', title: 'openGym', version: VERSION, websiteUrl: 'https://opengym.ch' }, { instructions: INSTRUCTIONS })
  for (const t of ALL_TOOLS) {
    if (!toolAllowed(t.name, scopes)) continue
    const run = async params => {
      try {
        // Every tool keeps the keys it does not know (loose objects) only to say them (#1613). One
        // nothing knows refuses the call before it runs (a write applies nothing, a read filters by
        // nothing it was not asked); one a read answers with (get_routine's `position`, handed back)
        // is named under ignored_fields beside the answer.
        const { readBack, unknown } = splitIgnored(ignoredFields(t.schema, params || {}))
        if (unknown.length) throw unknownFieldsError(t.name, unknown)
        const result = withIgnored(await around(() => t.handler(params || {})), readBack)
        const text = JSON.stringify(result, null, 2)
        if (text.length > CHARACTER_LIMIT) {
          return { isError: true, content: [{ type: 'text', text: `ETOOLARGE: the answer is ${text.length} characters, more than the ${CHARACTER_LIMIT} one answer carries. Ask for less: ${NARROW[t.name] || 'narrow the request'}.` }] }
        }
        // structuredContent is the same answer as an object, for clients that read it directly.
        return { content: [{ type: 'text', text }], ...(result && typeof result === 'object' && !Array.isArray(result) ? { structuredContent: result } : {}) }
      } catch (err) {
        return { isError: true, content: [{ type: 'text', text: `${err.code || 'ERROR'}: ${err.message}` }] }
      }
    }
    const { title, ...annotations } = annotationsOf(t.name)
    server.registerTool(t.name, { title, description: t.description, inputSchema: z.looseObject(t.schema), annotations: { title, ...annotations } }, run)
  }
  return server
}
