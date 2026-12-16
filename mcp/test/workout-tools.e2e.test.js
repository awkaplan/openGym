// log_workout with routine_id, update_workout and delete_workout against the real api/server.js in a
// child process, on a temp data directory, read back off disk: what the server keeps. The point of
// running the real server: it puts back a key an unstamped writer like the MCP server leaves out
// (api/sync-stamps.js keepKeys), and records what such a writer removes (stampUnstamped), so a
// cleared note or failure mark must stay cleared and a deleted workout must stay deleted, here and
// on a phone that still holds it. Needs api/'s dependencies (`npm ci` in api/); without them it
// skips on a laptop and fails in CI, like log-workout.e2e.test.js.
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mergeStates } from '../../frontend/src/lib/sync-merge.ts'

const API = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'api')
const HAVE_API = fs.existsSync(path.join(API, 'node_modules', '@simplewebauthn', 'server'))
if (!HAVE_API && process.env.CI) throw new Error('api/node_modules is missing: run `npm ci` in api/ before the MCP tests in CI')

const SECRET = crypto.randomBytes(32).toString('hex')
const UID = 'u_mcp_workouts'
const payload = `${UID}:${Date.now() + 86400000}:0`
const TOKEN = payload + '.' + crypto.createHmac('sha256', SECRET).update(payload).digest('base64url')
const iso = days => { const d = new Date(); d.setDate(d.getDate() - days); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }
const at = (d, hhmm) => new Date(`${d}T${hhmm}:00`).getTime()
const LAST_WEEK = iso(7)
// A session the app logged: a warm-up, a set to failure ticked at a time, a note on the session.
const LOGGED = {
  id: 'w_app', d: LAST_WEEK, start: at(LAST_WEEK, '18:00'), end: at(LAST_WEEK, '19:00'), name: 'Bench', note: 'felt off',
  routineIds: [], routineId: null, prs: ['0025'], vol: 500, _ts: 1000,
  entries: [{ id: '0025', topW: 100, target: null, note: 'elbow', sets: [
    { w: 40, r: 10, done: true, phase: 'warmup', at: at(LAST_WEEK, '18:05') },
    { w: 100, r: 5, done: true, failure: true, at: at(LAST_WEEK, '18:10'), tag: 'red' },
  ] }],
}
const DOC = {
  unit: 'kg',
  routines: [{ id: 'rp', name: 'Push Day', ex: [{ id: '0025', sets: 3, reps: 5, weight: 60, mode: 'reps' }, { id: '0426', sets: 3, reps: 10, weight: 20, mode: 'reps' }], _ts: 1000 }],
  week: {}, workouts: [LOGGED], customEx: [], bodyweight: [], exWeights: { '0025': { w: 100, d: LAST_WEEK } }, deleted: {}, edited: {},
  _rev: 3, _wid: 'w-seed', _ts: 1000,
}

let child, dataDir, base, log = ''
const stored = () => JSON.parse(fs.readFileSync(path.join(dataDir, `state-${UID}.json`), 'utf8'))

describe.skipIf(!HAVE_API)('routine sessions, corrections and deletions against the real api', () => {
  let logWorkout, updateWorkoutTool, deleteWorkoutTool
  beforeAll(async () => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gym-mcp-workouts-e2e-'))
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
    ;({ logWorkout } = await import('../src/write-tools.js'))
    ;({ updateWorkoutTool, deleteWorkoutTool } = await import('../src/workout-tools.js'))
  }, 30000)
  afterAll(() => {
    child?.kill('SIGKILL')
    if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true })
  })

  const env = () => ({ OPENGYM_URL: base, OPENGYM_TOKEN: TOKEN })

  test('log_workout with routine_id is stored as the routine\'s session, per-side sets as the app keeps them', async () => {
    const res = await logWorkout.handler({ date: iso(1), routine_id: 'rp', exercises: [
      { exercise: '0025', sets: [{ reps: 5, weight: 60 }, { reps: 5, weight: 60 }] },
      { exercise: 'dumbbell lunge', sets: [{ weight: 10, left: { reps: 10 }, right: { reps: 9 } }] },
    ] }, { env: env() })
    expect(res).toMatchObject({ logged: true, routine_id: 'rp', routine_name: 'Push Day', name: 'Push Day' })
    expect(res.exercises[0].routine_slot).toBe(true)
    expect(res.exercises[1]).toMatchObject({ added_to_routine: true })
    expect(res.exercises[1].sets[0]).toMatchObject({ reps: 19, left: { reps: 10, weight: 10 }, right: { reps: 9, weight: 10 } })
    const w = stored().workouts.find(x => x.id === res.workout_id)
    expect(w).toMatchObject({ routineIds: ['rp'], routineId: 'rp' })
    expect(w.entries[0]).toMatchObject({ id: '0025', rid: 'rp', planned: { sets: 3, reps: 5, weight: 60 } })
    expect(w.entries[1]).toMatchObject({ rid: 'rp', target: { side: true } })
    expect(w.entries[1].sets[0].sides).toMatchObject({ L: { r: 10, w: 10, done: true }, R: { r: 9, w: 10, done: true } })
    const unknown = await logWorkout.handler({ routine_id: 'nope', exercises: [{ exercise: '0025', sets: [{ reps: 5, weight: 60 }] }] }, { env: env() })
    expect(unknown).toMatchObject({ logged: false, problems: [{ field: 'routine_id', candidates: [{ id: 'rp', name: 'Push Day' }] }] })
  })

  test('cleared and restated stay that way: no note, no failure mark, the warm-up a work set', async () => {
    const preview = await updateWorkoutTool.handler({ workout_id: 'w_app', note: '', name: 'Heavy bench', dry_run: true, replace_sets: [
      { exercise: 'bench press', note: '', sets: [{ reps: 10, weight: 60 }, { reps: 6, weight: 100 }] },
    ] }, { env: env() })
    expect(preview).toMatchObject({ saved: false, dry_run: true, would_save: { changed: ['sets', 'name', 'note'] } })
    expect(stored().workouts.find(x => x.id === 'w_app').note).toBe('felt off')
    const res = await updateWorkoutTool.handler({ workout_id: 'w_app', note: '', name: 'Heavy bench', expected_revision: preview.revision, replace_sets: [
      { exercise: 'bench press', note: '', sets: [{ reps: 10, weight: 60 }, { reps: 6, weight: 100 }] },
    ] }, { env: env() })
    expect(res).toMatchObject({ saved: true, changed: ['sets', 'name', 'note'] })
    const w = stored().workouts.find(x => x.id === 'w_app')
    expect(w.name).toBe('Heavy bench')
    expect(w.note).toBeUndefined()
    expect(w.entries[0].note).toBeUndefined()
    // What the sets stopped being, kept off; what they still are (their tick times, the tag), kept.
    expect(w.entries[0].sets).toEqual([
      { w: 60, r: 10, done: true, phase: 'work', at: LOGGED.entries[0].sets[0].at },
      { w: 100, r: 6, done: true, failure: false, at: LOGGED.entries[0].sets[1].at, tag: 'red' },
    ])
    expect(w.vol).toBe(60 * 10 + 100 * 6)
    // Moved: kept on the day and time it was given, its length the same.
    const moved = await updateWorkoutTool.handler({ workout_id: 'w_app', date: iso(8), start: '07:30' }, { env: env() })
    expect(moved).toMatchObject({ saved: true, changed: ['date'] })
    const m = stored().workouts.find(x => x.id === 'w_app')
    expect(m.d).toBe(iso(8))
    expect(m.start).toBe(at(iso(8), '07:30'))
    expect(m.end - m.start).toBe(60 * 60000)
  })

  test('deleted stays deleted: on the server, and on a phone that still has it when it syncs', async () => {
    const phone = stored()
    expect(phone.workouts.some(x => x.id === 'w_app')).toBe(true)
    const refused = await deleteWorkoutTool.handler({ workout_id: 'w_app' }, { env: env() })
    expect(refused.problems[0].field).toBe('confirm')
    const preview = await deleteWorkoutTool.handler({ workout_id: 'w_app', dry_run: true }, { env: env() })
    expect(preview).toMatchObject({ saved: false, dry_run: true, would_save: { deleted: { workout_id: 'w_app', name: 'Heavy bench' } } })
    const stale = await deleteWorkoutTool.handler({ workout_id: 'w_app', confirm: true, expected_revision: preview.revision - 1 }, { env: env() })
    expect(stale).toMatchObject({ saved: false, conflict: true })
    expect(stored().workouts.some(x => x.id === 'w_app')).toBe(true)
    const res = await deleteWorkoutTool.handler({ workout_id: 'w_app', confirm: true, expected_revision: preview.revision }, { env: env() })
    expect(res).toMatchObject({ saved: true, deleted: { workout_id: 'w_app' } })
    const after = stored()
    expect(after.workouts.some(x => x.id === 'w_app')).toBe(false)
    // The removal is on record, for the devices that sync after it.
    expect(after.deleted.workouts.w_app).toBeGreaterThan(0)
    // A phone offline since before the delete merges the server's copy and drops it too.
    const merged = mergeStates(phone, after)
    expect(merged.workouts.some(x => x.id === 'w_app')).toBe(false)
    // The workout logged as the routine's is still there.
    expect(after.workouts.some(x => (x.routineIds || []).includes('rp'))).toBe(true)
  })
})
