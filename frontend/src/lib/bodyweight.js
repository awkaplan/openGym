// Weigh-ins read back week by week (Discord 'Weight'). From one morning to the next, body weight
// moves with water, salt and the last meal by more than it moves in a month, so the number worth
// following is the week's mean — the one a single weigh-in on the card cannot give you.
import { weekKey, isoOf } from './format.js'

/**
 * Where a weigh-in sits in time, for a chart or a "last 30 days": on its own day `d`, at the time
 * of day it was taken when that is known. `t` is not that: it is when the entry was last saved,
 * the stamp the sync keeps the newer copy of a day by, and a weigh-in added to an earlier day, or
 * read in from Health Connect, is saved after its day — plotted at `t`, a month of readings all
 * landed on today. So `at` (when a Health Connect reading was taken) or `t` count only when they
 * fall on `d`; otherwise it is midday of `d`.
 */
export function weighInTime(b) {
  for (const v of [b?.at, b?.t]) {
    const n = Number(v)
    if (n > 0 && isoOf(new Date(n)) === b.d) return n
  }
  return new Date(b?.d + 'T12:00:00').getTime()
}

/**
 * The weigh-ins grouped into weeks, newest week first. Each week carries its mean, how many
 * weigh-ins it holds, the change of its mean from the week before it that has any (null for the
 * first), and its entries newest first. `ws` is the first day of the week (weekStartOf), so the
 * weeks are the ones the calendar and the week strip show. The stored order is not relied on,
 * and an entry with no day or no weight is skipped rather than averaged in as 0.
 * Returns [{ key, avg, n, delta, entries }], `key` being the iso date the week starts on.
 */
export function weeklyWeights(bodyweight, ws) {
  const byWeek = new Map()
  for (const b of Array.isArray(bodyweight) ? bodyweight : []) {
    if (!b?.d || !(Number(b.w) > 0)) continue
    const key = weekKey(b.d, ws)
    if (!byWeek.has(key)) byWeek.set(key, [])
    byWeek.get(key).push(b)
  }
  const weeks = [...byWeek.keys()].sort().map(key => {
    const entries = byWeek.get(key).slice().sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0))
    return { key, n: entries.length, avg: entries.reduce((sum, b) => sum + Number(b.w), 0) / entries.length, entries }
  })
  weeks.forEach((week, i) => { week.delta = i ? week.avg - weeks[i - 1].avg : null })
  return weeks.reverse()
}
