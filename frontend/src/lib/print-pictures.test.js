// The pictures on a printed plan (#817): which file, the licence's size limit, the deadline, and
// the fallback to text. No real media file is read here: fetch, the store and the decode are
// stand-ins, and the bytes are a few placeholder bytes.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EXIDX } from './exercises.ts'
import {
  printPictureSource, loadPrintPictures, printedExerciseIds, isPrintPicture, PLACEHOLDER_PICTURE,
  PRINT_PICTURE_MAX_PX, readPrintPictures, writePrintPictures, PRINT_PICTURES_KEY,
} from './print-pictures.js'

// The push-up, the 3/4 sit-up and the dumbbell bench press: exercises the wireframe figure does not
// play yet, so their pictures are the catalogue's (the last describe has the figure's).
const S = {
  unit: 'kg', week: {},
  routines: [
    { id: 'a', name: 'A', ex: [{ id: '0662', sets: 3, reps: 5 }, { id: '0001', sets: 3, reps: 8 }] },
    { id: 'b', name: 'B', ex: [{ id: '0001', sets: 3, reps: 8 }, { id: '0289', sets: 3, reps: 10 }] },
  ],
}
const okFetch = () => vi.fn(async () => ({ ok: true, blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' }) }))
const size = (w, h) => async () => ({ width: w, height: h })
const HASH = 'a'.repeat(64)
const PHASH = 'b'.repeat(64)
const custom = (media) => ({ id: 'c_mine', n: 'my move', custom: true, bp: 'chest', ...(media ? { media } : {}) })

afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.resetModules(); vi.doUnmock('./mobile.js') })

describe('printPictureSource', () => {
  it('is the catalogue still, never an animation', () => {
    const src = printPictureSource(S, '0662')
    expect(src.kind).toBe('catalogue')
    expect(src.url).toMatch(/^exercise-media\/still\/[^/]+\.webp$/)
    expect(src.url).not.toMatch(/clip|anim-|\.mp4|\.gif/)
  })

  it('takes the drawing of the figure the profile shows', () => {
    const id = Object.keys(EXIDX).find(k => EXIDX[k].fv)
    expect(printPictureSource({ ...S, exFigure: 'female' }, id).url).toBe(`exercise-media/still/${EXIDX[id].fv}.webp`)
  })

  it('in the phone app with larger built-in animations, still picks the 180 px still', async () => {
    vi.resetModules()
    vi.stubEnv('VITE_BUILTIN_CLIP_PX', '1080')
    vi.stubEnv('VITE_CLIP_EXT', 'webp')
    vi.doMock('./mobile.js', async orig => ({ ...await orig(), MOBILE: true }))
    const pics = await import('./print-pictures.js')
    const { gifSrc, EXIDX: idx } = await import('./exercises.ts')
    const src = pics.printPictureSource(S, '0662', idx)
    expect(src.url).toMatch(/^exercise-media\/still\//)
    expect(gifSrc(idx['0662'])).toMatch(/clip\/.*\.webp$/)   // the animation path the app shows is another file
    expect(src.url).not.toBe(gifSrc(idx['0662']))
  })

  it('a custom exercise prints its poster, a small photo itself, a link or nothing not at all', () => {
    const poster = { hash: PHASH, mime: 'image/webp', size: 2000, width: 480, height: 360 }
    const video = { kind: 'video', hash: HASH, mime: 'video/mp4', size: 5e6, width: 1920, height: 1080, poster }
    const photo = { kind: 'image', hash: HASH, mime: 'image/jpeg', size: 300000, width: 1200, height: 900 }
    const huge = { ...photo, size: 9e6 }
    expect(printPictureSource(S, 'x', { x: custom(video) })).toEqual({ kind: 'custom', file: poster })
    expect(printPictureSource(S, 'x', { x: custom(photo) }).file.hash).toBe(HASH)
    expect(printPictureSource(S, 'x', { x: custom(huge) })).toBeNull()
    expect(printPictureSource(S, 'x', { x: custom() })).toBeNull()
    expect(printPictureSource(S, 'nope')).toBeNull()
  })
})

describe('the wireframe figure on paper', () => {
  const W = { unit: 'kg', week: {}, routines: [{ id: 'w', name: 'W', ex: [{ id: '0025', sets: 3, reps: 5 }, { id: '0289', sets: 3, reps: 10 }] }] }
  it('prints its own still, dark on white, for an exercise it plays', () => {
    expect(printPictureSource(W, '0025')).toEqual({ kind: 'wire', url: 'wire/print/barbell-bench-press.png' })
  })
  it('loads it with the catalogue stills, as a PNG, under no catalogue size limit', async () => {
    const fetchImpl = okFetch()
    const out = await loadPrintPictures(W, { fetchImpl, decode: size(360, 360) })
    // The catalogue's 360 px file is refused; the figure's own picture is not.
    expect(Object.keys(out)).toEqual(['0025'])
    expect(fetchImpl.mock.calls.map(([u]) => u).sort()).toEqual(['exercise-media/still/' + EXIDX['0289'].img, 'wire/print/barbell-bench-press.png'].sort())
  })
})

describe('loadPrintPictures', () => {
  it('loads each printed exercise once, as a data URL', async () => {
    const fetchImpl = okFetch()
    const out = await loadPrintPictures(S, { fetchImpl, decode: size(180, 180) })
    expect(Object.keys(out).sort()).toEqual(['0001', '0289', '0662'])
    expect(fetchImpl).toHaveBeenCalledTimes(3)
    for (const v of Object.values(out)) expect(isPrintPicture(v)).toBe(true)
    expect(fetchImpl.mock.calls.every(([u]) => u.startsWith('exercise-media/still/'))).toBe(true)
  })

  it('only one routine\'s exercises for a routine printout', async () => {
    expect(printedExerciseIds(S, 'a')).toEqual(['0662', '0001'])
    const out = await loadPrintPictures(S, { routineId: 'a', fetchImpl: okFetch(), decode: size(180, 180) })
    expect(Object.keys(out).sort()).toEqual(['0001', '0662'])
  })

  it(`refuses a catalogue file larger than ${PRINT_PICTURE_MAX_PX} px`, async () => {
    expect(await loadPrintPictures(S, { fetchImpl: okFetch(), decode: size(360, 360) })).toEqual({})
    expect(await loadPrintPictures(S, { fetchImpl: okFetch(), decode: size(180, 181) })).toEqual({})
  })

  it('leaves out what fails, does not decode or is not there', async () => {
    let n = 0
    const fetchImpl = vi.fn(async url => {
      n++
      if (url.includes(EXIDX['0662'].img.replace(/\..*$/, ''))) throw new Error('offline')
      return n % 2 ? { ok: false } : { ok: true, blob: async () => new Blob([new Uint8Array([1])]) }
    })
    const out = await loadPrintPictures(S, { fetchImpl, decode: async () => null })
    expect(out).toEqual({})
  })

  it('stops waiting at the deadline and keeps what came in', async () => {
    const fetchImpl = vi.fn(url => url.includes(EXIDX['0662'].img.replace(/\..*$/, ''))
      ? Promise.resolve({ ok: true, blob: async () => new Blob([new Uint8Array([1])]) })
      : new Promise(() => {}))
    const out = await loadPrintPictures(S, { fetchImpl, decode: size(180, 180), timeoutMs: 50 })
    expect(Object.keys(out)).toEqual(['0662'])
  })

  it('reads a custom photo from the local store, whatever its size in px', async () => {
    const photo = { kind: 'image', hash: HASH, mime: 'image/jpeg', size: 3, width: 1200, height: 900 }
    const S2 = { ...S, routines: [{ id: 'c', name: 'C', ex: [{ id: 'x', sets: 3, reps: 8 }] }] }
    const store = { get: vi.fn(async () => ({ blob: new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' }) })) }
    const fetchImpl = vi.fn()
    const out = await loadPrintPictures(S2, { store, fetchImpl, decode: size(1200, 900), index: { x: custom(photo) } })
    expect(store.get).toHaveBeenCalledWith(HASH)
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(out.x).toMatch(/^data:image\/jpeg;base64,/)
  })

  it('the placeholder fills every picture without loading anything', async () => {
    const fetchImpl = vi.fn()
    const out = await loadPrintPictures(S, { placeholder: true, fetchImpl })
    expect(Object.values(out)).toEqual([PLACEHOLDER_PICTURE, PLACEHOLDER_PICTURE, PLACEHOLDER_PICTURE])
    expect(fetchImpl).not.toHaveBeenCalled()
    expect(isPrintPicture(PLACEHOLDER_PICTURE)).toBe(true)
  })
})

describe('the "With pictures" switch', () => {
  it('is on until this device turns it off, and survives storage that throws', () => {
    const mem = new Map()
    const storage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) }
    expect(readPrintPictures(storage)).toBe(true)
    writePrintPictures(false, storage)
    expect(mem.get(PRINT_PICTURES_KEY)).toBe('0')
    expect(readPrintPictures(storage)).toBe(false)
    const broken = { getItem() { throw new Error('denied') }, setItem() { throw new Error('denied') } }
    expect(readPrintPictures(broken)).toBe(true)
    expect(() => writePrintPictures(true, broken)).not.toThrow()
  })

  it('only image data: URLs count as pictures', () => {
    expect(isPrintPicture('data:image/webp;base64,AAA')).toBe(true)
    expect(isPrintPicture('exercise-media/still/x.webp')).toBe(false)
    expect(isPrintPicture('javascript:alert(1)')).toBe(false)
    expect(isPrintPicture('data:text/html,<b>')).toBe(false)
  })
})
