// Vitest setup, run before every test file (vite.config.js test.setupFiles).
//
// Node 24 and later ship a Web Storage of their own: `localStorage` sits on the global and is
// unusable unless node was started with --localstorage-file (undefined, or a getter that throws).
// Vitest's happy-dom environment does not overwrite a global that already exists, so a happy-dom
// test got Node's instead of happy-dom's and the first getItem threw: 565 failures on Node 26
// (#733). Node 22, which CI uses, has none, and nothing here changes anything there.
//
// The stand-in is happy-dom's own Storage, and the `Storage` global goes with it: the multi-tab
// and quota tests patch Storage.prototype.setItem, and Node's Storage class would leave that
// patch on a prototype nobody uses.
//
// happy-dom is imported only when a stand-in is needed: this file runs before every test file,
// and loading happy-dom into the ~500 node-environment files was a large share of the suite's
// time for nothing.

// `in`, not reading s.getItem: happy-dom binds a method onto the instance the first time it is
// read, and then a test that patches Storage.prototype.setItem (the multi-tab and quota tests)
// never sees the calls.
const usable = s => s != null && typeof s === 'object' && 'getItem' in s && 'setItem' in s
const KEYS = ['localStorage', 'sessionStorage']
const read = (g, key) => { try { return g[key] } catch { return null } }

// Only a DOM environment; a node-environment test that wants storage brings its own stub.
const needsStorage = g => typeof g.document !== 'undefined' && KEYS.some(key => !usable(read(g, key)))

const HappyStorage = needsStorage(globalThis) ? (await import('happy-dom')).Storage : undefined

export function ensureWebStorage(g = globalThis, Storage = HappyStorage) {
  if (!needsStorage(g)) return
  for (const key of KEYS) {
    if (usable(read(g, key))) continue
    Object.defineProperty(g, key, { value: new Storage(), configurable: true, writable: true })
    if (g.Storage !== Storage) Object.defineProperty(g, 'Storage', { value: Storage, configurable: true, writable: true })
  }
}

ensureWebStorage()
