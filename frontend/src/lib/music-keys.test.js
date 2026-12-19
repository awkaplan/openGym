import { describe, expect, it } from 'vitest'
import { MUSIC_IDLE, SHOW_MS, ON_MS, OFF_MS, HOLD_MS, musicStep, musicPressed } from './music-keys.js'

// Feeds one reading a second, as the hook does: `pattern` is a string of 1 (music), 0 (quiet) and
// x (a reading left out while one of openGym's own sounds played, lib/own-sound.js).
const run = (pattern, s = MUSIC_IDLE, t0 = 1000) => {
  let t = t0
  for (const c of pattern) { s = musicStep(s, c === 'x' ? null : c === '1', t); t += 1000 }
  return { s, t }
}
const secs = ms => Math.ceil(ms / 1000)

describe('rack mode music row', () => {
  it('stays hidden while only openGym\'s own sounds play', () => {
    expect(run('0xxx000').s.shown).toBe(false)
    expect(run('00xxxxxxxx00').s.shown).toBe(false)             // a long spoken cue
    expect(run('1').s.shown).toBe(false)                        // one reading is not a run
  })

  it('shows as soon as music plays outside them, as playing: two readings', () => {
    expect(SHOW_MS).toBeLessThanOrEqual(1000)
    expect(run('0' + '1'.repeat(secs(SHOW_MS) + 1)).s).toMatchObject({ shown: true, playing: true })
    expect(run('11').s).toMatchObject({ shown: true, playing: true })
  })

  it('a reading left out, or a break, starts the run over', () => {
    expect(run('1x1').s.shown).toBe(false)
    expect(run('101').s.shown).toBe(false)
    expect(run('1x11').s.shown).toBe(true)
  })

  it('stays shown for the session once the music stops, its button turned to play', () => {
    const shown = run('1'.repeat(secs(SHOW_MS) + 1)).s
    expect(run('0', shown).s).toMatchObject({ shown: true, playing: true })   // not yet: a gap between songs
    const quiet = run('0'.repeat(secs(OFF_MS) + 1) + '0'.repeat(60), shown).s
    expect(quiet).toMatchObject({ shown: true, playing: false })
  })

  it('a tone while paused does not flip the button; music back for a while does', () => {
    const paused = run('1'.repeat(secs(SHOW_MS) + 1) + '000').s
    expect(paused.playing).toBe(false)
    expect(run('1', paused).s.playing).toBe(false)
    expect(run('xxxx0', paused).s.playing).toBe(false)
    expect(run('1'.repeat(secs(ON_MS) + 1), paused).s.playing).toBe(true)
  })

  it('our own sounds while music plays do not turn the button to play', () => {
    const playing = run('11').s
    expect(run('xxxxxx1', playing).s.playing).toBe(true)
  })

  it('play/pause flips the button at once and holds it while the music app catches up', () => {
    const { s: playing, t } = run('1'.repeat(secs(SHOW_MS) + 1))
    const tapped = musicPressed(playing, 'playPause', t)
    expect(tapped.playing).toBe(false)
    // the stream is still on for a moment after the tap: the button stays as told
    expect(run('11', tapped, t + 100).s.playing).toBe(false)
    // the tap did nothing (no music app to answer): the reading wins once the hold is over
    expect(run('1'.repeat(secs(HOLD_MS + ON_MS) + 1), tapped, t + 100).s.playing).toBe(true)
  })

  it('next and previous leave the button alone, and a tap before the row shows changes nothing', () => {
    const playing = run('1'.repeat(secs(SHOW_MS) + 1)).s
    expect(musicPressed(playing, 'next', 5)).toBe(playing)
    expect(musicPressed(playing, 'previous', 5)).toBe(playing)
    expect(musicPressed(MUSIC_IDLE, 'playPause', 5)).toBe(MUSIC_IDLE)
  })
})
