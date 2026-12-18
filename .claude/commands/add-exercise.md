---
description: Add an exercise openGym is missing, with its wireframe animation
argument-hint: <exercise name, plus any detail on how it is done>
---

Add this exercise to openGym, with its animation: **$ARGUMENTS**

The animation is the wireframe figure (`frontend/src/lib/wire/`, design notes in
`docs/dev/WIREFRAME.md`), openGym's own drawing made from a short script. It is **never** catalogue
media: don't add, copy, edit or open anything in `catalogue/media/` (Gym visual licence, see
CLAUDE.md), and don't use those files as a reference for the movement.

If `$ARGUMENTS` is empty or doesn't say clearly which movement it is (the grip, the equipment, the
body position), ask before you start.

## 1. Is it really missing?

Search the catalogue by name and by its likely variants (equipment first, singular, with and
without hyphens):

```bash
grep -il "<words>" catalogue/exercises/*.json | xargs grep -h '"name"'
```

Then read `frontend/src/lib/wire/catalog.ts` to see what already has a script. One of three cases:

- **In the catalogue and scripted.** Nothing to add. Tell the user the id and name, then stop.
- **In the catalogue, no script.** Skip step 2. Write the script (step 3) and map the existing id to
  it. An entry may have variants (several ids for one movement, `v. 2`, `(rope attachment)`), and
  each one gets a line in `EXERCISES`, as the squat's three ids do.
- **Not in the catalogue.** Do steps 2 and 3.

If a near match exists ("cable curl" for "Bayesian cable curl"), ask the user whether it is the
same exercise before you add a new one. The catalogue keeps duplicates forever, because an id is
never deleted.

If the user has already logged this movement as their own custom exercise, say so. A new catalogue
entry won't take over that history. Put the custom exercise's name in the script's `aliases` so
it animates as well.

## 2. The catalogue entry

Read `catalogue/README.md` first: it lists every field and the rules for each one.

**Id:** this fork's new exercises use ids from `90001` up, so they can't collide with an id
upstream adds later (upstream's are Gym visual's numbers, currently below 13000). Take the
highest existing id in that range, plus one:

```bash
ls catalogue/exercises | grep -E '^9[0-9]{4}\.json$' | sort | tail -1
```

**`catalogue/exercises/<id>.json`:**
- `name`: lowercase, equipment first, unique in the catalogue.
- `bodyPart`, `equipment`, `target`, `secondaryMuscles`, `category`: only the words listed at the
  top of `scripts/catalogue/validate.mjs`. If none fits, stop and ask, because a new word needs
  app support first.
- `machineKind` for a machine (and only then); `hold`, `side`, `assisted`, `track` and `needs`
  where the README says so.
- `description`: one or two sentences. `instructions`: 4 to 7 short steps in the second person.
  Write this text yourself, and don't copy it from a website or another app. No em dashes.
- No `textSource`, `femaleVariant` or `variantOf`.
- Look at two or three neighbouring entries with the same equipment and target, and match how
  they are written.

**Translations, which the tests require:** add the id to these files in `catalogue/i18n/`:
- `ja.json`: `name`, `description` and `instructions`. Give `instructions` exactly as many steps
  as the English (`src/lib/i18n-ja.test.js`).
- `pt.json` and `sv.json`: `name`. Follow `catalogue/i18n-glossary-pt-sv.md` and the forbid and
  keep rules for pt and sv in `frontend/src/lib/exercise-names.test.js`: European Portuguese, not
  Brazilian, and no English words left in.
- Copy the shape of an existing entry in each file. Other languages are optional; anything
  missing falls back to English.

Then validate and regenerate. `build.mjs` also rewrites the app's data files, `catalogue/browse/`
and the coach's library (`api/coach/core/library-data.js`):

```bash
node scripts/catalogue/validate.mjs
node scripts/catalogue/build.mjs
```

Never edit `frontend/src/lib/exercises-data.js`, `instr/`, `exercise-names/` or `exercise-desc/`
by hand.

An entry has no media file. That's expected: `wireScriptOf` plays the script before anything asks
for `img` or `gif`.

## 3. The animation script

Read `docs/dev/WIREFRAME.md` in full, then `frontend/src/lib/wire/types.ts`. Find the two or three
existing scripts in `frontend/src/lib/wire/exercises/` closest to this movement (same equipment,
same support: standing, kneeling, lying, hanging) and start from them. Their poses are the best
guide to sensible joint angles.

1. Write `frontend/src/lib/wire/exercises/<kebab-name>.ts` exporting one `ExerciseScript` (const
   name in camelCase). Give it `id` (the kebab name), `name` (Sentence case), and `aliases` for
   other names people type, including any custom exercise the user already has.
2. Equipment: use the kinds `equipment.ts` already has. If the movement needs a new kind (a
   kettlebell, a machine), tell the user what you'd add before you add it. Then add it to
   `PropKind` in `types.ts`, to `equipment.ts`, and to the props table in `docs/dev/WIREFRAME.md`.
3. Timeline: start and end on the same pose, with a short hold at each end. Real tempo: the
   lowering about 1.2 to 2 s, the lift about 0.8 to 1.2 s. Set `still` to the pose that best
   shows the movement (usually the hardest point), `trace` to the hand, the bar or the handle that
   moves, and `camera.yaw` to the side that shows the movement best.
4. Map it in `frontend/src/lib/wire/catalog.ts`: import it, keeping the imports alphabetical, and
   add `'<id>': <script>, // <catalogue name>` to `EXERCISES`. Put it next to related lifts, not
   at the end.

### Look at it

Render a contact sheet: front, side and the script's camera, at the start and at halfway and the
end of every move:

```bash
cd frontend && node scripts/wire-preview.mjs <id> /tmp/wire-<id>.png
```

Open the PNG with Read and check it the way a coach would:
- Feet stay planted (or knees, or the hands for a hang), and nothing sinks into the floor or the
  bench.
- The joints bend the right way and stay in a human range. Elbows and knees don't hyperextend or
  snap, and the spine stays neutral unless the movement flexes it.
- The hands are on the bar or the handles, the cables run from the pulley to the handle, and the
  equipment is where it would be in a gym.
- The range of motion matches the exercise (depth, lockout), and the still shows it.
- From the side, the balance is believable: the bar over mid-foot, the hips back on a hinge.

Fix what is wrong, render again, and repeat until it looks right. Expect several rounds. Use
`--frames 12` to see the motion in between.

## 4. Check

```bash
cd frontend && npx vitest run src/lib/wire src/lib/wire-media.test.js src/components/Media.wire.test.jsx \
  src/lib/exercise-names.test.js src/lib/i18n-ja.test.js src/lib/search-typo.test.js src/lib/catalogue-continuity.test.js
cd frontend && npm run typecheck
node scripts/catalogue/build.mjs --check && node scripts/build-coach-assets.mjs --check
cd frontend && npm test
```

If a test fails that has nothing to do with the exercise, check whether it fails on a clean tree
too (`git stash`, run it, `git stash pop`). If it does, report it as a failure that was already
there, and don't fix it here. Anything that fails only with your change must be fixed.

## 5. Hand back

Don't commit, push or deploy unless the user asks. Report:
- The id, the name, and whether it is a new entry or an existing one that gained a script.
- The files changed.
- The final contact sheet, sent to the user (SendUserFile if available, otherwise its path).
- The translations you wrote (ja, pt, sv), for review, because the user hasn't checked them yet.
- Anything you guessed about the movement, and any test that was already failing.

When the user asks to commit, the message follows the repo's style ("Exercise: <name>, with its
wireframe figure"). To ship it, follow the deploy-to-homeserver memory.
