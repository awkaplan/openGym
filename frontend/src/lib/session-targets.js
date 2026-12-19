// Session targets (#972, idea by soshiforehead-spec): the exact rows for ONE scheduled workout,
// written by a coach or an outside planner into the synced profile, while the routine and its
// progression stay exactly as they are.
//
//   S.sessionTargets = {
//     [id]: {
//       rid: 'routine id', d: 'YYYY-MM-DD',          // which routine, on which local day
//       unit: 'kg' | 'lb',                            // what the weights below are in (required)
//       by?: 'Coach Ana',                             // who set it, shown on the workout
//       ex: [{ id: 'exercise id', slot?: 0,           // slot: its position in the routine, for
//              rows: [{ w, r } | { w?, sec }          //   an exercise the routine holds twice
//                     + { rest?: seconds, warmup?: true }] }],
//                                                     // per side: { w, L, R }, each side's reps
//                                                     //   (r, their sum, may be given instead)
//                                                     // type?: a working row's own Set type,
//                                                     //   'straight', 'restpause' (total: reps in
//                                                     //   all, or extra: reps the bursts add;
//                                                     //   burstRest: seconds) or 'dropset' (drops,
//                                                     //   pct); none: the routine's Set type
//       note?: 'Session 55, heavy day',               // the day's note, shown on the workout
//       ...                                           // ex[].note: one exercise's note that day
//       used?: 'workout id',                          // set when a workout with it is finished
//       _ts,                                          // edit time (a stamped map, synced per id)
//     }
//   }
//
// When that routine is started on that day (lib/session-start.js buildSessionEntries, so the
// phone, the watch's ready list and a past workout logged for that day all build the same), each
// exercise the target names opens at its rows instead of the prescription: the warm-ups first,
// typed as warm-ups, then the working rows, each with its own rest when it has one. Everything
// else about the entry is what the routine built, its target and plan included, so finishing it
// feeds the progression from what was actually lifted, held against the routine's own band.
// Nothing about the routine is written. A sync that brings a target later never touches a
// workout already running: targets are only read when a session is built.
//
// A target is used once (`used`, stamped when the workout is saved), so doing the routine twice
// that day gives the second session the plan's own rows. A target that does not fit is refused
// whole, never half applied: an exercise the routine does not have, a unit that is not kg or lb,
// a mode the rows cannot express (cardio, a per-side hold), a row without its numbers. The start
// of the workout says so (refusalsFor), and the routine builds as it always does. A target for
// another day does nothing at all.
//
// A per-side rep exercise takes each side's reps (L and R, "8 left, 7 right"), or the total of
// both split as the app splits it. The routine's Set type (a drop-set, rest-pause on the last set,
// sets to failure) shapes the day's working rows as it shapes the routine's own: "set 3 rest-pause"
// stays a rest-pause set when the day sets the numbers. A one-long-set rest-pause starts from the
// day's first working row. A working row may say its own type instead (`type`): 'straight' keeps
// it a plain set, 'restpause' and 'dropset' make that one row one, with the numbers it gives or
// else the routine's own for that type. Rows without one keep the routine's Set type; when the
// routine trains rest-pause as one long set and the day types its rows, the untyped ones are plain.
import { convertExact, EXACT_STORE } from './units.js'
import { cleanRoutineNote, ROUTINE_NOTE_MAX } from './routine-note.ts'

// The longest rest a row may ask for: lib/duration.js REST_MAX (that file pulls in the locales,
// this one is read while a session is built; session-targets.test.js holds the two together).
export const REST_MAX = 15 * 60
const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v)
const ISO = /^\d{4}-\d{2}-\d{2}$/
export const TARGET_MAX_ROWS = 20
const MAX_W = 2000
const BY_MAX = 40
// A day's note and an exercise's note that day: plain text, cleaned and capped like a routine's.
export const TARGET_NOTE_MAX = ROUTINE_NOTE_MAX
export const targetNote = v => cleanRoutineNote(v)

/** The targets for routine `rid` on day `d` not used yet, newest first, with their ids. */
export function targetsFor(S, rid, d) {
  const all = isMap(S?.sessionTargets) ? S.sessionTargets : {}
  return Object.entries(all)
    .filter(([, x]) => isMap(x) && x.rid === rid && x.d === d && !x.used && !x.off)
    .map(([id, x]) => ({ ...x, id }))
    .sort((a, b) => (b._ts || 0) - (a._ts || 0))
}

const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi
/** The Set types a day's working row may name, and the limits of their numbers (as a routine's). */
export const ROW_TYPES = ['straight', 'restpause', 'dropset']
export const ROW_TYPE_LIMITS = { total: [2, 200], extra: [1, 200], burstRest: [5, 120], drops: [1, 5], pct: [5, 50] }
const typeProblem = (r, mode) => {
  if (r.type == null) {
    const stray = ['total', 'extra', 'burstRest', 'drops', 'pct'].find(k => r[k] != null)
    return stray ? `gives ${stray} without a type` : ''
  }
  if (!ROW_TYPES.includes(r.type)) return `has a type that is not ${ROW_TYPES.join(', ')}`
  if (r.warmup === true) return 'is a warm-up, which has no Set type'
  if (mode !== 'reps') return 'has a Set type, which only a rep exercise has'
  const L = ROW_TYPE_LIMITS
  const own = r.type === 'restpause' ? ['total', 'extra', 'burstRest'] : r.type === 'dropset' ? ['drops', 'pct'] : []
  const stray = ['total', 'extra', 'burstRest', 'drops', 'pct'].find(k => r[k] != null && !own.includes(k))
  if (stray) return `gives ${stray}, which a ${r.type} set does not take`
  if (r.total != null && r.extra != null) return 'gives total (reps in all) and extra (reps the bursts add): one or the other'
  for (const k of own) if (r[k] != null && !intIn(r[k], L[k][0], L[k][1])) return `has ${k} that is not a whole number from ${L[k][0]} to ${L[k][1]}`
  return ''
}
const numIn = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi

/**
 * Checks a target against the routine it is for and the profile. `{ ok: true, slots }` with the
 * rows per routine position, or `{ ok: false, errors }` in plain words. `modeOf(cfg)` and
 * `isPerSide(cfg)` come from the caller (lib/history.js), so this file stays free of them.
 */
export function checkTarget(target, routine, { modeOf, isPerSide }) {
  const errors = []
  if (!isMap(target)) return { ok: false, errors: ['not a target'] }
  if (!routine || target.rid !== routine.id) errors.push('it is for another routine')
  if (typeof target.d !== 'string' || !ISO.test(target.d)) errors.push('its day is not a date (YYYY-MM-DD)')
  if (target.unit !== 'kg' && target.unit !== 'lb') errors.push('it does not say whether its weights are kg or lb')
  if (target.note != null && typeof target.note !== 'string') errors.push('its note is not text')
  const list = Array.isArray(target.ex) ? target.ex : []
  // A note alone is a plan for the day too ("check the knee before squats"): it sets no rows.
  if (!list.length && !targetNote(target.note)) errors.push('it names no exercises and has no note')
  const slots = new Map()
  const exs = routine?.ex || []
  list.forEach((t, k) => {
    const where = `exercise ${k + 1}`
    if (!isMap(t) || typeof t.id !== 'string') { errors.push(`${where} has no id`); return }
    const at = t.slot != null
      ? (intIn(t.slot, 0, exs.length - 1) && exs[t.slot]?.id === t.id ? t.slot : -1)
      : exs.findIndex(e => e && e.id === t.id)
    if (at < 0) { errors.push(`${t.id} is not in this routine${t.slot != null ? ' at that place' : ''}`); return }
    if (slots.has(at)) { errors.push(`${t.id} is named twice`); return }
    if (t.note != null && typeof t.note !== 'string') { errors.push(`${t.id} has a note that is not text`); return }
    const cfg = exs[at]
    const mode = modeOf(cfg)
    if (mode === 'cardio') { errors.push(`${t.id} is cardio, which a target cannot set`); return }
    const sided = isPerSide(cfg)
    if (sided && mode === 'time') { errors.push(`${t.id} is held once per side, which a target cannot set`); return }
    const rows = Array.isArray(t.rows) ? t.rows : []
    if (!rows.length || rows.length > TARGET_MAX_ROWS) { errors.push(`${t.id} needs 1 to ${TARGET_MAX_ROWS} rows`); return }
    let bad = ''
    rows.forEach((r, i) => {
      if (bad) return
      if (!isMap(r)) { bad = `row ${i + 1} is not a row`; return }
      const sides = r.L != null || r.R != null
      if (r.w != null && !numIn(r.w, 0, MAX_W)) bad = `row ${i + 1} has a weight that is not a number from 0 to ${MAX_W}`
      else if (sides && !sided) bad = `row ${i + 1} gives left and right reps, but the routine does not do it per side`
      else if (sides && !(intIn(r.L, 1, 100) && intIn(r.R, 1, 100))) bad = `row ${i + 1} needs both sides' reps (L and R), 1 to 100 each`
      else if (sides && r.r != null && r.r !== r.L + r.R) bad = `row ${i + 1} has reps (r) that are not left and right together`
      else if (!sides && (mode === 'time' ? !intIn(r.sec, 1, 3600) : !intIn(r.r, sided ? 2 : 1, sided ? 200 : 100))) bad = mode === 'time' ? `row ${i + 1} needs seconds (sec)` : `row ${i + 1} needs reps (r)${sided ? ', both sides together, or L and R' : ''}`
      else if (mode !== 'time' && r.w == null) bad = `row ${i + 1} needs a weight (w, 0 for none)`
      else if (r.rest != null && !intIn(r.rest, 0, REST_MAX)) bad = `row ${i + 1} has a rest that is not 0 to ${REST_MAX} seconds`
      else if (r.warmup != null && typeof r.warmup !== 'boolean') bad = `row ${i + 1} has a warmup that is not true or false`
      else { const tp = typeProblem(r, mode); if (tp) bad = `row ${i + 1} ${tp}` }
    })
    if (bad) { errors.push(`${t.id}: ${bad}`); return }
    if (!rows.some(r => r.warmup !== true)) { errors.push(`${t.id} has warm-ups but no working rows`); return }
    slots.set(at, { mode, sided, rows, note: targetNote(t.note) })
  })
  return errors.length ? { ok: false, errors } : { ok: true, slots }
}

/** One prescribed row as a session row, its weight in the profile's unit. */
function rowOf(r, mode, from, to, sided, sideRow) {
  const w = r.w == null ? 0 : from === to ? r.w : convertExact(r.w, from, to, EXACT_STORE)
  // Per side: each side's own reps, or the total split the way the app splits a row (left first).
  const left = r.L != null ? r.L : Math.ceil(r.r / 2)
  const right = r.R != null ? r.R : Math.floor(r.r / 2)
  const row = mode === 'time' ? { sec: r.sec, w, done: false }
    : sided && sideRow ? sideRow({ w, done: false, sides: { L: { w, r: left, done: false }, R: { w, r: right, done: false } } })
      : { w, r: r.r != null ? r.r : left + right, done: false }
  if (r.warmup === true) Object.assign(row, { phase: 'warmup', warmup: true, edited: true })
  if (r.rest != null) row.restSec = r.rest
  return row
}

/**
 * The session's entries for `routine` with today's target applied (see the top of the file).
 * `entries` are buildSessionEntries' own, in the routine's order. Returns them unchanged when
 * there is no target for the day or it was refused.
 */
export function withSessionTarget(S, routine, entries, d, helpers) {
  const [target] = routine ? targetsFor(S, routine.id, d) : []
  if (!target) return entries
  const checked = checkTarget(target, routine, helpers)
  if (!checked.ok) return entries
  const to = S?.unit === 'lb' ? 'lb' : 'kg'
  return entries.map((e, i) => {
    const slot = checked.slots.get(i)
    if (!slot) return e
    const warm = slot.rows.filter(r => r.warmup === true).map(r => rowOf(r, slot.mode, target.unit, to, slot.sided, helpers.sideRow))
    const work = slot.rows.filter(r => r.warmup !== true).map(r => rowOf(r, slot.mode, target.unit, to, slot.sided, helpers.sideRow))
    const { carried: _carried, ...rest } = e
    // The routine's Set type on the day's rows (a drop-set, rest-pause, a cluster, sets to failure),
    // as the routine's own rows get it. A one-long-set rest-pause starts from the first working row.
    const cfg = routine.ex[i]
    const shaped = helpers.intensify && cfg ? typedRows(S, cfg, warm, work, slot.rows.filter(r => r.warmup !== true), helpers.intensify) : [...warm, ...work]
    return { ...rest, sets: shaped, sessionTarget: {
      id: target.id,
      ...(typeof target.by === 'string' && target.by.trim() ? { by: target.by.trim().slice(0, BY_MAX) } : {}),
      // The exercise's note for the day rides on its entry. The day's own note is read from the
      // target while the workout runs (lib/day-session.ts sessionDayNotes), not copied per entry.
      ...(slot.note ? { exNote: slot.note } : {}),
    } }
  })
}

/**
 * The day's rows shaped: by the routine's Set type, and a working row that names its own type
 * (`type`) by that one instead, built alone as a set of that type with the row's numbers, or the
 * routine's own for the type, or the defaults a routine starts from (rest-pause adds the set's
 * reps again in bursts, 15 s apart; a drop-set drops once by 20 %). Sets to failure stay where
 * the routine puts them.
 */
function typedRows(S, cfg, warm, work, raw, intensify) {
  const all = [...warm, ...work]
  const first = work[0]?.r > 0 ? { reps: work[0].r } : {}
  if (!raw.some(r => r.type)) return intensify(S, all, { ...cfg, ...first })
  const own = cfg.intensifier || {}
  const oneLong = own.type === 'restpause' && own.on !== 'last'
  const base = intensify(S, all, { ...cfg, ...first, ...(oneLong ? { intensifier: null } : {}) })
  const bare = { ...cfg, lastToFailure: undefined, failureSets: undefined }
  return base.map((row, k) => {
    const r = k < warm.length ? null : raw[k - warm.length]
    if (!r?.type) return row
    const plain = all[k]
    const fail = row.failure ? { failure: true } : {}
    if (r.type === 'straight') return { ...plain, ...fail }
    const same = own.type === r.type ? own : {}
    const int = r.type === 'restpause'
      ? (() => {
        const toTotal = r.total != null || (r.extra == null && same.toTotal === true)
        const totalReps = r.total ?? r.extra ?? same.totalReps ?? Math.max(1, Number(plain.r) || 8)
        return { type: 'restpause', on: 'last', totalReps, ...(toTotal ? { toTotal: true } : {}), restSec: r.burstRest ?? same.restSec ?? 15 }
      })()
      : { type: 'dropset', on: 'last', count: r.drops ?? same.count ?? 1, pct: r.pct ?? same.pct ?? 20 }
    const [one] = intensify(S, [plain], { ...bare, reps: Number(plain.r) || cfg.reps, intensifier: int })
    return { ...one, ...fail }
  })
}

/**
 * Why today's targets for these routines were refused, `[{ id, routine, errors }]`, for the start
 * of a workout to say. Only today's: a target for another day is not a problem, just not today's.
 */
export function refusalsFor(S, routines, d, helpers) {
  const out = []
  for (const r of routines || []) {
    const [target] = r ? targetsFor(S, r.id, d) : []
    if (!target) continue
    const checked = checkTarget(target, r, helpers)
    if (!checked.ok) out.push({ id: target.id, routine: r.name || '', errors: checked.errors })
  }
  return out
}

/** S.sessionTargets with the targets a finished workout used marked as used by it, stamped. */
export function markUsed(map, entries, workoutId, now = Date.now()) {
  if (!isMap(map)) return map
  const ids = new Set((entries || []).map(e => e?.sessionTarget?.id).filter(id => typeof id === 'string' && isMap(map[id])))
  if (!ids.size) return map
  const out = { ...map }
  for (const id of ids) out[id] = { ...map[id], used: String(workoutId ?? true), _ts: now }
  return out
}
