# openGym MCP server

A [Model Context Protocol](https://modelcontextprotocol.io) bridge that lets an external LLM
application (Claude Desktop, Cursor, Cline, Continue, etc.) read your openGym profile —
routines, workouts, body-weight log, estimated 1RMs, and muscle balance — directly from your
self-hosted `./data` directory, and log a workout you describe to it.

It runs locally as a stdio process spawned by the LLM client and adds no new container (an
optional container serves the same tools over HTTPS: [docs/MCP_REMOTE.md](../docs/MCP_REMOTE.md)). The
read tools need no authentication: they read the same `state-<uid>.json` files the openGym api
already writes, and the LLM never sees passkeys, VAPID keys, or session secrets. The write
tools (logging and correcting workouts, routines, the plan) are off until you pair it with your server (see
[Logging workouts](#logging-workouts)).

The numbers it answers with are computed by the **same pure functions the React UI uses**
(`frontend/src/lib/*.js`) — `estimate1RM`, `loadOfWorkouts`, `effectiveRoutine`, etc. — so a
"what's my bench 1RM?" answer matches the Stats screen exactly.

> Phase 1 of a multi-phase plan, plus the first write tool. See **Roadmap** below.

## Quick start

### 1. Install

```bash
cd mcp
npm install
```

### 2. Point it at your data

The MCP server reads the same `./data` directory `docker compose up` creates. Pick the profile
to answer for — its user id is in `./data/db.json` under `users[].id`:

```bash
# single-user instance (the common self-hosted case) — auto-detected:
node src/index.js

# multi-user instance, or just to be explicit:
OPENGYM_UID=<your-uid> OPENGYM_DATA=/path/to/openGym/data node src/index.js
```

### 3. Register with your LLM client

Add the server to your LLM client's MCP config. For Claude Desktop, edit
`claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`):

```jsonc
{
  "mcpServers": {
    "opengym": {
      "command": "node",
      "args": ["/absolute/path/to/openGym/mcp/src/index.js"],
      "env": {
        "OPENGYM_DATA": "/absolute/path/to/openGym/data",
        "OPENGYM_UID": "<your-uid>"   // optional — auto-detected if you have one profile
      }
    }
  }
}
```

For Cursor and other MCP-compatible clients, see the client's MCP docs — the same `command` +
`args` + `env` shape is what every stdio MCP server expects.

Restart the client; you should see the openGym tools appear with "serving profile \<name\>" on
the server's stderr.

## Tools

Thirteen read-only tools, and nine that write:

| Tool | What it answers |
|---|---|
| `list_routines` | What routines are saved in my profile? (names, exercise counts, the folder each sits in and the folders in use) |
| `get_routine` | What does the Push Day routine prescribe? (sets/reps/weight and rest per exercise, each exercise's own `note` and `tempo`, its effort target (`target_rir` and `target_rpe`), its drop-set, rest-pause or cluster (`intensifier`), a cardio exercise's carried `weight` (a vest), per-set targets (`pyramid`, `pyramid_weight`, `pyramid_rest_sec`), per side, bodyweight, warm-ups, the training max under 5/3/1 or accumulation, back-off and sets to failure, and the routine's own `note`) Each exercise also says what the app will really open it at (`opens_at`, today unless `date` names another day) and `overridden_by_policy` when that differs from what is stored, with the reason; `managed_by` (`external`: always opens at the numbers written, or the date's own); and the step progression moves its load by (`increment_effective`, `increment_unit`) with where it comes from (`increment_source`: the exercise's own, the profile's weight step (for the exercise's kind of equipment, named in `increment_equipment`, or for every lift), the app's default for the lift, or the gym's listed weights). |
| `preview_session` | What will the app actually put on screen when I start this routine, after the progression policy and my history have overridden the plan? With `date`, a planned day as it will open, that day's own numbers included (`set_for_this_day`, `day_target`). `prescription_applied` is false when the opening sets are not the rule's (the date's own numbers, an exercise `managed_by: "external"`, no rule); `overridden` lists only what progression moved, and `set_for_this_day` what the date sets itself. |
| `get_week_plan` | What's planned when: the next seven days (or `days` dates from `from`, up to 42) with their routines and how each was decided (coach week, a pinned session, an override, the weekday plan) and a date's own numbers under `targets`, the current coach week when one is running, and the weekday table. Each date from today on carries `opens_at`: what each exercise of its routines opens at, one line each, flagged where the app overrides the routine's numbers. |
| `list_workouts` | Recent sessions, newest first, with dates, sets done/planned, volume, duration, PRs. Pages with `offset`: `has_more` and `next_offset` say where the next page starts. `revision` is the profile's, for `update_workout` and `delete_workout`. `routine_match` says whether each is filed under a routine (`linked`), only named like one (`name_only`, with `likely_routine_id`), or neither. |
| `get_workout` | Full set-by-set breakdown of one session, by `workout_id` or by date. On a day with two sessions the date alone returns both ids to pick from rather than guessing at one. `form_videos` says how many sets were filmed; the videos themselves never leave the app. A set with a note of its own (set menu → Note) carries it as `sets[].note`; the session's note is `note`, each exercise's `entries[].note` (with `note_pinned` when it is pinned), and `attached_media` counts the photos and videos on the workout, which never leave the app either. Each set's tick time (`at`) and heart rate (`hr`, implausible readings dropped as the app drops them), and the session's `started_at`, `finished_at` and `hr`, place the work inside the session. |
| `get_bodyweight` | Weigh-ins, one value per day (the profile's "Daily weigh-in value": morning, average or last), each day's readings with their times, the latest weight, the goal line, and deltas vs goal. |
| `estimate_1rm` | All-time best 1RM for an exercise + the trend, or a PR table across all exercises. Uses the formula picked in Settings unless `formula` names one (any of the app's, `weighted` included), and every estimate comes with `low` and `high`, the spread of the other formulas. |
| `get_measurements` | Body measurements from the Measurements screen, one entry per day with the day's note, each field's change over the window and its unit (stored cm, kg, %, mmHg, bpm). Pick fields by key or name. |
| `muscle_balance` | Which muscles I've trained this week/month/all-time, or between any two dates (`from`/`to`), ranked + which I've neglected. |
| `get_programme` | My programmes (routines as a block of weeks with %1RM / RPE targets), and which week of the running one I'm in. |
| `get_loading` | How do I load the squat, and what goes on for 235? How the weight goes on (`per_side`, `single_stack`, `loadable_dumbbell`, `none`), the bar, handle or machine weight, the setups I saved, and with `weights` the plates for each: always **one side**, with how many of each. |
| `get_equipment` | What do I train with? Pairs of each plate size, bar weights, dumbbells, machine stacks (at the gym in use), the bench, resistance bands, my gyms with their equipment and machines, and whether the active one filters the library. |
| `search_exercises` | Which exercise ids match "romanian deadlift" or "rear delt, dumbbell"? The library (built in plus your own) with body part, target and equipment, so a routine the assistant writes uses the exact exercise. |
| `list_favourites` | The exercises I starred in the app, in the order I starred them. The app puts them first in its picker, so a routine the assistant builds can start from what I already like. |
| `log_workout` | *Writes.* "I did dumbbell curls, 12 kg, 12/12/10" → a logged session in your history, on every device. Cardio too: "20 min treadmill at 3.5 mph, incline 7", and a weighted vest as the set's `weight`. Per-side sets as `left` and `right` ("lunges, 10 kg, 10 left, 9 right"). With `routine_id` it is that routine's session, stored as one started from it and finished: it ticks off the planned day or the coach week's session, its exercises take their slots (the prescription, the plan, the superset), others are added beside them, and the routine's progression reads it as its own. Needs pairing or a token: [Logging workouts](#logging-workouts). A workout logged without `routine_id` whose name is a routine's, or whose exercises look like a routine's session, is saved and comes back with `warnings` (`routine_id_missing`, `likely_routine_id`), `warning` and `matching_routines`, since only a routine's own sessions move its progression. |
| `update_workout` | *Writes.* "That was Tuesday, not today", "the last bench set was 8", "it took 50 minutes" → the logged workout corrected as the app corrects it from History: another date or start (it keeps its length), a duration, a name, the note (`""` clears it), one exercise's sets (`replace_sets`) or the whole exercise list (`exercises`). Volume, PR badges and the next weights are worked out again. `expected_revision` makes it all-or-nothing. Drop, rest-pause, cluster and distance sets stay with the app. Needs Workouts: Change directly. `routine_id` files it under a routine after the fact (History's "Session of"), `null` or `""` under none; the answer then has `routine_opens_at`, the routine's next opening with this workout read as its own. |
| `delete_workout` | *Writes.* History's Delete, on every device. `dry_run: true` shows the workout and the revision; then only with `confirm: true` and that `expected_revision`. Needs Workouts: Change directly. |
| `create_routine` | *Writes.* "Squat 5 × 5 at 100 kg, plank 3 × 60 s, Tuesdays and Fridays" → a routine in your plan. Also a progression rule (`policy`, for the routine or one exercise), a rep range (`reps_min` to `reps`), supersets (the same `superset` label on neighbouring exercises) and the bands a band exercise starts with (`bands`, by your band names; a weight there is refused, since it would stop the bands from moving up). A `folder` files it in Plan (an existing folder in any case joins it as that one is spelled). Per side (`side`, with `reps` the total of both sides as the app logs it), `bodyweight` (then `weight` is the load added) and the exercise's own weight step (`increment`). Warm-ups (`warmups`): its own sets as `{reps, percent | weight | bar}`, saved as percents of the work weight like the app's "Keep these warm-ups" so they climb with it, or `"auto"` / `"none"`. Training-max rules, per exercise only: `policy: "wendler"` (5/3/1) or `"accumulation"` (accumulation / intensification) with `training_max` and `training_max_increment` in `unit` (without a TM the rule starts from 90 % of the best estimated 1RM), and for accumulation `accumulation_percent`, `intensification_sets`, `intensification_reps`, `intensification_percent` and `intensification_sessions`. A top set and lighter back-off sets with `back_off_percent` (and `back_off_reps`), sets to failure with `sets_to_failure` (`"last"`, `"all"` or set numbers, `[]` for none), and a `note` for the whole routine. Per exercise also `tempo` (`"3-0-1-0"`), a `note` of up to 2000 characters as in the app, and sets that differ as the app's pyramid: `pyramid` (reps per set, or `"max"`), `pyramid_weight` (load per set) and `pyramid_rest_sec` (rest after each set); like a pyramid built in the app, such an exercise is not progressed automatically. How hard the work sets should feel: `target_rir` (`2`, or `[1, 3]`) or `target_rpe`, shown in the workout in the scale the user logs. Drop-sets, rest-pause and clusters as the app's Set type: `intensifier`, e.g. `{type: "restpause", on: "last", extra_reps: 6}` for "set 3 rest-pause" (`on: "one_set"` is one long rest-pause set), `{type: "dropset", on: "last", drops: 2, percent: 20}`, `"none"` to take it away. On cardio, `weight` is a load carried through it, a weighted vest. |
| `update_routine` | *Writes.* Rename, change some exercises in place (`patch_exercises`: each by `position` or `exercise`, with only the fields to change; order and the other slots stay), replace or append exercises, move to another folder (`folder`, `""` takes it out) or to other weekdays; every slot keeps the settings you did not mention (its superset too). The same `policy`, `reps_min`, training-max fields, `back_off_percent`, `back_off_reps`, `sets_to_failure`, `superset`, `bands`, `side`, `bodyweight`, `increment`, `hold_sec`, `tempo`, `pyramid`, `pyramid_weight`, `pyramid_rest_sec`, `target_rir`, `target_rpe`, `intensifier` and `warmups` as `create_routine`; `note` replaces the routine's note (`""` clears it). `expected_revision` makes it all-or-nothing against what you saw. `exclude_from_progression` switches the routine's "Keep out of progression". The answer, dry runs included, carries each exercise's `opens_at` and `overridden_by_policy`, so a correct-looking save that will open at other numbers shows it. A rest-pause counted to a total is `{type: "restpause", on: "last", to_total: 15}` (a set already at the total has no bursts). `managed_by: "external"` on an exercise keeps its loads as written; `"app"` gives them back to the rule. |
| `delete_routine` | *Writes.* Only with `confirm: true` and the `expected_revision` from `get_routine`. |
| `plan_day` | *Writes.* "Put Full Body B on Friday the 18th", "make Thursday a rest day" → that date's plan, as tapping a day in Plan sets it: one routine or several (one session), `rest: true`, or `routine_ids: []` for the weekly plan again. Today up to a year ahead. For a plan kept by date (a calendar, an A/B rotation) rather than by weekday. `targets` gives the date its own numbers per routine (sets with weight and reps or seconds, rests, warm-ups, a note for the day and per exercise), which the workout opens at that day only, leaving the routine as the template; `[]` takes them away. Answers with the date's plan `before` and `after`. Needs Plans: Change directly. A per-side exercise takes `left_reps` and `right_reps` per set, or `left: {reps}` and `right: {reps}`; the routine's drop-set or rest-pause shapes the day's sets as it shapes its own, unless a set names its own `type` (`straight`, `restpause` with `to_total` or `extra_reps` and `burst_rest_sec`, `dropset` with `drops` and `percent`). Cardio is refused. `targets` replaces the date's numbers; `merge: true` changes only the exercises it names and keeps the rest. The answer, dry runs included, has `opens_at` for every routine on that date and `dropped_targets`, every exercise that lost its numbers for the date. |
| `set_loading` | *Writes.* "I load 235 with a 45 and two 25s a side" → that setup on the exercise, shown under its sets, in rack mode and on the watch. Also how the weight goes on and the bar or handle weight. `setups` replaces the list. `dry_run` first. Needs Plans: Change directly. |
| `set_equipment` | *Writes.* "I have two pairs of 45s, one of 25s and dumbbells up to 50" → Settings, Equipment. Plates, dumbbells (or `any`, `none`), one machine's `stack`, `bench`, `bands`, `filter_by_equipment`; each list replaces the one before. `dry_run` first. Needs Plans: Change directly. |
| `set_gym` | *Writes.* "Add my garage gym" or "I'm training at work today" → a gym profile added, changed, switched to (`active`) or removed (`delete`, after an explicit yes). `dry_run` first. Needs Plans: Change directly. |
| `log_bodyweight` | *Writes.* "I weighed 78.4 this morning" → a weigh-in on that day at its time (several a day, as in the app; the same time again corrects it), in the unit you said it in. A weight more than 15% off the last one is asked about first (`confirmed: true`). Needs Body weight: Change directly. |
| `create_exercise` | *Writes.* "Add Tindeq half crimp pull to my exercises" → one of your own exercises (name up to 80 characters, body part, optional equipment, description and muscles), with no session logged and no routine. A name the library already has, or one that means several, is refused with the ids to use. `create_routine` and `update_routine` can also make one on the spot with `create_custom` (not for cardio), listed under `new_custom_exercises`. Needs Plans: Change directly. |

`get_routine` and `preview_session` answer two different questions, and confusing them is the
easiest way for a coach to give wrong advice. `get_routine` reports what the routine *stores*.
`preview_session` reports what the athlete will actually *see*: a routine holding "squat 3×8 @
60 kg" opens at 75 kg if the policy progressed or deloaded from that routine's last logged
session. The routine's own weight is the last fallback the session builder consults, not the
first; its reps hold unless a policy that moves reps moved them, or the profile starts planned
sessions from the last session (`starts_from`). Ask `preview_session` before naming a weight.

An exercise merged into another in the app (an exercise's details → Merge into…) reads as the one
it went into everywhere, also in a workout another device logged against it before it synced.

Each tool returns JSON the LLM can format as it likes, as text and as `structuredContent` (the
same object, for clients that read it directly). Every tool has a `title` and the four MCP
annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), so a client
knows which calls change data and which take something away. An answer longer than 100,000
characters (about what clients accept from one tool) is refused as `ETOOLARGE` with the
arguments that narrow it, rather than arriving cut off; structured fields (sets, dates, levels)
are pre-formatted into human-readable labels in `src/labels.js` so the LLM doesn't need to
re-interpret them.

A tool given a field it does not know (a typo like `rep_min`, or `per_side` where the
parameter is `side`) refuses the call: the error (`EUNKNOWNFIELD`) names each such field by its
path and nothing is done, dry run included, so a feature that does not exist is never taken for
one that does. A field the read tools answer with (`position`, `summary`, `opens_at`, from a
`get_routine` slot handed back as it came) sets nothing and is not refused: the answer lists it
under `ignored_fields` (src/ignored-fields.js `READ_BACK`).

## Logging workouts

`log_workout` lets you tell your LLM what you did instead of tapping it in:

> "Log today: dumbbell curls, 12 kg, three sets of 12 except the last was 10. Then planks, 3 × 60 s."

The LLM turns that into exercises and sets; the tool matches the exercises against your library,
builds the workout the way the app's Finish button does (PR badges, the next suggested weight,
warm-ups kept out of volume) and saves it through your openGym server, so every signed-in
device shows it within half a minute. Asking for the same thing twice logs it once.

Exercise names are matched the way a CSV import matches them. A common name resolves to the
library's default variant ("shoulder press" is the barbell one, "leg press" the 45° sled), and the
reply shows what it was matched to so the LLM can check with you. What it will not do is pick
between two entries: "ez barbell spider curl" is two in the library, and a name like that, or one that
matches nothing, comes back as a question with candidates. It only creates one of your own
exercises when you confirm the library has none.

It saves at most 20 workouts an hour (a forgotten week is fine, a client stuck in a loop is
not; `MCP_WRITES_PER_HOUR` changes that, `0` or `off` for no limit), and each save leaves one line on the MCP server's stderr with the workout's id, day and
the server revision it landed at. Workouts it logged have ids starting with `mw`.

### Pairing

Writes go through the api rather than straight into `./data`, because the api is what keeps a
phone's sync and this write from overwriting each other. So the MCP server needs your server's
address and a sign-in:

1. In the app, signed in as the profile to log into: **Settings → Account → Pair the mobile app**.
   It shows a one-time code (valid five minutes).
2. Turn the code into a token:

   ```bash
   node mcp/scripts/pair.mjs https://gym.example.com ABCD-1234
   ```

3. Add both to the MCP server's `env` in your client config:

   ```jsonc
   "env": {
     "OPENGYM_DATA": "/absolute/path/to/openGym/data",
     "OPENGYM_URL": "https://gym.example.com",
     "OPENGYM_TOKEN": "<the token pair.mjs printed>"
   }
   ```

Things to know about that token:

- It is a **full sign-in to your profile**, the same kind the paired phone app holds, not a
  workout-only key. Your client's config file holds it in plain text; treat it like a password.
- `OPENGYM_URL` has to be `https://` (plain `http://` only to `localhost`), so it never crosses a
  network in the clear.
- It lasts `SESSION_DAYS` (90 days by default). **Sign out everywhere** in Settings ends it at
  once. Either way `log_workout` then says the token was not accepted: pair again.
- Pairing again gets you a new token but does **not** end the old one. To retire a token you
  think has leaked, use Sign out everywhere (which also disconnects paired phones).
- If the MCP server also reads a `./data` directory, the token has to belong to the same profile
  (`OPENGYM_UID`); a token for another one is refused. The server can be remote: without
  `OPENGYM_DATA` the read tools have nothing to read, but `log_workout` still works.

### What it does not do (yet)

- Supersets of your own making, and drop, rest-pause and cluster sets. Log those in the app (a
  routine's own supersets come with `routine_id`).
- Several routines in one session. `routine_id` takes one.
- Correct drop, rest-pause, cluster or distance sets with `update_workout`, or the photos and
  videos on a workout. Fix those in the app's History.

## Without the data folder: through your server (#880)

With `OPENGYM_URL` and `OPENGYM_TOKEN` set and no `OPENGYM_DATA`, every tool reads through the api
the way a device does (the document once, then only the revision before each tool call), so the
MCP server needs no access to `./data`, which holds every profile on the instance, and can run on
another machine. `OPENGYM_SOURCE=api` or `=data` forces one or the other.

The best token for that is a **scoped token** (`ogt_…`, Settings → Integrations → API tokens,
[docs/API_TOKENS.md](../docs/API_TOKENS.md)): it sees only the categories you tick, only the tools
it can use are listed, and it is revoked on its own without signing anything else out. A paired
session (`pair.mjs`) still works and reads everything.

## Over HTTPS

The same tools at `https://<your host>/mcp`, for assistants that cannot start a local process, run
as an optional container: [docs/MCP_REMOTE.md](../docs/MCP_REMOTE.md).

## How it reuses the training logic

The MCP server imports the training helpers under `frontend/src/lib/` directly as Node ESM
and calls the same functions the React UI does (`history.js`, `onerm.js`, `muscles.js`,
`exercises.js`). The numbers it returns match what the Stats screen shows, because they are
the same code.

The one lib file that wasn't Node-safe was `i18n.js` (Vite's `import.meta.glob` at module
top level) — split into `i18n-core.js` (pure, Node-safe) + `i18n.js` (Vite/React bits,
re-exports from core). `exercises.js` got a one-line `import.meta.env || {}` guard. No new
dependencies landed in `frontend/`, no public exports changed.

## Design constraints honoured

- **One runtime dependency beyond the MCP SDK:** none. No database driver, no HTTP framework.
- **No new container.** stdio transport is spawned by the LLM client; nothing to add to
  `docker-compose.yml`.
- **No new auth.** The read tools' boundary is the filesystem — same as `docker compose`
  running on the user's box. No passkey material, VAPID keys, or session secrets ever cross it.
  `log_workout` uses the paired-session token the phone app already uses; no new kind of
  credential, no new api route.
- **No telemetry.** The read tools make no network call. `log_workout` talks to your own
  openGym server and nothing else. The process exits when the LLM client disconnects.

## Tests

```bash
cd mcp && npm test
```

58 cases seeding state from `frontend/src/lib/demoSeed.js` (the same deterministic fixture
the public demo runs on). Pins JSON shape and the user-facing edge cases: rest-day override,
missing routine, zero-workout history, no synced state, superset links, three 1RM formulas.
"Today" is pinned via `vi.useFakeTimers({ now: ..., toFake: ['Date'] })` so date-dependent
tools see consistent values regardless of when the suite runs. The pure lib functions have
their own 92 tests in `frontend/src/lib/*.test.js`.

`log_workout` has two more files: `write-tools.test.js` against a stand-in api (conflicts,
retries, a rejected token, dry runs, duplicates), and `log-workout.e2e.test.js` against the real
`api/server.js` on a temp data directory, which needs `npm ci` in `api/` (it skips without it on
a laptop and fails under `CI`). The workout it builds is tested in
`frontend/src/lib/log-workout.test.js`.

## Evaluation

`evaluation.xml` holds ten read-only questions an assistant should be able to answer with these
tools, each needing several calls (paging with `offset`, a formula other than the profile's, a
date window), with answers that do not drift: they run against the demo profile, written pinned
to 2026-07-27 by

```bash
node mcp/scripts/demo-data.mjs /tmp/opengym-demo
```

Run them with the evaluation harness from Anthropic's
[mcp-builder skill](https://github.com/anthropics/skills/tree/main/skills/mcp-builder)
(`scripts/evaluation.py`, needs an Anthropic API key):

```bash
python scripts/evaluation.py -t stdio -c node -a /path/to/openGym/mcp/src/index.js \
  -e OPENGYM_DATA=/tmp/opengym-demo -o report.md /path/to/openGym/mcp/evaluation.xml
```

The same folder is handy for trying the server by hand: `OPENGYM_DATA=/tmp/opengym-demo node mcp/src/index.js`.

## Roadmap

- **Done (Phase 1):** read-only stdio, 8 tools, direct `./data` access.
- **Done (Phase 1.5):** `preview_session` — the policy's next prescription, the opening set
  rows it produces, and which of plan / confirmed weight / history each number came from.
- **Phase 2:** read+write over stdio, in pieces (#116). Writes go through the api's own
  `PUT /api/data` with the revision they read, as a paired device does, rather than into
  `state-<uid>.json` directly: the api is the one writer of that file, and its sync stamps are
  what keep a write from being undone by the next phone that merges.
  - **Done:** `log_workout`, on the paired-session token (`scripts/pair.mjs`).
  - **Done:** routines (`create_routine`, `update_routine`, `delete_routine`), `create_exercise`, `log_bodyweight`.
  - **Done:** `plan_day` (a date's routines or a rest day), and per exercise `tempo` and per-set
    targets (`pyramid`, `pyramid_weight`, `pyramid_rest_sec`).
  - **Done:** logging a session as a routine's own (`log_workout`'s `routine_id`), per-side sets,
    and corrections: `update_workout` and `delete_workout`.
- **Phase 3:** Streamable HTTP transport, opt-in 4th container in `docker-compose.yml`. Same
  tool implementations, second transport — the MCP SDK supports both behind one tool registration.

## License

AGPL-3.0-or-later, same as openGym.
