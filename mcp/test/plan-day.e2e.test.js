// plan_day and the per-exercise targets against the real api/server.js in a child process, on a temp
// data directory, read back off disk: what the server keeps. The point of running the real server:
// it puts back a slot key an unstamped writer left out (api/sync-stamps.js keepKeys), so a tempo,
// rep hold or pyramid taken away by deleting it would come back. Needs api/'s dependencies (`npm ci`
// in api/); without them it skips on a laptop and fails in CI, like log-workout.e2e.test.js.
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'api')
const HAVE_API = fs.existsSync(path.join(API, 'node_modules', '@simplewebauthn', 'server'))
if (!HAVE_API && process.env.CI) throw new Error('api/node_modules is missing: run `npm ci` in api/ before the MCP tests in CI')

const SECRET = crypto.randomBytes(32).toString('hex')
const UID = 'u_mcp_plan'
const payload = `${UID}:${Date.now() + 86400000}:0`
const TOKEN = payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('base64url')
const DOC = {
  unit: 'lb',
  routines: [
    { id: 'fa', name: 'Full Body A', ex: [{ id: '0043', sets: 3, reps: 10, weight: 233, mode: 'reps' }], _ts: 1000 },
    { id: 'fb', name: 'Full Body B', ex: [{ id: '0025', sets: 3, reps: 12, weight: 138, mode: 'reps' }], _ts: 1000 },
  ],
  week: { 1: ['fa'], 3: ['fb'], 5: ['fa'] },
  workouts: [], customEx: [], bodyweight: [], deleted: {}, edited: {},
  _rev: 3, _wid: 'w-seed', _ts: 1000,
}
// A date ahead that is not a Wednesday, where Full Body B is already the weekly plan (which a pick
// of it alone would leave as the weekly plan, as the Day sheet does).
const notWednesday = () => {
  const d = new Date()
  d.setDate(d.getDate() + 2)
  if (d.getDay() === 3) d.setDate(d.getDate() + 1)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

let child, dataDir, base, log = ''
const stored = () => JSON.parse(fs.readFileSync(path.join(dataDir, `state-${UID}.json`), 'utf8'))

describe.skipIf(!HAVE_API)('plan_day and exercise targets against the real api', () => {
  let tools, getWeekPlan
  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-mcp-plan-e2e-'))
    fs.writeFileSync(path.join(dataDir, 'secret'), SECRET, { mode: 0o600 })
    fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify({ users: [{ id: UID, name: 'Alex', created: new Date().toISOString() }], creds: [], subs: [], invites: [] }))
    fs.writeFileSync(path.join(dataDir, `state-${UID}.json`), JSON.stringify(DOC))
    child = spawn(process.execPath, ['server.js'], {
      cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PORT: '0', DATA_DIR: dataDir, ORIGIN: 'http://localhost:8080', RP_ID: 'localhost' },
    })
    child.stderr.on('data', d => { log += d })
    const port = await new Promise((resolve, reject) => {
      const give = setTimeout(() => reject(new Error('server never announced a port:\n' + log)), 20000)
      child.stdout.on('data', d => {
        log += d
        const m = /gym-api on :(\d+)/.exec(log)
        if (m) { clearTimeout(give); resolve(+m[1]) }
      })
      child.once('exit', code => { clearTimeout(give); reject(new Error(`server exited (${code}):\n${log}`)) })
    })
    base = `http://127.0.0.1:${port}`
    process.env.OPENGYM_DATA = dataDir
    process.env.OPENGYM_UID = UID
    tools = await import('../src/routine-tools.js')
    ;({ getWeekPlan } = await import('../src/tools.js'))
  }, 30000)
  afterAll(() => {
    child?.kill('SIGKILL')
    if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true })
  })

  const env = () => ({ OPENGYM_URL: base, OPENGYM_TOKEN: TOKEN })

  test('a date planned is stored, and get_week_plan reads it back as an override', async () => {
    const date = notWednesday()
    const res = await tools.planDayTool.handler({ date, routine_ids: ['fb'] }, { env: env() })
    expect(res).toMatchObject({ saved: true, after: { routine_ids: ['fb'], routine_names: ['Full Body B'] } })
    expect(stored().dayPlan[date]).toBe('fb')
    const plan = getWeekPlan.handler({ from: date, days: 1 })
    expect(plan.days[0]).toMatchObject({ date, routine_ids: ['fb'], planned_by: 'override' })
    const rest = await tools.planDayTool.handler({ date, rest: true }, { env: env() })
    expect(rest.after).toEqual({ rest: true })
    expect(stored().dayPlan[date]).toBe('rest')
  })

  test('tempo, rep hold and per-set targets are kept, and taken away they stay away', async () => {
    const set = await tools.updateRoutineTool.handler({ routine_id: 'fb', unit: 'lb', exercises: [{ exercise: '0025', tempo: '3-0-1-0', hold_sec: 2, pyramid: [10, 12, 12], pyramid_weight: [140, 135, 135], pyramid_rest_sec: [0, 150, 0] }] }, { env: env() })
    expect(set.saved).toBe(true)
    expect(stored().routines.find(r => r.id === 'fb').ex[0]).toMatchObject({ tempo: '3-0-1-0', repHold: 2, pyramid: [10, 12, 12], pyramidWeight: [140, 135, 135], pyramidRest: [0, 150, 0] })
    const cleared = await tools.updateRoutineTool.handler({ routine_id: 'fb', exercises: [{ exercise: '0025', tempo: '', hold_sec: 0, pyramid: [], sets: 3, reps: 12 }] }, { env: env() })
    expect(cleared.saved).toBe(true)
    const slot = stored().routines.find(r => r.id === 'fb').ex[0]
    expect(slot).toMatchObject({ sets: 3, reps: 12, tempo: '', repHold: 0, pyramid: [], pyramidWeight: [], pyramidRest: [] })
    expect(cleared.routine.exercises[0].tempo).toBeUndefined()
    expect(cleared.routine.exercises[0].hold_sec).toBeUndefined()
    expect(cleared.routine.exercises[0].pyramid).toBeUndefined()
  })
})
