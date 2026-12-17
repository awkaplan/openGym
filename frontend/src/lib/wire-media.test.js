import { describe, expect, it } from 'vitest'
import { deflateSync, inflateSync } from 'node:zlib'
import { EXIDX, imgSrc, gifSrc, registerCustom, wireScriptOf, wireStillSrc } from './exercises.ts'
import { EXERCISES } from './wire/catalog.ts'
import { encodePNG, rasterStill } from './wire/raster.ts'
import { printPictureSource } from './print-pictures.js'
import { planMediaUrls } from './media-prefetch.js'

// The wireframe figure plays what has a script and the catalogue's media stays everywhere else.
describe('which exercises the wireframe figure plays', () => {
  it('names only catalogue exercises, so a script can never shadow your own', () => {
    for (const id of Object.keys(EXERCISES)) {
      if (id === 'bayesian-cable-curl') continue // not in the catalogue: matched by name instead
      expect(EXIDX[id], id).toBeTruthy()
      expect(EXIDX[id].gif, id).toBeTruthy()
    }
  })

  it('plays a scripted catalogue exercise and leaves the rest to the catalogue', () => {
    expect(wireScriptOf(EXIDX['0043'])?.id).toBe('barbell-back-squat')
    const plain = Object.values(EXIDX).find(ex => ex.gif && !EXERCISES[ex.id])
    expect(wireScriptOf(plain)).toBeNull()
    expect(imgSrc(plain)).toMatch(/^exercise-media\/still\//)
  })

  it('names its own stills, and leaves the catalogue files for the watches and the media checks', () => {
    expect(wireStillSrc(EXERCISES['0043'])).toBe('wire/still/barbell-back-squat.png')
    expect(wireStillSrc(EXERCISES['0043'], 'print')).toBe('wire/print/barbell-back-squat.png')
    expect(imgSrc(EXIDX['0043'])).toMatch(/^exercise-media\/still\//)
    expect(gifSrc(EXIDX['0043'])).toMatch(/^exercise-media\/clip\//)
  })

  it('matches your own exercise by name, unless it has a picture or a link of its own', () => {
    registerCustom([
      { id: 'c-bayes', n: 'Bayesian curl', custom: true },
      { id: 'c-bayes-photo', n: 'Bayesian curl', custom: true, media: { kind: 'image', hash: 'h' } },
      { id: 'c-bayes-link', n: 'Bayesian curl', custom: true, url: 'https://youtu.be/abc' },
      { id: 'c-copy', n: 'My squat', custom: true, mediaFrom: '0043' },
      { id: 'c-other', n: 'Something else', custom: true },
    ])
    expect(wireScriptOf(EXIDX['c-bayes'])?.id).toBe('bayesian-cable-curl')
    expect(wireScriptOf(EXIDX['c-bayes-photo'])).toBeNull()
    expect(wireScriptOf(EXIDX['c-bayes-link'])).toBeNull()
    expect(wireScriptOf(EXIDX['c-copy'])?.id).toBe('barbell-back-squat')
    expect(wireScriptOf(EXIDX['c-other'])).toBeNull()
    registerCustom([])
  })
})

describe('the places that need a picture file', () => {
  it('prints the figure’s own still, dark on white', () => {
    expect(printPictureSource({}, '0043')).toEqual({ kind: 'wire', url: 'wire/print/barbell-back-squat.png' })
    const plain = Object.values(EXIDX).find(ex => ex.img && !EXERCISES[ex.id])
    expect(printPictureSource({}, plain.id).kind).toBe('catalogue')
  })

  it('keeps the figure’s print still offline, and none of the catalogue files nobody sees', () => {
    const urls = planMediaUrls({ routines: [{ ex: [{ id: '0043' }] }] }, 'https://gym.example/')
    expect(urls).toEqual(['https://gym.example/wire/print/barbell-back-squat.png'])
  })

  it('draws a still the same every time, as a PNG of the size asked for', () => {
    const script = EXERCISES['0043']
    const a = rasterStill(script, { size: 64 }), b = rasterStill(script, { size: 64 })
    expect(a).toEqual(b)
    expect(a.length).toBe(64 * 64 * 4)
    // The figure is there: some pixels are well away from the background.
    let lit = 0
    for (let i = 0; i < a.length; i += 4) if (a[i + 1] > 100) lit++
    expect(lit).toBeGreaterThan(50)
    const png = encodePNG(a, 64, 64, r => deflateSync(r))
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    const view = new DataView(png.buffer, png.byteOffset)
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([64, 64])
    // IDAT holds 64 rows of a filter byte and 64 RGB pixels.
    const len = view.getUint32(33)
    expect(inflateSync(png.subarray(41, 41 + len)).length).toBe(64 * (64 * 3 + 1))
  })
})
