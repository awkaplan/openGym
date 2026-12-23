// Rack mode (Follow-along in the code): the running workout as one big, black screen for a phone stuck to the rack. The
// exercise's name, its animation as large as the screen allows, one line for what this set is,
// a counter that starts at the target, and Done. Then the rest, counting down, with what comes
// next. Nothing else on screen to tap by mistake.
//
// It holds no workout state of its own: what to show comes from the session (lib/follow-along.ts
// currentStep), and every tick goes through the workout's own handlers (Workout.jsx blockProps), so
// rest, sound, records and the superset order are exactly what the other layouts do. The one thing
// it keeps itself is which part of a drop set or rest-pause set you are on, since those live inside
// one row and the row is ticked once, after its last part.
//
// While it is open the screen stays on, stands upright, and on Android the system bars are hidden.
// Back (the gesture, the button, Escape) asks before leaving.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { exOr } from '../lib/exercises.ts'
import { exerciseNameClass, exerciseNameFor, t } from '../lib/i18n.js'
import { fmtNum } from '../lib/format.ts'
import { baseWeightFor, loadFor } from '../lib/plates.ts'
import { plateText, shortText, fewText } from '../lib/plate-text.js'
import { usesBar } from '../lib/bar.ts'
import { isOn } from '../lib/modules.js'
import { exView } from '../lib/ex-unit.js'
import { sessionGymView } from '../lib/gym-inventory.ts'
import { isSideSet } from '../lib/workout-model.ts'
import { effortOf } from '../lib/history.ts'
import { effortTargetLabel } from '../lib/effort-target.ts'
import { currentStep, partsOf, partRow, partValue, withPartValue, counterField, counterStep, progressOf, stepKey } from '../lib/follow-along.ts'
import { useWakeLock } from '../lib/wakelock.js'
import { setOverlayBack } from '../lib/back.js'
import { holdPortrait, releasePortrait } from '../lib/orientation.js'
import { setSystemBarsHidden } from '../lib/system-bars.js'
import { MOBILE } from '../lib/mobile.js'
import { useMusic } from '../lib/music-keys.js'
import { confirmSheet, barWeightSheet } from '../sheets.jsx'
import Media from '../components/Media.jsx'
import PlateSide from '../components/PlateSide.jsx'
import Icon from '../components/Icon.jsx'
import './FollowAlong.css'

const clock = sec => {
  const n = Math.max(0, Math.ceil(Number(sec) || 0))
  return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0')
}

// Where the screen opens again after the app was closed or reloaded mid-workout: this device's,
// never synced, and only for the session it was opened in.
const KEY = 'gym_follow_along'
export const followAlongWas = activeId => { try { return !!activeId && localStorage.getItem(KEY) === String(activeId) } catch { return false } }
const remember = activeId => { try { if (activeId) localStorage.setItem(KEY, String(activeId)); else localStorage.removeItem(KEY) } catch { /* private mode */ } }

/** What the step is, in one line, and the colour that line takes. `effort` is the exercise's
 *  planned effort ("RIR 1–3", lib/effort-target.ts), shown on the work it is meant for. */
function describe(step, part, row, unit, effort) {
  const bits = []
  let tone = ''
  if (step.side) { bits.push(step.side === 'L' ? t('Left') : t('Right')); tone = 'is-side' }
  if (part.kind === 'drop') { bits.push(t('Drop {0}', part.k + 1)); tone = 'is-intense' }
  else if (part.kind === 'burst') { bits.push(step.cluster ? t('Mini-set {0}', part.k + 1) : t('Burst {0}', part.k + 1)); tone = 'is-intense' }
  else {
    if (step.warmup) { bits.push(t('Warm-up')); tone = 'is-warmup' }
    else if (step.round) { bits.push(t('Round {0} of {1}', step.round.no, step.round.of)); tone = tone || 'is-superset' }
    else bits.push(t('Set {0} of {1}', step.no, step.of))
    // The set a rest-pause row opens with: the one long set, or the last of straight sets
    // (intensifier on: 'last'). Either way it is that set first, and the bursts come after it.
    if (part.kind === 'activation') { bits.push(t('Rest-pause')); tone = 'is-intense' }
  }
  const w = part.w ?? row?.w
  // On cardio `w` is a load carried through it, a vest or a ruck (lib/carried-load.ts): "+10 kg",
  // as the set labels write it, so it never reads as a weight lifted.
  if (Number(w) > 0) bits.push(`${step.mode === 'cardio' ? '+' : ''}${fmtNum(w)} ${unit}`)
  if (effort && !step.warmup && step.mode === 'reps' && (part.kind === 'main' || part.kind === 'activation')) bits.push(effort)
  return { text: bits.join(' · '), tone }
}

function Bar({ value }) {
  return <div className="fa-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)}>
    <i style={{ width: `${Math.round(value * 100)}%` }} />
  </div>
}

/** How to load the set on screen: the plates of one side, drawn. Words only for what the drawing
 *  cannot say: no plates to put on, or plates you are short of. The line is still there whole for a
 *  screen reader. */
function Load({ S, entry, step, part, row }) {
  if (step.mode !== 'reps' || !isOn(S, 'plates')) return null   // Settings → Modules: Plates and warm-ups off
  const L = loadFor(S, { ...(entry.target || {}), id: entry.id }, part.w ?? row?.w)
  if (!L) return null
  const words = plateText(L, { unit: S.unit, base: baseWeightFor(S, entry.id), first: true, bar: usesBar(entry.id) })
  const warn = [shortText(L, S.unit), fewText(L.few, S.unit)].filter(Boolean).join(' · ')
  return <div className="fa-load">
    {L.plates?.length ? <div role="img" aria-label={words}><PlateSide plates={L.plates} unit={S.unit} /></div> : <p>{words}</p>}
    {warn && <p className="fa-short">{warn}</p>}
  </div>
}

// `onPlates`: Plate loading for this exercise, the only setting reachable from here, as it is the one
// you find out is wrong with the plates in your hands.
function Title({ ex, line, onPlates }) {
  return <header className={'fa-head' + (onPlates ? ' has-btn' : '')}>
    {onPlates && <button type="button" className="fa-plates" aria-label={t('Plate loading')} title={t('Plate loading')} onClick={onPlates}><Icon name="plate" /></button>}
    <h1 className={'fa-name ' + exerciseNameClass(ex)}>{exerciseNameFor(ex)}</h1>
    {line?.text && <p className={'fa-line ' + line.tone}>{line.text}</p>}
  </header>
}

function Picture({ ex }) {
  return <div className="fa-media"><Media ex={ex} /></div>
}

/** Play/pause, previous and next for the music playing on the phone: small and grey under the
 *  big button, so it never reads as part of the set. */
function Music({ music }) {
  return <div className="fa-music" role="group" aria-label={t('Music')}>
    <button type="button" className="fa-mus" aria-label={t('Previous track')} onClick={() => music.press('previous')}><Icon name="skipBack" /></button>
    <button type="button" className="fa-mus is-main" aria-label={music.playing ? t('Pause music') : t('Play music')}
      onClick={() => music.press('playPause')}><Icon name={music.playing ? 'pause' : 'play'} /></button>
    <button type="button" className="fa-mus" aria-label={t('Next track')} onClick={() => music.press('next')}><Icon name="skipForward" /></button>
  </div>
}

/** The whole countdown screen: a rest, a burst's short rest, the 3-2-1 before a hold, or a hold. */
function Countdown({ progress, left, kicker, ex, line, load, onPlates, buttons }) {
  return <>
    <Bar value={progress} />
    <div className="fa-clock" aria-live="off">{clock(left)}</div>
    {kicker && <p className="fa-kicker">{kicker}</p>}
    <Title ex={ex} line={line} onPlates={onPlates} />
    {load}
    <Picture ex={ex} />
    <div className="fa-actions">{buttons}</div>
  </>
}

export default function FollowAlong({ actionsFor, onAdvanceUnit, onFinish, onClose }) {
  const live = useStore(s => s.S)
  const A = live.active
  const timer = useUI(s => s.timer)
  const work = useUI(s => s.work)
  const countIn = useUI(s => s.countIn)
  const [part, setPart] = useState({ key: '', n: 0 })
  // A burst's short rest is the set's own, not the workout's rest timer: { key, n, endsAt }.
  const [pause, setPause] = useState(null)
  const [, tick] = useState(0)
  const box = useRef(null)
  const music = useMusic(live.rackMusic !== false)

  useWakeLock(true)

  // Upright, full screen, bars away; all of it given back on the way out.
  useEffect(() => {
    remember(useStore.getState().S.active?.id)
    holdPortrait()
    setSystemBarsHidden(true)
    if (!MOBILE && document.fullscreenEnabled && !document.fullscreenElement) {
      document.documentElement.requestFullscreen?.()
        .then(() => globalThis.screen?.orientation?.lock?.('portrait'))
        .catch(() => {})
    }
    return () => {
      releasePortrait()
      setSystemBarsHidden(false)
      if (!MOBILE && document.fullscreenElement) document.exitFullscreen?.().catch(() => {})
    }
  }, [])

  const leave = () => { remember(null); onClose() }
  const askLeave = () => confirmSheet({ title: t('Leave rack mode?'), message: t('The workout keeps going on the normal screen.'), confirmText: t('Leave'), onConfirm: leave })

  useEffect(() => {
    setOverlayBack(() => { askLeave(); return true })
    const onKey = e => { if (e.key === 'Escape' && !useUI.getState().sheets.length) { e.preventDefault(); askLeave() } }
    window.addEventListener('keydown', onKey)
    box.current?.focus?.()
    return () => { setOverlayBack(null); window.removeEventListener('keydown', onKey) }
  }, [])

  // The burst's short rest counts itself down, then the burst comes up.
  useEffect(() => {
    if (!pause) return
    const id = setInterval(() => {
      if (Date.now() >= pause.endsAt) setPause(null)
      else tick(n => n + 1)
    }, 250)
    return () => clearInterval(id)
  }, [pause])

  if (!A) return null
  const progress = progressOf(A.entries)
  const step = currentStep(A)

  if (!step) {
    return createPortal(<div ref={box} className="fa-screen" role="dialog" aria-modal="true" aria-label={t('Rack mode')} tabIndex={-1}>
      <Bar value={1} />
      <div className="fa-done">
        <Icon name="checkCircle" />
        <h1 className="fa-name">{t('All sets done')}</h1>
      </div>
      <div className="fa-actions">
        <button type="button" className="fa-go" onClick={() => { leave(); onFinish() }}>{t('Finish workout')}</button>
      </div>
    </div>, document.body)
  }

  const key = stepKey(step)
  const S = exView(sessionGymView(live), A.entries[step.idx]?.id)
  const entry = S.active.entries[step.idx]
  const set = entry.sets[step.i]
  const row = partRow(set, step.side)
  const parts = partsOf(set, step.side)
  const n = part.key === key ? Math.min(part.n, parts.length - 1) : 0
  const p = parts[n]
  const ex = exOr(entry.id)
  const line = describe(step, p, row, S.unit, effortTargetLabel(entry.target, effortOf(S)))
  const onPlates = step.mode === 'reps' && isOn(S, 'plates') ? () => barWeightSheet(entry.id, { ...(entry.target || {}), id: entry.id }) : undefined
  const load = <Load S={S} entry={entry} step={step} part={p} row={row} />
  const act = actionsFor(step.idx)
  const progressed = ({ unitDone } = {}) => { if (unitDone) onAdvanceUnit() }

  let screen
  if (countIn && countIn.owner?.idx === step.idx) {
    screen = <Countdown progress={progress} left={countIn.left ?? countIn.total} kicker={t('Get set')} ex={ex} line={line} load={load} onPlates={onPlates}
      buttons={<button type="button" className="fa-go is-side" onClick={() => useUI.getState().goNow()}>{t('Start')}</button>} />
  } else if (work) {
    screen = <Countdown progress={progress} left={work.left} kicker={t('Hold')} ex={ex} line={line} load={load} onPlates={onPlates}
      buttons={<button type="button" className="fa-go is-side" onClick={() => useUI.getState().finishWorkEarly()}>{t('Done')}</button>} />
  } else if (pause && pause.key === key) {
    const left = (pause.endsAt - Date.now()) / 1000
    screen = <Countdown progress={progress} left={left} kicker={t('Up next')} ex={ex} line={line} load={load} onPlates={onPlates}
      buttons={<>
        <button type="button" className="fa-btn" aria-label={t('More time') + ', ' + t('{0} seconds', 15)}
          onClick={() => setPause(x => x && { ...x, endsAt: x.endsAt + 15000 })}>+15</button>
        <button type="button" className="fa-go" onClick={() => setPause(null)}>{t('Skip')}</button>
      </>} />
  } else if (timer && !timer.ready) {
    screen = <Countdown progress={progress} left={timer.left} kicker={t('Up next')} ex={ex} line={line} load={load} onPlates={onPlates}
      buttons={<>
        <button type="button" className="fa-btn" aria-label={t('More time') + ', ' + t('{0} seconds', 15)}
          onClick={() => useUI.getState().addRest(15)}>+15</button>
        <button type="button" className="fa-go" onClick={() => useUI.getState().skipRest()}>{t('Skip')}</button>
      </>} />
  } else {
    const timed = step.mode === 'time' && p.kind === 'main'
    const value = partValue(set, step.side, p, step.mode)
    const unitWord = step.mode === 'cardio' && p.kind === 'main' ? t('Minutes') : step.mode === 'distance' && p.kind === 'main' ? t('Metres') : ''
    const change = delta => {
      const v = Math.max(0, value + delta)
      // A plain row's own field goes through the workout's setField, which keeps a warm-up's
      // "set by hand" mark and the like; parts and sides are written as a whole row.
      if (p.kind === 'main' && !(step.side && isSideSet(set))) act.onField(step.i, counterField(step.mode), v)
      else act.onMutateSet(step.i, r => withPartValue(r, step.side, p, step.mode, v))
    }
    const done = () => {
      if (n < parts.length - 1) {
        const next = parts[n + 1]
        setPart({ key, n: n + 1 })
        if (next.restBefore > 0) setPause({ key, endsAt: Date.now() + next.restBefore * 1000 })
        return
      }
      setPart({ key: '', n: 0 })
      if (step.side && isSideSet(set)) act.onToggleSide(step.i, step.side, progressed)
      else act.onToggle(step.i, progressed)
    }
    screen = <>
      <Bar value={progress} />
      <Title ex={ex} line={line} onPlates={onPlates} />
      {load}
      <Picture ex={ex} />
      {timed ? <div className="fa-clock fa-clock-set">{clock(row?.planSec || row?.sec || 45)}</div>
        : <div className="fa-count">
          <button type="button" className="fa-round" aria-label={t('Less')} disabled={value <= 0} onClick={() => change(-counterStep(step.mode))}><Icon name="minus" /></button>
          <div className="fa-n" aria-live="polite">{fmtNum(value)}{unitWord && <small>{unitWord}</small>}</div>
          <button type="button" className="fa-round" aria-label={t('More')} onClick={() => change(counterStep(step.mode))}><Icon name="plus" /></button>
        </div>}
      <div className="fa-actions">
        {timed
          ? <button type="button" className={'fa-go ' + (line.tone || 'is-side')} onClick={() => act.onStartTimed(step.i, progressed)}>{t('Start')}</button>
          : <button type="button" className={'fa-go ' + line.tone} onClick={done}>{t('Done')}</button>}
      </div>
    </>
  }

  return createPortal(<div ref={box} className="fa-screen" role="dialog" aria-modal="true" aria-label={t('Rack mode')} tabIndex={-1}>
    {screen}
    {music && <Music music={music} />}
  </div>, document.body)
}
