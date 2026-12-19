# Session targets (#972)

The exact rows for one scheduled workout, written into the synced profile by a coach or an
outside planner, without touching the routine or its progression. Code:
`frontend/src/lib/session-targets.js` (applied in `lib/session-start.js buildSessionEntries`).

## Shape

A stamped map on the profile document, one entry per target, merged per id like `exUnit`
(`lib/sync-merge.js` / `api/sync-stamps.js` `STAMPED_MAPS`). Write it with the normal sync
(`GET /api/data`, change, `PUT /api/data` with the revision you read; on 409 merge and retry).
Give every entry a fresh `_ts` (ms) when you write it, or the newer copy on a device wins.

```json
"sessionTargets": {
  "t-2026-11-09-upper": {
    "rid": "<routine id>",
    "d": "2026-11-09",
    "unit": "kg",
    "by": "Coach Ana",
    "ex": [
      { "id": "0025", "rows": [
        { "w": 20, "r": 5, "warmup": true },
        { "w": 30, "r": 3, "warmup": true },
        { "w": 40, "r": 3, "warmup": true },
        { "w": 60, "r": 8, "rest": 180 },
        { "w": 60, "r": 8, "rest": 180 },
        { "w": 60, "r": 8, "rest": 180 }
      ] }
    ],
    "_ts": 1762650000000
  }
}
```

- `rid` + `d` (the profile's local day) bind it. Another routine or another day: nothing happens.
- `unit` is required, `kg` or `lb`; weights are converted to the profile's unit.
- `ex[].slot` (0-based position in the routine) picks one occurrence of an exercise the routine
  holds twice; without it the first one.
- `note` (optional) is the day's note, shown at the top of the workout beside the routine's own
  note; `ex[].note` is one exercise's note for that day, shown on its entry. Plain text, at most
  1000 characters each. A target with a note and no exercises is a plan for the day too: it sets
  no rows.
- A row is `{ w, r }` for a rep exercise, `{ sec, w? }` for a timed one, plus an optional
  `rest` (seconds, 0 to 900; 0 is no timer) and `warmup: true`. Warm-ups go first. 1 to 20 rows,
  at least one working row.
- A per-side rep exercise takes `{ w, L, R }`, each side's reps, or `{ w, r }` with `r` the total
  of both sides, split left first as the app splits a row.
- Cardio and per-side holds are refused rather than guessed at.
- The routine's Set type shapes the day's working rows as it shapes its own
  (`applyIntensifierPlan`): rest-pause on the last set, a drop-set, a cluster and sets to failure
  stay what they are. A one-long-set rest-pause starts from the day's first working row.
- A working row may name its own Set type instead (`typedRows`): `type: 'straight'` keeps it a
  plain set, `'restpause'` makes it one with `total` (the set's reps in all) or `extra` (the reps
  the bursts add) and `burstRest` (5 to 120 s), `'dropset'` with `drops` (1 to 5) and `pct` (5 to
  50). Numbers left out are the routine's own for that type, else a rest-pause to three past the
  set's reps with 15 s bursts and one drop of 20 %. Rows without a type keep the routine's Set
  type; when the routine trains rest-pause as one long set and the day types its rows, the
  untyped ones are plain. Sets to failure stay where the routine puts them. Warm-ups, holds and
  cardio take no type. The app's day editor offers the same choice per set ("As in the routine").
- An exercise set to keep its numbers (`keepPlan`, the MCP's `managed_by: "external"`) still
  opens at the day's rows when the day names it: the coach's numbers for that date win over the
  routine's, and both over the rule's.
- A target that does not fit is refused whole (the start of the workout says why) and the routine
  builds as usual. Exercises the target does not name build as usual.
- Once a workout that used it is saved, the app sets `used` (the workout id) on the entry, so the
  routine done again that day opens at its own rows. Remove a target by writing `"off": true`
  with a newer `_ts`.

## What it does not change

The routine, its rep band, its progression rule and its stored weights. The entry's target is
still the routine's prescription, so the finished workout feeds the progression from what was
actually lifted, as any session does. A workout already running is never rewritten by a sync:
targets are read only when a session is built.

## Seeing and setting them in the app, and from the MCP

`lib/day-session.ts` reads and writes them for the app and the MCP alike:

- **Plan → Coming up** lists the dates of the next two weeks that hold a session, whatever planned
  them (a date picked in the day sheet, the weekly plan, the loop: `effectiveRoutineIds`, as Home's
  week strip reads it), marked "Set for this day" when one of its routines has a target that applies.
- **The day's session** (`components/DaySession.jsx`, from Coming up or a day's sheet) shows each
  routine as it will open that day (`buildSessionEntries(S, routine, day)`), with the day's note.
  Tapping an exercise edits its rows for that day; the routine stays as it is. "Take away this
  day's numbers" switches them off. A per-side exercise takes each side's reps; cardio and
  per-side holds cannot be set.
- The app keeps one target per routine and date, id `day-<date>-<routine id>`. Writing it switches
  off any other unused target for that routine on that day (an outside planner's too), so exactly
  one applies. Removal is always `off: true` with a fresh `_ts`, never a delete.
- **MCP:** `plan_day` takes `targets` (per routine: sets, notes) and signs them with the API token's
  name as `by`; `get_week_plan` lists them per date; `preview_session` with `date` opens at them.
  Taking a routine off a date takes its numbers with it.
