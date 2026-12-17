// The wireframe figure's stills as PNG files (src/lib/wire/raster.ts), for what needs a picture
// file rather than the animation: the workout card on the lock screen and the printout.
//   wire/still/<script id>.png  180 px, green on near-black: the card, and the app's own fallback
//   wire/print/<script id>.png  180 px, dark green on white, so a printout does not spend the ink
// Written into every build (web and phone) and made on request by the dev server. They are
// openGym's own drawings, not catalogue media, so the media licence's rules do not apply to them.
import { deflateSync } from 'node:zlib'
import { EXERCISES } from '../src/lib/wire/catalog.ts'
import { encodePNG, rasterStill } from '../src/lib/wire/raster.ts'

const SIZE = 180
const KINDS = {
  still: { color: '#a3e635', background: '#08090c' },
  print: { color: '#3f6212', background: '#ffffff', glow: false },
}

const scripts = () => {
  const byId = new Map()
  for (const s of Object.values(EXERCISES)) byId.set(s.id, s)
  return byId
}

function png(script, kind) {
  const rgba = rasterStill(script, { size: SIZE, ...KINDS[kind] })
  return Buffer.from(encodePNG(rgba, SIZE, SIZE, raw => deflateSync(raw, { level: 9 })))
}

export function wireStills() {
  return {
    name: 'opengym-wire-stills',
    configureServer(server) {
      const byId = scripts()
      server.middlewares.use((req, res, next) => {
        const m = /^\/wire\/(still|print)\/([a-z0-9-]+)\.png(?:\?|$)/.exec(req.url || '')
        const script = m && byId.get(m[2])
        if (!m) return next()
        if (!script) { res.statusCode = 404; return res.end() }
        res.setHeader('Content-Type', 'image/png')
        res.end(png(script, m[1]))
      })
    },
    generateBundle() {
      for (const [id, script] of scripts()) {
        for (const kind of Object.keys(KINDS)) {
          this.emitFile({ type: 'asset', fileName: `wire/${kind}/${id}.png`, source: png(script, kind) })
        }
      }
    },
  }
}
