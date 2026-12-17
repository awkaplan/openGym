import { useEffect, useRef, useState } from 'react'
import { mount } from '../lib/wire/index.ts'
import { useStore } from '../store/useStore.js'
import { t, exerciseNameFor } from '../lib/i18n.js'
import { nameIn } from '../lib/a11y-name.js'
import { exerciseNameText } from '../lib/format.ts'
import { reducedMotion } from '../lib/seasonal.js'
import { useAnimSources } from './Animations.jsx'
import Icon from './Icon.jsx'

// The wireframe figure (lib/wire) in place of the catalogue's animation, for an exercise that has a
// script (lib/exercises.ts wireScriptOf). Media.jsx and its Thumb choose it; everything without a
// script keeps the catalogue's media. Always the brand's green on near-black, like its stills
// (scripts/wire-stills.mjs), whatever the theme: it is a picture of the movement, as the
// catalogue's animations are pictures on white.
export const WIRE_GREEN = '#a3e635'

// A player on a canvas for as long as it is mounted; options follow without a remount.
function useWirePlayer(script, opts) {
  const ref = useRef(null)
  const player = useRef(null)
  const latest = useRef(opts)
  latest.current = opts
  useEffect(() => {
    const el = ref.current
    if (!el || !script) return
    player.current = mount(el, script, latest.current)
    return () => { player.current?.destroy(); player.current = null }
  }, [script])
  const key = JSON.stringify(opts)
  useEffect(() => { player.current?.update(latest.current) }, [key])
  return ref
}

// The big one: a tap pauses and plays it, the workout view can make it small or hide it (the same
// gifSize setting as the catalogue's animation), and the store apps' "Still only" shows the still.
// It opens paused on the still frame when the system asks for reduced motion; a tap plays it.
export function WireMedia({ ex, script, id, compact, minimizable, sayAs }) {
  const [playing, setPlaying] = useState(() => !reducedMotion())
  const [tapped, setTapped] = useState(false)
  const gifSize = useStore(s => s.S.gifSize)
  const update = useStore(s => s.update)
  const still = useAnimSources(ex, null).still
  const mini = minimizable && gifSize === 'mini'
  const small = compact || mini
  const ref = useWirePlayer(script, {
    color: WIRE_GREEN, still, paused: !playing, ignoreReducedMotion: tapped && playing,
    trace: !small, joints: !small,
  })
  if (minimizable && gifSize === 'off') return null
  const onTap = () => { if (still) return; setTapped(true); setPlaying(p => !p) }
  const toggleSize = e => { e.stopPropagation(); update(s => { s.gifSize = mini ? 'full' : 'mini' }) }
  return (
    <div className={'exmedia wire' + (compact ? ' compact' : '') + (mini ? ' mini' : '')} id={id} onClick={onTap}>
      <canvas ref={ref} className="wirecv" role="img" aria-label={exerciseNameFor(ex)} />
      {minimizable && (
        <button className="giftoggle" aria-label={nameIn(sayAs || exerciseNameText(ex), mini ? t('Expand') : t('Minimize'))} onClick={toggleSize}>
          <Icon name={mini ? 'expand' : 'minimize'} />{mini ? t('Expand') : t('Minimize')}
        </button>
      )}
      {!mini && !still && (
        <span className="gifhint" role="button" tabIndex={0} aria-label={playing ? t('Pause animation') : t('Play animation')}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onTap() } }}>
          <Icon name={playing ? 'pause' : 'play'} />{playing ? t('tap to pause') : t('tap to play')}
        </span>
      )}
    </div>
  )
}

// The small one, where lists showed the still: it moves too, at a lower frame rate, and sleeps while
// scrolled out of view (the player's own observer). "Still only" and reduced motion keep it still.
export function WireThumb({ ex, script }) {
  const still = useAnimSources(ex, null).still
  const ref = useWirePlayer(script, { color: WIRE_GREEN, still, trace: false, joints: false, maxFps: 24 })
  return <canvas ref={ref} className="thumb wire-thumb" aria-hidden="true" />
}
