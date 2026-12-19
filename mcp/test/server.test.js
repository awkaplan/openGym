// The server shell (server.js) as a client sees it over MCP: every tool's title and annotations,
// structuredContent beside the text, unknown arguments named, and the size guard.
import { describe, test, expect, beforeAll, afterAll, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { buildDemoState } from '../../frontend/src/lib/demoSeed.js'
import { _seedStateForTests } from '../src/state.js'
import { buildServer, ALL_TOOLS, TOOL_TITLES, TOOL_NEEDS, CHARACTER_LIMIT, toolAllowed, annotationsOf } from '../src/server.js'

let client, server
const call = async (name, args = {}) => client.callTool({ name, arguments: args })

beforeAll(async () => {
  vi.useFakeTimers({ now: new Date('2026-07-27T12:00:00'), toFake: ['Date'] })
  _seedStateForTests({ ...buildDemoState(), unit: 'kg' })
  server = buildServer()
  client = new Client({ name: 'server-test', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(b), client.connect(a)])
})
afterAll(async () => {
  await client.close()
  await server.close()
  vi.useRealTimers()
})

describe('the tool list', () => {
  test('every tool has a title, a description and all four annotations', async () => {
    const { tools } = await client.listTools()
    expect(tools.map(t => t.name).sort()).toEqual(ALL_TOOLS.map(t => t.name).sort())
    for (const t of tools) {
      expect(t.title, t.name).toBe(TOOL_TITLES[t.name])
      expect(t.description.length, t.name).toBeGreaterThan(40)
      for (const k of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) expect(typeof t.annotations[k], `${t.name}.${k}`).toBe('boolean')
      expect(t.annotations.openWorldHint).toBe(false)
    }
  })
  test('reads are read-only; writes are not, and the ones that take something away say so', async () => {
    const byName = Object.fromEntries((await client.listTools()).tools.map(t => [t.name, t.annotations]))
    expect(byName.list_workouts).toMatchObject({ readOnlyHint: true, destructiveHint: false })
    expect(byName.create_routine).toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: false })
    for (const name of ['update_routine', 'delete_routine', 'plan_day']) expect(byName[name], name).toMatchObject({ readOnlyHint: false, destructiveHint: true })
  })
  test('plan_day needs Plans at "Change directly" on a scoped token', () => {
    expect(TOOL_NEEDS.plan_day).toEqual(['plans', 'apply'])
    expect(toolAllowed('plan_day', { plans: 'view' })).toBe(false)
    expect(toolAllowed('plan_day', { plans: 'apply' })).toBe(true)
  })
})

describe('answers', () => {
  test('structuredContent is the same answer as the text', async () => {
    const res = await call('list_routines')
    expect(res.isError).toBeFalsy()
    expect(res.structuredContent).toEqual(JSON.parse(res.content[0].text))
    expect(res.structuredContent.routines.length).toBeGreaterThan(0)
  })
  test('a read refuses an argument it does not know instead of quietly answering without it', async () => {
    const res = await call('list_workouts', { limt: 3 })
    expect(res.isError).toBe(true)
    expect(res.content[0].text).toMatch(/EUNKNOWNFIELD: list_workouts does not know this field: limt/)
  })
  test('list_workouts pages with offset', async () => {
    const first = (await call('list_workouts', { limit: 2 })).structuredContent
    expect(first).toMatchObject({ offset: 0, returned_count: 2, has_more: true, next_offset: 2 })
    const second = (await call('list_workouts', { limit: 2, offset: first.next_offset })).structuredContent
    expect(second.workouts[0].id).not.toBe(first.workouts[0].id)
    const last = (await call('list_workouts', { limit: 200, offset: 0 })).structuredContent
    expect(last).toMatchObject({ has_more: false, next_offset: null })
  })
  test('get_week_plan reads any window of dates', async () => {
    const plan = (await call('get_week_plan', { from: '2026-08-03', days: 21 })).structuredContent
    expect(plan.days).toHaveLength(21)
    expect(plan.days[0].date).toBe('2026-08-03')
    expect(plan.days.at(-1).date).toBe('2026-08-23')
    expect((await call('get_week_plan')).structuredContent.days[0].date).toBe('2026-07-27')
    expect((await call('get_week_plan', { days: 99 })).isError).toBe(true)
  })
  test('every read answer on the demo profile fits in one answer', async () => {
    const reads = ALL_TOOLS.filter(t => annotationsOf(t.name).readOnlyHint)
    const sizes = {}
    for (const t of reads) {
      const args = t.name === 'get_routine' ? { routine_id: JSON.parse((await call('list_routines')).content[0].text).routines[0].id }
        : t.name === 'get_workout' ? { workout_id: JSON.parse((await call('list_workouts', { limit: 1 })).content[0].text).workouts[0].id }
          : t.name === 'muscle_balance' ? { period: 'all' }
            : t.name === 'search_exercises' ? { query: 'squat' }
              : t.name === 'list_workouts' ? { limit: 200 } : {}
      const res = await call(t.name, args)
      expect(res.content[0].text.startsWith('ETOOLARGE'), t.name).toBe(false)
      sizes[t.name] = res.content[0].text.length
    }
    expect(Math.max(...Object.values(sizes))).toBeLessThan(CHARACTER_LIMIT)
  })
})

describe('the size guard', () => {
  test('an answer over the limit is refused with what to narrow, not cut off', async () => {
    // Twelve years of daily weigh-ins: get_bodyweight without from/to is far past one answer.
    const S = { ...buildDemoState(), unit: 'kg' }
    const day = i => new Date(Date.UTC(2014, 0, 1 + i)).toISOString().slice(0, 10)
    S.bodyweight = Array.from({ length: 4400 }, (_, i) => ({ d: day(i), w: 80 + (i % 7) / 10, t: Date.UTC(2014, 0, 1 + i, 7) }))
    _seedStateForTests(S)
    try {
      const res = await call('get_bodyweight')
      expect(res.isError).toBe(true)
      expect(res.content[0].text).toMatch(/^ETOOLARGE: .*from\/to/)
      expect((await call('get_bodyweight', { from: '2026-01-01' })).isError).toBeFalsy()
    } finally {
      _seedStateForTests({ ...buildDemoState(), unit: 'kg' })
    }
  })
})
