// The words of one plate line (lib/plates.ts rowLoad), shared by the set list, the focus card, rack
// mode, the watches, the lock-screen card and the MCP server. Always one side: "2 × 45 + 10 per side".
// The first line of an exercise names the bar it counts with, so a log that leaves the bar out
// (10 kg plates logged as 20 kg) sees why "5 per side" is said, and a weight under the bar says
// that instead of "Bar only" (Discord, 2026-11-04).
import { t } from './i18n-core.ts'
import { fmtPlate } from './format.ts'
import { usesBar } from './bar.ts'
import { baseWeightFor, loadFor } from './plates.ts'
import { plateCounts } from './weight-setups.ts'

/** Plates as how many of each: "2 × 45 + 10". */
export const stackText = plates => plateCounts(plates).map(({ w, n }) => (n > 1 ? n + ' × ' : '') + fmtPlate(w)).join(' + ')

// `bar`: the base is a real bar. A plate-loaded machine with a weight of its own is no "50 lb bar".
export function plateText(L, { unit, base = 0, first = false, bar = true } = {}) {
  if (!L) return ''
  if (L.kind === 'hands') return t('{0} in each hand', fmtPlate(L.each) + ' ' + unit)
  if (L.kind === 'dumbbell') {
    if (L.barOnly) return t('No plates')
    const ends = stackText(L.plates) || '–'
    return L.bells === 2 ? t('{0} per side of each dumbbell', ends) : t('{0} per side', ends)
  }
  if (L.underBar && bar) return t('Lighter than the {0} bar', fmtPlate(L.bar) + ' ' + unit)
  if (L.barOnly) return t('Bar only')
  const stack = stackText(L.plates) || '–'
  if (L.kind !== 'pairs') return t('Load {0}', stack)
  return first && bar && base > 0 ? t('{0} per side on a {1} bar', stack, fmtPlate(base) + ' ' + unit) : t('{0} per side', stack)
}

/** What the plates are short of, "2.5 kg short", or '' when they make the weight. */
export const shortText = (L, unit) => (L?.missing > 0 ? t('{0} short', fmtPlate(L.missing) + ' ' + unit) : '')

/** Whether the plates are the exercise's own setup or worked out, and what they come to when they
 *  fall short; '' with no plates to speak of. */
export const sourceText = (L, unit) => (!L?.plates?.length ? '' : L.own ? t('Your setup')
  : L.makes ? t('Automatic, makes {0}', fmtPlate(L.makes) + ' ' + unit) : t('Automatic'))

/** What a setup needs more of than you own: "You own too few: 45 lb, 10 lb", or ''. */
export const fewText = (few, unit) => (few?.length ? t('You own too few: {0}', few.map(w => fmtPlate(w) + ' ' + unit).join(', ')) : '')

/** The whole line for one weight of an exercise, '' for nothing to load. `S` as the exercise sees it (exView). */
export function loadText(S, cfg, weight, { first = false } = {}) {
  const L = loadFor(S, cfg, weight)
  if (!L) return ''
  const unit = S.unit === 'lb' ? 'lb' : 'kg'
  const text = plateText(L, { unit, base: baseWeightFor(S, cfg.id), first, bar: usesBar(cfg.id) })
  return [text, shortText(L, unit)].filter(Boolean).join(' · ')
}
