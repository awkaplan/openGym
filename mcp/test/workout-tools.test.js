// update_workout and delete_workout: the guards that answer before anything is read, the schema, and
// who may use them. What the server keeps is workout-tools.e2e.test.js; the rules are
// frontend/src/lib/workout-edit.test.js.
import { describe, test, expect } from 'vitest'
import { z } from 'zod'
import { updateWorkoutTool, deleteWorkoutTool } from '../src/workout-tools.js'
import { logWorkout } from '../src/write-tools.js'
import { toolAllowed, annotationsOf } from '../src/server.js'

describe('delete_workout asks first', () => {
  test('without confirm, or without the revision, nothing is read or written', async () => {
    // No api configured: getting past the guards would throw on the missing token.
    expect(await deleteWorkoutTool.handler({ workout_id: 'w1' }, { env: {} })).toMatchObject({ saved: false, problems: [{ field: 'confirm' }] })
    expect(await deleteWorkoutTool.handler({ workout_id: 'w1', confirm: true }, { env: {} })).toMatchObject({ saved: false, problems: [{ field: 'expected_revision' }] })
    // A dry run needs neither: it is how the revision is read.
    await expect(deleteWorkoutTool.handler({ workout_id: 'w1', dry_run: true }, { env: {} })).rejects.toThrow()
  })
  test('confirm is true or absent', () => {
    expect(z.object(deleteWorkoutTool.schema).safeParse({ workout_id: 'w1', confirm: false }).success).toBe(false)
  })
})

describe('the schemas', () => {
  test('update_workout takes replace_sets with per-side sets, and the whole list', () => {
    const parsed = z.object(updateWorkoutTool.schema).parse({ workout_id: 'w1', note: '', replace_sets: [{ exercise: 'lunge', sets: [{ weight: 10, left: { reps: 10 }, right: { reps: 9 } }] }] })
    expect(parsed.replace_sets[0].sets[0].left).toEqual({ reps: 10 })
    expect(z.object(updateWorkoutTool.schema).safeParse({ workout_id: 'w1', exercises: [{ exercise: 'squat', sets: [{ reps: 5, weight: 100 }] }] }).success).toBe(true)
    expect(z.object(updateWorkoutTool.schema).safeParse({ workout_id: 'w1', start: '25:00' }).success).toBe(false)
    expect(z.object(updateWorkoutTool.schema).safeParse({ workout_id: 'w1', name: '' }).success).toBe(false)
  })
  test('log_workout takes routine_id and left/right', () => {
    const parsed = z.object(logWorkout.schema).parse({ routine_id: 'r1', exercises: [{ exercise: 'side plank', sets: [{ left: { seconds: 30 }, right: { seconds: 30 } }] }] })
    expect(parsed.routine_id).toBe('r1')
    expect(parsed.exercises[0].sets[0].right).toEqual({ seconds: 30 })
  })
})

describe('who may use them', () => {
  test('Workouts at Change directly, as log_workout', () => {
    for (const name of ['update_workout', 'delete_workout']) {
      expect(toolAllowed(name, { workouts: 'apply' })).toBe(true)
      expect(toolAllowed(name, { workouts: 'view', plans: 'apply' })).toBe(false)
    }
  })
  test('both are writes that can take something away', () => {
    expect(annotationsOf('delete_workout')).toMatchObject({ title: 'Delete a workout', readOnlyHint: false, destructiveHint: true, openWorldHint: false })
    expect(annotationsOf('update_workout')).toMatchObject({ title: 'Correct a workout', readOnlyHint: false, destructiveHint: true })
  })
})
