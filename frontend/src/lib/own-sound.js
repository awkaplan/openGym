// When openGym itself is making a sound: its tones (lib/sound.js, the native end tone) and its
// spoken cues (lib/speech.js) play on the phone's music stream, the same one Android reports for
// Spotify. Rack mode's music row (lib/music-keys.js) does not read the stream while one of ours is
// playing, so music shows the row at once and a beep never does.

/** After a sound ends, how long the stream may still read as playing. */
export const OWN_SOUND_TAIL_MS = 2000

let until = 0

/** Our own sound plays until `endMs` (epoch ms). A later end pushes the window out. */
export function markOwnSound(endMs) {
  if (Number.isFinite(endMs) && endMs > until) until = endMs
}

/** Our own sound plays for `ms` more, after whatever is already queued (a spoken cue waits its turn). */
export function queueOwnSound(ms, now = Date.now()) {
  if (Number.isFinite(ms) && ms > 0) markOwnSound(Math.max(until, now) + ms)
}

/** Whether a reading of the music stream at `now` could be one of our own sounds. */
export const ownSoundAt = (now = Date.now()) => until > 0 && now < until + OWN_SOUND_TAIL_MS

/** Test seam. */
export function _resetOwnSound() { until = 0 }
