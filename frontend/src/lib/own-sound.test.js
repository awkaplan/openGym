import { afterEach, describe, expect, it } from 'vitest'
import { OWN_SOUND_TAIL_MS, _resetOwnSound, markOwnSound, ownSoundAt, queueOwnSound } from './own-sound.js'

afterEach(() => _resetOwnSound())

describe('own sound window', () => {
  it('is quiet until something plays', () => {
    expect(ownSoundAt(1000)).toBe(false)
  })

  it('covers a sound and the tail after it, and a later end pushes it out', () => {
    markOwnSound(5000)
    markOwnSound(3000)
    expect(ownSoundAt(4999 + OWN_SOUND_TAIL_MS)).toBe(true)
    expect(ownSoundAt(5000 + OWN_SOUND_TAIL_MS)).toBe(false)
  })

  it('a queued spoken cue waits for the one before it', () => {
    queueOwnSound(2000, 1000)
    queueOwnSound(2000, 1500)
    expect(ownSoundAt(4999 + OWN_SOUND_TAIL_MS)).toBe(true)
    expect(ownSoundAt(5000 + OWN_SOUND_TAIL_MS)).toBe(false)
  })
})
