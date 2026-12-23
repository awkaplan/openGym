/* The fields a tool was given and does not know (#1613).

   The tools' schemas used to be plain zod objects, which drop a key they do not know without a
   word: `per_side: true` or a typo like `rep_min` came back as `saved: true` with nothing applied,
   and the assistant told the user it was done. The objects are now loose (they keep the key), and
   this names every such key by its path.

   A key nobody's tool knows is refused (server.js): the call does nothing, a dry run included, and
   the error names each one, so a client cannot take a feature that does not exist for one that
   does. The one exception is a key the read tools themselves answer with (READ_BACK): a client
   that reads a routine with get_routine and hands slots back to update_routine as they came
   (`position`, `summary`, `opens_at`) meant nothing by them, and that call kept working; those are
   still named, as `ignored_fields` next to whatever was done. */

// zod v4: the schema under optional(), nullable(), default() and friends.
function unwrap(s) {
  let cur = s
  for (let i = 0; i < 10 && cur?._zod?.def; i++) {
    const d = cur._zod.def
    if (d.innerType) cur = d.innerType
    else if (d.type === 'pipe' && d.in) cur = d.in
    else break
  }
  return cur
}

const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v)

/**
 * The paths of every key in `value` that `schema` (a zod object, or a raw shape) does not name,
 * e.g. ['exercises[0].per_side']. Lists and unions are walked; anything else has no keys.
 */
export function ignoredFields(schema, value, path = '') {
  const s = unwrap(schema)
  const def = s?._zod?.def
  const out = []
  if (!def) {
    // A raw shape ({ name: z.string(), ... }), as the tools declare their parameters.
    if (isPlain(schema) && isPlain(value)) return ignoredInShape(schema, value, path)
    return out
  }
  if (def.type === 'object' && isPlain(value)) return ignoredInShape(def.shape, value, path)
  if (def.type === 'array' && Array.isArray(value)) {
    value.forEach((v, i) => out.push(...ignoredFields(def.element, v, `${path}[${i}]`)))
    return out
  }
  if (def.type === 'union') {
    const want = Array.isArray(value) ? 'array' : isPlain(value) ? 'object' : null
    const option = want && def.options.find(o => unwrap(o)?._zod?.def?.type === want)
    return option ? ignoredFields(option, value, path) : out
  }
  return out
}

function ignoredInShape(shape, value, path) {
  const out = []
  for (const [k, v] of Object.entries(value)) {
    const at = path ? `${path}.${k}` : k
    if (!Object.hasOwn(shape, k)) out.push(at)
    else out.push(...ignoredFields(shape[k], v, at))
  }
  return out
}

/** The answer with `ignored_fields` and a line saying what they mean, when there are any. */
export function withIgnored(result, ignored) {
  if (!ignored.length || !isPlain(result)) return result
  return {
    ...result,
    ignored_fields: ignored,
    ignored_note: 'These are fields a read answers with (get_routine, get_workout...), which set nothing here, so they were left as they are; everything else was handled as the answer says. A field openGym does not know at all is refused instead.',
  }
}

/* Keys the read tools answer with (get_routine, get_workout, get_week_plan, preview_session,
   list_routines, list_workouts) that set nothing on a write: handed back, they are reported as
   ignored_fields, not refused. Only names that cannot mean a number to set: `sec`, `min`, `w`, `r`
   or `type` sent to a tool that does not take them is someone asking for something, so refused. */
export const READ_BACK = new Set([
  'id', 'name', 'position', 'mode', 'summary', 'label', 'body_part', 'emoji', 'routine_emoji', 'revision',
  'opens_at', 'opens_on', 'opens_changed', 'opens_reason', 'overridden_by_policy', 'overridden_by_policy_count',
  'set_for_this_day', 'set_for_this_day_count', 'policy_name', 'policy_override', 'superset_group', 'reps_per_side',
  'increment_effective', 'increment_unit', 'increment_source', 'increment_equipment', 'deload_factor',
  'prescription', 'prescription_applied', 'planned', 'changed', 'differs_from_plan', 'reason', 'why',
  'weight_source', 'weight_source_text', 'reps_source', 'reps_source_text', 'opening_sets', 'burst_reps', 'row_reps',
  'routine_name', 'routine_names', 'routine_match', 'likely_routine_id', 'planned_by', 'set_by',
  'loading_text',
  'sets_done', 'sets_planned', 'volume', 'prs', 'done', 'at', 'hr', 'duration', 'started_at', 'finished_at',
])

// The key a path ends in: 'targets[0].exercises[1].sets[2].type' → 'type'.
const lastKey = path => path.replace(/\[\d+\]/g, '').split('.').pop()

/** Paths from ignoredFields, split into those a read answers with (`readBack`) and the rest (`unknown`). */
export function splitIgnored(paths) {
  const readBack = [], unknown = []
  for (const p of paths) (READ_BACK.has(lastKey(p)) ? readBack : unknown).push(p)
  return { readBack, unknown }
}

/** The error for fields nothing knows: the call did nothing. */
export function unknownFieldsError(name, unknown) {
  return Object.assign(new Error(`${name} does not know ${unknown.length === 1 ? 'this field' : 'these fields'}: ${unknown.join(', ')}. Nothing was done (no dry run either). Check the tool's parameters for the right name, or leave ${unknown.length === 1 ? 'it' : 'them'} out: openGym has no such setting there.`), { code: 'EUNKNOWNFIELD', fields: unknown })
}
