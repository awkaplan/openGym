// One side of the bar (a dumbbell's end, a machine's peg) as a small bar graph: a thin outlined bar
// per plate in the order they go on, heaviest first, as tall as it is heavy, its number under it.
// Decoration to a screen reader: whoever draws it says it in words too (lib/plate-text.js).
import { fmtPlate } from '../lib/format.ts'
import './PlateSide.css'

export default function PlateSide({ plates, unit }) {
  if (!plates?.length) return null
  // The usual heaviest plate is full height, unless a heavier one is on.
  const full = Math.max(unit === 'lb' ? 45 : 20, ...plates)
  return <div className="plateside" aria-hidden="true">
    {plates.map((w, k) => <b key={k}><i style={{ height: `calc((100% - 17px) * ${(0.08 + 0.92 * (w / full)).toFixed(3)})` }} />{fmtPlate(w)}</b>)}
  </div>
}
