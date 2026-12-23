// Weight setups: how YOU load an exercise, as plates and how many of each (2 × 45 + 1 × 10).
//
// lib/plates.ts works out which plates make a weight. That is one answer of several, and not always
// the one that fits the machine: a sled whose pegs only take 25s, a trap bar you load in 45s so
// it sits high enough. An exercise can keep setups of its own: S.weightSetups[exId] =
// { lb: [[45, 25, 25], …], _ts }, each the plates of ONE side (a single stack: all of it), heaviest
// first, per unit like the plate list and stamped like S.loadKind.
//
// A setup holds no total. What it adds up to is worked out from the bar, so changing the bar moves
// the total and never leaves a wrong one behind. There is one setup per sum: saving another with the
// same sum replaces it. A set whose weight a setup makes shows that setup; a weight a little over
// one is the setup plus one or two plates; every other weight is worked out as before.
import type { Millis, State, WeightUnit } from '../types/model.ts'

type SetupState = Partial<State> | null | undefined

export const SETUPS_MAX = 20
/** Plates on one side at most: a full sleeve. */
export const SETUP_PLATES_MAX = 20

const EPS = 1e-6
const unitOf = (S: SetupState): WeightUnit => (S?.unit === 'lb' ? 'lb' : 'kg')
const isMap = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** What the plates of a setup weigh together. */
export const setupSum = (plates: number[]): number => Math.round(plates.reduce((n, w) => n + w, 0) * 100) / 100

/** Real plates only, heaviest first; [] for anything else. */
export const cleanSetup = (plates: unknown): number[] => (Array.isArray(plates) ? plates : [])
  .map(Number).filter(w => w > 0 && w < 100 && Math.abs(w * 4 - Math.round(w * 4)) < EPS)
  .sort((a, b) => b - a).slice(0, SETUP_PLATES_MAX)

/** The exercise's setups in the profile's unit, lightest first. */
export function setupsFor(S: SetupState, exId: string | undefined): number[][] {
  const e = isMap(S?.weightSetups) ? S.weightSetups[exId as string] : null
  const own = isMap(e) ? e[unitOf(S)] : null
  return (Array.isArray(own) ? own : []).map(cleanSetup).filter(p => p.length).sort((a, b) => setupSum(a) - setupSum(b))
}

const write = (S: SetupState, exId: string, list: number[][], now: Millis): NonNullable<State['weightSetups']> => ({
  ...(isMap(S?.weightSetups) ? S.weightSetups : {}),
  [exId]: { ...(isMap(S?.weightSetups?.[exId]) ? S.weightSetups[exId] : {}), [unitOf(S)]: list, _ts: now },
})

/** S.weightSetups with this one saved, in place of the one with the same sum. */
export function withSetup(S: SetupState, exId: string, plates: unknown, now: Millis = Date.now()): NonNullable<State['weightSetups']> {
  const p = cleanSetup(plates)
  const others = setupsFor(S, exId).filter(x => setupSum(x) !== setupSum(p))
  return write(S, exId, p.length ? [...others.slice(0, SETUPS_MAX - 1), p] : others, now)
}

/** S.weightSetups without the setup of this sum. An emptied list stays, stamped, so it wins a sync. */
export const withoutSetup = (S: SetupState, exId: string, sum: number, now: Millis = Date.now()): NonNullable<State['weightSetups']> =>
  write(S, exId, setupsFor(S, exId).filter(x => setupSum(x) !== sum), now)

/** A setup as sizes and how many of each, heaviest first: [45, 25, 25] → [{ w: 45, n: 1 }, { w: 25, n: 2 }]. */
export function plateCounts(plates: number[]): { w: number; n: number }[] {
  const out: { w: number; n: number }[] = []
  for (const w of plates) {
    const last = out[out.length - 1]
    if (last && last.w === w) last.n++
    else out.push({ w, n: 1 })
  }
  return out
}
