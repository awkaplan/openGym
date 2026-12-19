import { useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { fmtDate, todayISO, exerciseNameText } from '../lib/format.ts'
import { exOr } from '../lib/exercises.ts'
import { effectiveRoutineIds, setLabel, modeOf, isPerSide } from '../lib/history.ts'
import { isWarmupRow } from '../lib/workout-model.ts'
import { buildSessionEntries } from '../lib/session-start.js'
import { speedUnitOf } from '../lib/speed.js'
import { targetFor, targetFits, groupRows, setDayExercise, setDayNote, clearDayTargets } from '../lib/day-session.ts'
import { TARGET_MAX_ROWS } from '../lib/session-targets.js'
import { closeThenNav } from '../lib/nav.js'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { Button, MenuButton, NumberField, TextArea } from './ui.jsx'
import Icon from './Icon.jsx'

/* A planned day before it comes (Plan's "Coming up", a day's sheet): each routine's session as it
   will open that day, built the way the workout builds it (lib/session-start.js) for that date, so
   it shows the progression's numbers and the day's own where it has them (session targets,
   lib/day-session.ts). Tapping an exercise sets its numbers for that day only; the routine and its
   progression stay as they are. A per-side exercise takes each side's reps; cardio and per-side
   holds always open from the routine. The routine's Set type (drop-set, rest-pause) shapes the
   day's rows as it shapes its own, unless a working set is given its own type for the day. */

const ui = () => useUI.getState()
const update = (...a) => useStore.getState().update(...a)
// A day's change is tried on a copy of what it reads first: a refused one never reaches the store.
const tryThenSave = write => {
  const S = useStore.getState().S
  const res = write({ routines: S.routines, unit: S.unit, workouts: [], sessionTargets: structuredClone(S.sessionTargets || {}) })
  if (!res.ok) { ui().toast(res.errors[0]); return false }
  update(s => { write(s) })
  return true
}

/** Opens the day's session. `onChangePlan` adds a way to change which routines the day holds. */
export function daySessionSheet(iso, { onChangePlan } = {}) {
  ui().openSheet(close => <DaySession iso={iso} close={close} onChangePlan={onChangePlan} />)
}

/** "Today", "Tomorrow", else the date written out. */
export function dayLabel(iso, today = todayISO()) {
  if (iso === today) return t('Today')
  const d = new Date(today + 'T12:00:00')
  d.setDate(d.getDate() + 1)
  const tomorrow = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  return iso === tomorrow ? t('Tomorrow') : fmtDate(iso, true)
}

const editable = cfg => modeOf(cfg) !== 'cardio' && !(isPerSide(cfg) && modeOf(cfg) === 'time')
// A rest-pause row's reps hold its bursts; the day's numbers are the set's own reps, before them.
const ownReps = s => Math.max(0, (Number(s?.r) || 0) - (s?.act === true && Array.isArray(s.clusters) ? s.clusters.reduce((n, c) => n + (Number(c?.r) || 0), 0) : 0))

/** The rows as one short line: "Warm-up 95×5 · 3 × 188×12". */
function rowsLine(entry, cfg, speedUnit) {
  const label = s => setLabel(cfg.id, { ...s, done: undefined }, cfg, speedUnit)
  const part = rows => groupRows(rows, label).map(g => (g.count > 1 ? g.count + ' × ' + g.label : g.label)).join(', ')
  const warm = entry.sets.filter(isWarmupRow), work = entry.sets.filter(s => !isWarmupRow(s))
  return [warm.length ? t('Warm-up') + ' ' + part(warm) : '', part(work)].filter(Boolean).join(' · ')
}

function DaySession({ iso, close, onChangePlan }) {
  const S = useStore(s => s.S)
  const ids = effectiveRoutineIds(S, iso, todayISO())
  const routines = ids.map(id => S.routines.find(r => r.id === id)).filter(Boolean)
  const speedUnit = speedUnitOf(S)
  const anySet = routines.some(r => targetFits(targetFor(S, r.id, iso), r))
  const clearAll = () => {
    update(s => { clearDayTargets(s, iso) })
    ui().toast(t('This day\'s numbers are gone. The routine\'s own apply.'))
  }
  return <>
    <h3>{dayLabel(iso)}</h3>
    {!routines.length && <div className="muted small" style={{ marginBottom: 12 }}>{t('Rest day')}</div>}
    {routines.map(r => {
      const target = targetFor(S, r.id, iso)
      const fits = targetFits(target, r)
      const entries = buildSessionEntries(S, r, iso)
      return <div key={r.id} className="day-session" data-routine={r.id} style={{ marginBottom: 14 }}>
        <h4 className="sec" style={{ marginTop: 0 }}>{r.name}{fits && <span className="tag acc" style={{ marginInlineStart: 8 }}>{t('Set for this day')}</span>}</h4>
        {fits && target.by && <div className="muted small" style={{ marginBottom: 6 }}>{t('Set by {0}', target.by)}</div>}
        <div className="item day-note-row" {...tappable(() => dayNoteEditor({ iso, routine: r }))}>
          <span className="lrow-i" style={{ background: 'var(--surface-3)' }} aria-hidden="true"><Icon name="calendar" /></span>
          <div className="grow">{fits && target.note
            ? <><div className="tt">{t('Note for this day')}</div><div className="ss" style={{ whiteSpace: 'pre-wrap' }}>{target.note}</div></>
            : <div className="tt">{t('Note for this day')}</div>}</div>
          <Icon name={fits && target.note ? 'pencil' : 'plus'} className="chev" />
        </div>
        <div className="list">{r.ex.map((cfg, i) => {
          const e = entries[i]
          if (!e) return null
          const can = editable(cfg)
          const name = exerciseNameText(exOr(cfg.id))
          const body = <>
            <div className="grow">
              <div className="tt">{name}{e.sessionTarget && <span className="tag acc" style={{ marginInlineStart: 6 }}>{t('Set for this day')}</span>}</div>
              <div className="ss">{rowsLine(e, cfg, speedUnit)}</div>
              {e.sessionTarget?.exNote && <div className="ss" style={{ whiteSpace: 'pre-wrap' }}>{e.sessionTarget.exNote}</div>}
              {!can && <div className="ss dim">{t('Cardio and per-side holds open from the routine.')}</div>}
            </div>
            {can && <Icon name="chevronRight" className="chev" />}
          </>
          return can
            ? <div key={i} className="item day-ex" data-slot={i} {...tappable(() => dayExerciseEditor({ iso, routine: r, slot: i, entry: e }))}>{body}</div>
            : <div key={i} className="item day-ex" data-slot={i}>{body}</div>
        })}</div>
        <div style={{ height: 8 }} />
        <Button variant="plain" icon="pencil" onClick={() => closeThenNav(close, '/plan/r/' + r.id)}>{t('Open the routine')}</Button>
      </div>
    })}
    {anySet && <><Button variant="plain" className="danger" onClick={clearAll}>{t('Take away this day\'s numbers')}</Button><div style={{ height: 8 }} /></>}
    {onChangePlan && <><Button variant="tinted" icon="calendar" onClick={() => { close(); onChangePlan() }}>{t('Change what\'s planned')}</Button><div style={{ height: 8 }} /></>}
    <Button variant="ghost" className="dim" onClick={close}>{t('Done')}</Button>
  </>
}

/* ---- one exercise's numbers for the day ---- */

function dayExerciseEditor({ iso, routine, slot, entry }) {
  ui().openSheet(close => <DayExercise iso={iso} routine={routine} slot={slot} entry={entry} close={close} />)
}

// A working set's own type for the day (session-targets.js typedRows) and the numbers it keeps.
const TYPE_KEYS = ['total', 'extra', 'burstRest', 'drops', 'pct']
const typeOf = raw => (raw?.type ? { type: raw.type, ...Object.fromEntries(TYPE_KEYS.filter(k => raw[k] != null).map(k => [k, raw[k]])) } : { type: '' })

function DayExercise({ iso, routine, slot, entry, close }) {
  const S = useStore(s => s.S)
  const cfg = routine.ex[slot]
  const timed = modeOf(cfg) === 'time'
  const sided = !timed && isPerSide(cfg)
  const unit = S.unit === 'lb' ? 'lb' : 'kg'
  // The types the day's saved rows name, matched to the built working rows by their order.
  const cur = entry.sessionTarget ? targetFor(S, routine.id, iso) : null
  const savedWork = (cur?.ex || []).find(x => (x.slot != null ? x.slot === slot : x.id === cfg.id))?.rows?.filter(r => !r.warmup) || []
  let nWork = -1
  const [rows, setRows] = useState(() => entry.sets.map(s => ({
    w: Number(s.w) || 0,
    v: timed ? Number(s.sec) || 0 : ownReps(s),
    // Per side: each side's own reps, the row's reps being both together.
    ...(sided ? { l: s.sides ? ownReps(s.sides.L) : Math.ceil(ownReps(s) / 2), rr: s.sides ? ownReps(s.sides.R) : Math.floor(ownReps(s) / 2) } : {}),
    warmup: isWarmupRow(s),
    ...(s.restSec != null ? { rest: s.restSec } : {}),
    ...(timed || isWarmupRow(s) ? { type: '' } : typeOf(savedWork[++nWork])),
  })))
  const [note, setNote] = useState(entry.sessionTarget?.exNote || '')
  const set = !!entry.sessionTarget
  const change = (i, k, v) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  // A type picked for a set starts from the routine's own numbers for it, else the usual ones:
  // rest-pause to three reps past the set's own, a drop-set once by 20 %.
  const setType = (i, type) => setRows(rs => rs.map((r, j) => {
    if (j !== i) return r
    const own = cfg.intensifier?.type === type ? cfg.intensifier : null
    const kept = Object.fromEntries(Object.entries(r).filter(([k]) => !TYPE_KEYS.includes(k)))
    if (type === 'restpause') return { ...kept, type, ...(own && !own.toTotal ? { extra: own.totalReps } : { total: own?.totalReps || (sided ? r.l + r.rr : r.v) + 3 }), ...(own?.restSec ? { burstRest: own.restSec } : {}) }
    if (type === 'dropset') return { ...kept, type, drops: own?.count || 1, pct: own?.pct || 20 }
    return { ...kept, type }
  }))
  const save = rowsOrNull => {
    const change = {
      rows: rowsOrNull && rowsOrNull.map(r => ({
        w: r.w, ...(timed ? { sec: r.v } : sided ? { L: r.l, R: r.rr } : { r: r.v }), ...(r.rest != null ? { rest: r.rest } : {}), ...(r.warmup ? { warmup: true } : {}),
        ...(!r.warmup && r.type ? { type: r.type, ...Object.fromEntries(TYPE_KEYS.filter(k => r[k] != null && (r.type === 'restpause' ? k !== 'drops' && k !== 'pct' : r.type === 'dropset' ? k === 'drops' || k === 'pct' : false)).map(k => [k, r[k]])) } : {}),
      })),
      note: rowsOrNull ? note : '',
    }
    if (tryThenSave(s => setDayExercise(s, routine.id, iso, slot, change))) close()
  }
  const valid = rows.some(r => !r.warmup) && rows.every(r => (sided ? r.l >= 1 && r.rr >= 1 : r.v >= 1))
  return <>
    <h3>{t('{0} on {1}', exerciseNameText(exOr(cfg.id)), dayLabel(iso))}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('These numbers are for this day only. The routine and its progression stay as they are.')}</div>
    <div className="day-rows">{rows.map((r, i) => <div key={i} className="row cfgrow day-row" style={{ gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
      <span className="small dim" style={{ minWidth: 64 }}>{r.warmup ? t('Warm-up') : '#' + (rows.slice(0, i + 1).filter(x => !x.warmup).length)}</span>
      <label className="grow"><span className="small dim">{t('Weight ({0})', unit)}</span>
        <NumberField value={r.w} onChange={v => change(i, 'w', Math.max(0, Number(v) || 0))} aria-label={t('Weight ({0})', unit)} /></label>
      {sided ? <>
        <label className="grow"><span className="small dim">{t('Left')}</span>
          <NumberField value={r.l} decimal={false} onChange={v => change(i, 'l', Math.max(0, Math.round(Number(v) || 0)))} aria-label={t('Left')} /></label>
        <label className="grow"><span className="small dim">{t('Right')}</span>
          <NumberField value={r.rr} decimal={false} onChange={v => change(i, 'rr', Math.max(0, Math.round(Number(v) || 0)))} aria-label={t('Right')} /></label>
      </> : <label className="grow"><span className="small dim">{timed ? t('Seconds') : t('Reps')}</span>
        <NumberField value={r.v} decimal={false} onChange={v => change(i, 'v', Math.max(0, Math.round(Number(v) || 0)))} aria-label={timed ? t('Seconds') : t('Reps')} /></label>}
      <button type="button" className="iconbtn" aria-label={t('Delete set')} title={t('Delete set')} onClick={() => setRows(rs => rs.filter((_, j) => j !== i))}><Icon name="minus" /></button>
      {!timed && !r.warmup && <div className="row day-row-type" style={{ gap: 8, alignItems: 'flex-end', flexBasis: '100%', paddingInlineStart: 72 }}>
        <MenuButton title={t('Set type')} value={r.type || ''} onChange={v => setType(i, v)} options={[
          { value: '', label: t('As in the routine') },
          { value: 'straight', label: t('Normal') },
          { value: 'restpause', label: t('Rest-pause') },
          { value: 'dropset', label: t('Drop-set') },
        ]} />
        {r.type === 'restpause' && (r.extra != null
          ? <label className="grow"><span className="small dim">{t('Reps added')}</span>
            <NumberField value={r.extra} decimal={false} onChange={v => change(i, 'extra', Math.max(1, Math.round(Number(v) || 0)))} aria-label={t('Reps added')} /></label>
          : <label className="grow"><span className="small dim">{t('Reps in all')}</span>
            <NumberField value={r.total} decimal={false} onChange={v => change(i, 'total', Math.max(2, Math.round(Number(v) || 0)))} aria-label={t('Reps in all')} /></label>)}
        {r.type === 'dropset' && <>
          <label className="grow"><span className="small dim">{t('Drops')}</span>
            <NumberField value={r.drops ?? 1} decimal={false} onChange={v => change(i, 'drops', Math.min(5, Math.max(1, Math.round(Number(v) || 0))))} aria-label={t('Drops')} /></label>
          <label className="grow"><span className="small dim">{t('Weight drop (%)')}</span>
            <NumberField value={r.pct ?? 20} decimal={false} onChange={v => change(i, 'pct', Math.min(50, Math.max(5, Math.round(Number(v) || 0))))} aria-label={t('Weight drop (%)')} /></label>
        </>}
      </div>}
    </div>)}</div>
    {rows.length < TARGET_MAX_ROWS && <Button variant="plain" icon="plus" onClick={() => setRows(rs => [...rs, { ...(rs.filter(x => !x.warmup).at(-1) || { w: 0, v: timed ? 30 : 8, ...(sided ? { l: 8, rr: 8 } : {}) }), warmup: false }])}>{t('Add set')}</Button>}
    <div style={{ height: 8 }} />
    <label className="small dim">{t('Note for this day')}</label>
    <TextArea value={note} rows={2} onChange={ev => setNote(ev.target.value)} aria-label={t('Note for this day')} />
    <div style={{ height: 12 }} />
    <Button variant="primary" disabled={!valid} onClick={() => save(rows)}>{t('Save')}</Button>
    {set && <><div style={{ height: 8 }} /><Button variant="plain" onClick={() => save(null)}>{t('Use the routine\'s numbers')}</Button></>}
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>{t('Cancel')}</Button>
  </>
}

/* ---- the day's note ---- */

function dayNoteEditor({ iso, routine }) {
  ui().openSheet(close => <DayNoteEditor iso={iso} routine={routine} close={close} />)
}

function DayNoteEditor({ iso, routine, close }) {
  const S = useStore(s => s.S)
  const cur = targetFor(S, routine.id, iso)
  const [note, setNote] = useState(targetFits(cur, routine) ? cur.note || '' : '')
  const save = v => { if (tryThenSave(s => setDayNote(s, routine.id, iso, v))) close() }
  return <>
    <h3>{t('Note for this day')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{routine.name} · {dayLabel(iso)}</div>
    <TextArea value={note} rows={4} onChange={ev => setNote(ev.target.value)} aria-label={t('Note for this day')} />
    <div style={{ height: 12 }} />
    <Button variant="primary" onClick={() => save(note)}>{t('Save')}</Button>
    {!!(targetFits(cur, routine) && cur.note) && <><div style={{ height: 8 }} /><Button variant="plain" onClick={() => save('')}>{t('Remove')}</Button></>}
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>{t('Cancel')}</Button>
  </>
}
