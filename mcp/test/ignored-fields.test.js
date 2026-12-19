import { describe, test, expect } from 'vitest'
import { z } from 'zod'
import { ignoredFields, withIgnored } from '../src/ignored-fields.js'
import { createRoutineTool, updateRoutineTool } from '../src/routine-tools.js'
import { logWorkout } from '../src/write-tools.js'

describe('unknown fields on a write are named, not dropped (#1613)', () => {
  test('a slot key the routine tools do not know, and a typo, by path', () => {
    const p = { name: 'Arms', exercises: [{ exercise: 'curl', reps: 12, reps_min: 8, per_side: true }, { exercise: 'row', rep_min: 8 }], colour: 'red' }
    expect(ignoredFields(createRoutineTool.schema, p)).toEqual(['exercises[0].per_side', 'exercises[1].rep_min', 'colour'])
    expect(ignoredFields(updateRoutineTool.schema, { routine_id: 'r1', add_exercises: [{ exercise: 'x', position: 2 }] })).toEqual(['add_exercises[0].position'])
  })
  test('log_workout: exercise and set keys', () => {
    const p = { exercises: [{ exercise: 'curl', bodypart: 'arms', sets: [{ reps: 10, weight: 12, tempo: '3010' }] }] }
    expect(ignoredFields(logWorkout.schema, p)).toEqual(['exercises[0].bodypart', 'exercises[0].sets[0].tempo'])
  })
  test('known keys only: nothing', () => {
    expect(ignoredFields(createRoutineTool.schema, { name: 'A', exercises: [{ exercise: 'squat', sets: 3, reps: 5 }] })).toEqual([])
  })
  test('the loose schemas still check the keys they know', () => {
    const s = z.looseObject(createRoutineTool.schema)
    expect(s.safeParse({ name: 'A', exercises: [{ exercise: 'squat', sets: 99 }] }).success).toBe(false)
    expect(s.parse({ name: 'A', exercises: [{ exercise: 'squat', per_side: true }] }).exercises[0].per_side).toBe(true)
  })
  test('withIgnored adds them to the answer only when there are some', () => {
    expect(withIgnored({ saved: true }, [])).toEqual({ saved: true })
    expect(withIgnored({ saved: true }, ['x'])).toMatchObject({ saved: true, ignored_fields: ['x'] })
  })

  test('splitIgnored: keys a read answers with are only named, anything else is unknown', async () => {
    const { splitIgnored } = await import('../src/ignored-fields.js')
    expect(splitIgnored(['exercises[0].position', 'exercises[0].opens_at', 'targets[0].exercises[0].sets[0].kind', 'exercises[1].sec', 'colour']))
      .toEqual({ readBack: ['exercises[0].position', 'exercises[0].opens_at'], unknown: ['targets[0].exercises[0].sets[0].kind', 'exercises[1].sec', 'colour'] })
  })

  test('over MCP: an unknown field refuses the call and names it; a key a read answers with is only named', async () => {
    const { buildServer } = await import('../src/server.js')
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js')
    const server = buildServer()
    const client = new Client({ name: 'ignored-test', version: '1' })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await Promise.all([server.connect(b), client.connect(a)])
    try {
      // Refused before the tool runs, dry run or not: nothing is read or written.
      const res = await client.callTool({ name: 'update_routine', arguments: { routine_id: 'r1', exercises: [{ exercise: 'squat', per_side: true }], dry_run: true } })
      expect(res.isError).toBe(true)
      expect(res.content[0].text).toMatch(/^EUNKNOWNFIELD: update_routine does not know this field: exercises\[0\]\.per_side\. Nothing was done/)
      // "Nothing to change" answers before any api call: the only key it got is get_routine's own.
      const back = await client.callTool({ name: 'update_routine', arguments: { routine_id: 'r1', summary: '3 × 5' } })
      const body = JSON.parse(back.content[0].text)
      expect(body.saved).toBe(false)
      expect(body.ignored_fields).toEqual(['summary'])
      // The published schema still lists the real parameters.
      const tool = (await client.listTools()).tools.find(t => t.name === 'create_routine')
      expect(tool.inputSchema.properties.exercises.items.properties.reps_min).toBeDefined()
    } finally {
      await client.close()
      await server.close()
    }
  })
})
