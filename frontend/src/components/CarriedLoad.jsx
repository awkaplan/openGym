import { useState } from 'react'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { cleanCarried, carriedMax } from '../lib/carried-load.ts'
import { Button, Stepper } from './ui.jsx'

/* A load carried through cardio (lib/carried-load.ts): a weighted vest on a walk, a ruck on a
   hike. The exercise's settings plan it; this sheet changes it on one row mid-workout, from the
   set menu, since the cardio row's three columns (time, speed, incline) are already full. */

/** Opens the sheet; `onDone` gets the load in `unit`, 0 for none. */
export function carriedLoadSheet({ value, unit, onDone }) {
  useUI.getState().openSheet(close => <CarriedLoadEditor value={value} unit={unit} close={close}
    onDone={v => { close(); onDone(v) }} />)
}

function CarriedLoadEditor({ value, unit, onDone, close }) {
  const [w, setW] = useState(cleanCarried(value, unit))
  return <>
    <h3>{t('Vest or pack')}</h3>
    <div className="muted small" style={{ marginBottom: 12 }}>{t('What you carry through this one, like a weighted vest. It is noted with the set and left out of volume.')}</div>
    <div className="row cfgrow" style={{ marginBottom: 14 }}>
      <Stepper label={t('Vest or pack ({0})', unit)} value={w} step={unit === 'lb' ? 5 : 2.5} max={carriedMax(unit)}
        onChange={v => setW(cleanCarried(v, unit))} />
    </div>
    <Button variant="primary" onClick={() => onDone(w)}>{t('Save')}</Button>
    {cleanCarried(value, unit) > 0 && <><div style={{ height: 8 }} /><Button variant="plain" onClick={() => onDone(0)}>{t('Nothing carried')}</Button></>}
    <div style={{ height: 8 }} />
    <Button variant="ghost" className="dim" onClick={close}>{t('Cancel')}</Button>
  </>
}
