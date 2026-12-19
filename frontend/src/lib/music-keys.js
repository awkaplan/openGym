// Music controls in rack mode (views/FollowAlong.jsx), in the Android app: play/pause, next and
// previous for whatever app holds the music (Spotify, YouTube Music, a podcast app), sent the way a
// headset's buttons are (MusicKeysPlugin.java). No account and no permission. Settings → Workout →
// "Music controls in rack mode" (S.rackMusic, on unless false) turns the row off.
//
// The row shows once music plays and then stays for the rest of that rack mode session, so a pause
// from it (or from the headphones) can be resumed. All Android tells an app without notification
// access is whether anything plays on the music stream right now, and openGym's own tones and
// spoken cues play there too: so a reading taken while one of ours plays (lib/own-sound.js) is
// left out, and the stream playing outside them is music. The iPhone gives no app a way to control
// another app's music, and the web none at all; neither shows the row.
import { useEffect, useState } from 'react'
import { platformNow } from './platform-now.js'
import { ownSoundAt } from './own-sound.js'

export const musicKeysSupported = () => platformNow() === 'android'

/** How long the music stream has to play, outside our own sounds, before the row shows: two
 *  readings in a row. */
export const SHOW_MS = 1000
/** Once shown, how long a run takes to flip the button: music (back) on, or gone quiet. */
export const ON_MS = 2000
export const OFF_MS = 1500
/** After a tap on play/pause, the button keeps what it was told while the music app catches up. */
export const HOLD_MS = 2500
export const POLL_MS = 1000

export const MUSIC_IDLE = Object.freeze({ shown: false, playing: false, active: false, since: 0, holdUntil: 0 })

/** One reading of the music stream (`active`, at `now` ms) folded into the row's state. `active`
 *  null is a reading left out (one of our own sounds played): the run starts again after it. */
export function musicStep(s, active, now) {
  if (active == null) return s.since ? { ...s, since: 0 } : s
  const since = s.since && active === s.active ? s.since : now
  const run = now - since
  const next = { ...s, active, since }
  if (!s.shown) return active && run >= SHOW_MS ? { ...next, shown: true, playing: true } : next
  if (now < s.holdUntil) return next
  if (active && !s.playing && run >= ON_MS) return { ...next, playing: true }
  if (!active && s.playing && run >= OFF_MS) return { ...next, playing: false }
  return next
}

/** A tap on the row: play/pause flips the button at once; next and previous change nothing here. */
export function musicPressed(s, key, now) {
  if (key !== 'playPause' || !s.shown) return s
  return { ...s, playing: !s.playing, holdUntil: now + HOLD_MS }
}

// Registered once, kept inside an object: a Capacitor plugin proxy answers `then` with a native call
// that never settles, so a promise resolved with the bare proxy would hang (#42).
let pluginP = null
const plugin = () => pluginP || (pluginP = (async () => {
  const { registerPlugin } = await import('@capacitor/core')
  return { p: registerPlugin('MusicKeys') }
})().catch(() => null))

/** `{ playing, press(key) }` once music has played in this rack mode session, else null. Reads the
 *  music stream every second while `enabled` and the screen is up; an APK from before the plugin
 *  stops at the first reading and never shows the row. */
export function useMusic(enabled) {
  const on = !!enabled && musicKeysSupported()
  const [s, setS] = useState(MUSIC_IDLE)
  useEffect(() => {
    if (!on) return undefined
    let stop = false
    const read = async () => {
      const h = await plugin()
      if (stop) return
      try {
        if (!h) throw new Error('no plugin')
        const r = await h.p.active()
        const now = Date.now()
        if (!stop) setS(prev => musicStep(prev, ownSoundAt(now) ? null : !!r?.music, now))
      } catch {
        stop = true
        clearInterval(id)
      }
    }
    const id = setInterval(read, POLL_MS)
    read()
    return () => { stop = true; clearInterval(id); setS(MUSIC_IDLE) }
  }, [on])
  if (!on || !s.shown) return null
  return {
    playing: s.playing,
    press: key => {
      setS(prev => musicPressed(prev, key, Date.now()))
      plugin().then(h => h?.p.press({ key })).catch(() => {})
    },
  }
}
