// Which exercises have a script, by catalogue id: data only, no drawing code, so the app's exercise
// helpers (lib/exercises.ts) can ask without loading the engine.

import { bandAssistedPullUp } from './exercises/band-assisted-pull-up.ts';
import { bandPallofPress } from './exercises/band-pallof-press.ts';
import { barbellBackSquat } from './exercises/barbell-back-squat.ts';
import { barbellBenchPress } from './exercises/barbell-bench-press.ts';
import { barbellBentOverRow } from './exercises/barbell-bent-over-row.ts';
import { barbellInclineBenchPress } from './exercises/barbell-incline-bench-press.ts';
import { barbellRomanianDeadlift } from './exercises/barbell-romanian-deadlift.ts';
import { bayesianCableCurl } from './exercises/bayesian-cable-curl.ts';
import { bodyweightSquat } from './exercises/bodyweight-squat.ts';
import { cableKneelingCrunch } from './exercises/cable-kneeling-crunch.ts';
import { cableKneelingLatPulldown } from './exercises/cable-kneeling-lat-pulldown.ts';
import { cableLowToHighFly } from './exercises/cable-low-to-high-fly.ts';
import { cableRopeOverheadTricepsExtension } from './exercises/cable-rope-overhead-triceps-extension.ts';
import { cableSingleArmLateralRaise } from './exercises/cable-single-arm-lateral-raise.ts';
import { cableStraightArmPulldown } from './exercises/cable-straight-arm-pulldown.ts';
import { dumbbellBenchSupportedRow } from './exercises/dumbbell-bench-supported-row.ts';
import { dumbbellHammerCurl } from './exercises/dumbbell-hammer-curl.ts';
import { dumbbellInclineBenchPress } from './exercises/dumbbell-incline-bench-press.ts';
import { dumbbellLateralRaise } from './exercises/dumbbell-lateral-raise.ts';
import { dumbbellOverheadTricepsExtension } from './exercises/dumbbell-overhead-triceps-extension.ts';
import { dumbbellRomanianDeadlift } from './exercises/dumbbell-romanian-deadlift.ts';
import { pullUp } from './exercises/pull-up.ts';
import { wallSit } from './exercises/wall-sit.ts';
import type { ExerciseScript } from './types.ts';

/** Scripted exercises by catalogue id (catalogue/exercises/<id>.json). One script can serve several entries. */
export const EXERCISES: Readonly<Record<string, ExerciseScript>> = {
  '0043': barbellBackSquat, // barbell full squat
  '1436': barbellBackSquat, // barbell high bar squat
  '3593': barbellBackSquat, // barbell squat
  '3948': bodyweightSquat, // air squat
  '0025': barbellBenchPress, // barbell bench press
  '0047': barbellInclineBenchPress, // barbell incline bench press
  '0314': dumbbellInclineBenchPress, // dumbbell incline bench press
  '0027': barbellBentOverRow, // barbell bent over row
  '0085': barbellRomanianDeadlift, // barbell romanian deadlift
  '1459': dumbbellRomanianDeadlift, // dumbbell romanian deadlift
  '0652': pullUp, // pull-up
  '0970': bandAssistedPullUp, // band assisted pull-up
  '2997': bandAssistedPullUp, // band assisted pull up v. 3
  '0334': dumbbellLateralRaise, // dumbbell lateral raise
  '0192': cableSingleArmLateralRaise, // cable one arm lateral raise
  '8901': cableSingleArmLateralRaise, // cable single arm lateral raise v. 2
  '0313': dumbbellHammerCurl, // dumbbell hammer curl
  '0194': cableRopeOverheadTricepsExtension, // cable overhead triceps extension (rope attachment)
  '0430': dumbbellOverheadTricepsExtension, // dumbbell standing triceps extension
  '11253': cableKneelingLatPulldown, // cable kneeling pulldown v. 3
  '0175': cableKneelingCrunch, // cable kneeling crunch
  '0237': cableStraightArmPulldown, // cable straight arm pulldown (with rope)
  '8297': cableStraightArmPulldown, // cable straight arm pulldown (with rope attachment)
  '0179': cableLowToHighFly, // cable low fly
  '0979': bandPallofPress, // band horizontal pallof press
  '4240': bandPallofPress, // resistance band horizontal pallof press
  '7557': wallSit, // wall sit (narrow stance)
  '1546': wallSit, // bodyweight wall squat
  '0292': dumbbellBenchSupportedRow, // dumbbell one arm bent-over row
  '2393': dumbbellBenchSupportedRow, // dumbbell one arm bent over row
  // Not in the catalogue: keyed by the script's own id.
  'bayesian-cable-curl': bayesianCableCurl,
};

const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const BY_NAME = new Map<string, ExerciseScript>();
for (const s of new Set(Object.values(EXERCISES))) for (const n of [s.name, s.id, ...(s.aliases ?? [])]) BY_NAME.set(squash(n), s);

/** The script for an exercise of your own by its name (`aliases` included), or null. */
export const scriptByName = (name: unknown): ExerciseScript | null => (typeof name === 'string' && BY_NAME.get(squash(name))) || null;
