#!/usr/bin/env node
/* Writes the demo profile (frontend/src/lib/demoSeed.js, the public demo's data) as a data folder
   the MCP server can read: db.json and state-demo.json. For the evaluation (mcp/evaluation.xml)
   and for trying the server without a real profile:

     node mcp/scripts/demo-data.mjs /tmp/opengym-demo
     OPENGYM_DATA=/tmp/opengym-demo node mcp/src/index.js

   The seed draws its numbers from a fixed seed but dates them back from "today", and an evening
   run adds the day's session: the clock is pinned to 2026-07-27 12:00 local before it is built, so
   every run writes the same profile and the evaluation's answers stay true. */
import fs from 'node:fs'
import path from 'node:path'

const PINNED = new Date(2026, 6, 27, 12, 0, 0).getTime()
const RealDate = Date
globalThis.Date = class extends RealDate {
  constructor(...a) { super(...(a.length ? a : [PINNED])) }
  static now() { return PINNED }
}

const out = process.argv[2]
if (!out) {
  console.error('usage: node mcp/scripts/demo-data.mjs <directory>')
  process.exit(2)
}
// The ids come from Math.random: a fixed sequence for them too, so the files are the same bytes.
const realRandom = Math.random
let seed = 20260727
Math.random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32)
const { buildDemoState } = await import('../../frontend/src/lib/demoSeed.js')
const state = { ...buildDemoState(), unit: 'kg' }
globalThis.Date = RealDate
Math.random = realRandom

fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'db.json'), JSON.stringify({ users: [{ id: 'demo', name: 'Demo' }], creds: [], subs: [], invites: [] }, null, 2))
fs.writeFileSync(path.join(out, 'state-demo.json'), JSON.stringify(state))
console.error(`[demo-data] wrote the demo profile to ${out} (${state.workouts.length} workouts, ${state.routines.length} routines)`)
