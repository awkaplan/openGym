# Wireframe exercise figure

An original 3D wireframe character, drawn in code, that performs exercises from short scripts. It is
openGym's own work: nothing in it is traced or derived from the licensed exercise media
(NOTICE.md), so it carries the project's licence and can be served at any size.

The code is in `frontend/src/lib/wire/`.

## Where the app shows it

An exercise with a script plays the figure in place of the catalogue's animation; every other
exercise keeps the catalogue's media, so scripts can be added one at a time.
`lib/exercises.ts wireScriptOf` decides: a catalogue exercise by its id (`lib/wire/catalog.ts`),
your own copy of one (`mediaFrom`) as that one, and your own exercise with no picture or link of
its own by its name (a script's `name` or `aliases`).

| Where | What it shows |
| --- | --- |
| The exercise's animation (`components/Media.jsx`): How to do it, the workout, Rack Mode, the circuit player | The figure playing, with the same tap to pause, Minimize and workout media setting (`components/WireMedia.jsx`) |
| The small pictures in lists (`Thumb`): library, picker, routines, the workout's small picture | The figure playing at a lower frame rate, asleep while scrolled away |
| The workout card on the lock screen (Live Activity, the Android notification) | The figure's still, `wire/still/<id>.png`, through `imgSrc` |
| A printout (`lib/print-pictures.js`) | `wire/print/<id>.png`, dark green on white, without the media credit |

The stills are written into every build by `scripts/wire-stills.mjs` (a Vite plugin; the dev
server makes them on request) with `raster.ts`, which draws the same layers as the canvas. The
store apps' "Still only" choice and the system's reduced motion show the still pose. The watches
still get the catalogue's clips.

## How it fits together

| File | What it does |
| --- | --- |
| `types.ts` | The script format, below. |
| `rig.ts` | The skeleton (17 bones), the joints a pose can set, and the solver: joint angles, then what holds the body up (feet, knees, hands or nothing), hands on the equipment, then balance. |
| `timeline.ts` | Parses the timeline and gives the pose at any time. |
| `geometry.ts` | The line builder: rings, lofts, boxes and rods, each vertex bound to one transform or blended between two. |
| `equipment.ts` | Every piece of equipment: its named points and its lines. A new kind of equipment goes here. |
| `mesh.ts` | The body, the equipment and the cables, built once. Vertices follow one bone, or blend two at a joint so the lines bend. |
| `scene.ts` | One exercise ready to play: solver, geometry, traced path and camera framing. Shared by every player of that exercise. |
| `draw.ts` | Projects a frame into line layers (floor, path, body by depth) in reused buffers. |
| `paint-canvas.ts`, `player.ts` | Paint the layers on a canvas; one shared animation loop for every player on the page. |
| `svg.ts` | The same layers as an SVG document, for stills and places that cannot run the player. |
| `raster.ts` | The still as pixels and a PNG, for the files the build writes. |
| `catalog.ts` | Which catalogue exercises have a script, without the drawing code. |
| `exercises/` | One script per movement. `catalog.ts` maps catalogue ids to scripts. |

## Playing one

```js
import { mount, toSVG, EXERCISES } from './lib/wire/index.ts';

const player = mount(canvas, EXERCISES['0043'], { color: '#a3e635' });
player.update({ speed: 1.2, orbit: false });
player.destroy();

const svg = toSVG(EXERCISES['0043'], { size: 180 }); // the still, as a string
```

Options: `color`, `speed`, `orbit`, `still`, `floor`, `trace`, `joints`, `detail` (`auto` drops the
glow if frames take too long on the device), `maxFps` (for rows of thumbnails).

The player sleeps while its canvas is off screen or the tab is hidden, redraws when the canvas is
resized, and shows the still when the system asks for reduced motion.

## Writing a script

```js
export const barbellBackSquat = {
  id: 'barbell-back-squat',
  name: 'Barbell back squat',
  stance: { width: 0.36, turnout: 15 },
  props: [{ id: 'bar', kind: 'barbell', on: 'chest', at: [0, 0.23, -0.085], level: true }],
  hands: { grip: 'bar', width: 0.82, pole: [0, -1, -0.7] },
  balance: { keep: 'bar', adjust: { 'pelvis.pitch': 1, 'hip.flex': 1 } },
  trace: 'bar.plateL',
  poses: {
    top: { 'hip.flex': 2, 'hip.abd': 4, 'knee.flex': 4, 'neck.flex': -3 },
    bottom: { 'hip.flex': 100, 'hip.abd': 14, 'hip.rot': 10, 'knee.flex': 135, 'spine.flex': 4, 'neck.flex': -20 },
  },
  timeline: 'start top | hold 0.3 | to bottom 1.5 ease | hold 0.25 | to top 1.0 ease | hold 0.35',
  still: 'bottom',
};
```

### Poses: joint angles in degrees

| Joint | Degrees of freedom | Positive means |
| --- | --- | --- |
| `pelvis` | `pitch`, `yaw`, `roll` | tilt forward, turn left, drop the left side |
| `spine`, `chest` | `flex`, `bend`, `twist` | bend forward, lean left, turn left |
| `neck`, `head` | `flex`, `twist` (head also `bend`) | nod forward, turn left |
| `hip` | `flex`, `abd`, `rot` | thigh forward, out to the side, knee turned out |
| `knee` | `flex` | heel toward the seat |
| `ankle` | `flex` | toes up (ignored while the foot is planted) |
| `shoulder` | `flex`, `abd`, `rot` | arm forward and up, out to the side, turned out |
| `elbow`, `wrist` | `flex` | forearm toward the shoulder, hand forward from a hanging arm |

`hip.flex` sets both sides; `hipL.flex` or `hipR.flex` sets one and wins over the shared key.
Abduction and rotation mirror, so a positive value moves either side away from the midline. A
joint left out of a pose is 0, or its value in `defaults`. Hip flexion is measured from the pelvis,
so tilting the pelvis forward with the hips unchanged swings the legs back.

### Timeline

One command per step, separated by `|` or new lines:

- `start <pose>`: where the loop begins.
- `to <pose> <seconds> [linear|ease|in|out]`: move to a pose. The default easing is `ease`.
- `hold <seconds>`: stay put.

The loop runs back to the start, so end on the starting pose.

### What holds the body up: `support`

| `support` | Used for | How the body is placed |
| --- | --- | --- |
| `feet` (the default with a `stance`) | standing | Each foot is planted on its spot and each leg solved onto it. `root.x/y/z` in a pose shifts the body over the planted feet; the hips drop if a leg cannot reach. |
| `knees` | kneeling | The knees and shins rest on the floor at the stance's spots. |
| `hands` | hanging | The body hangs below the grips: the pelvis is shifted so the hands reach them. `root.y` in a pose lifts it (a pull-up's top). |
| `fixed` (the default without a stance) | lying, seated, a wall sit | The pelvis sits at `root` plus the pose's `root.x/y/z`. With a stance the feet are still solved onto the floor. |

- `stance`: `width` between the ankles in metres, `turnout` degrees, `z` (how far in front of the
  pelvis the feet land, for seated and lying work) and `stagger` (metres between the feet front to
  back, the left foot forward; a negative stagger puts the right foot forward).
- `root`: where the pelvis sits for `fixed` support.

### Equipment: `props`

Each prop has an `id`, a `kind` and where it sits: `on` a bone (`chest` for a bar on the back),
`hands` (one thing held in both), `handL` / `handR`, or `world` (with `at` and `turn` in degrees
about the vertical). `at` is the offset from the bone's joint in the bone's frame, in metres;
`level` keeps it from turning with its bone; `params` sizes it. A prop held in a hand can carry
`toward: '<prop>.<point>'`, which turns it to face that point, so a handle lines up with its cable.

| `kind` | Named points (`<id>.<point>`) | `params` |
| --- | --- | --- |
| `barbell` | `center`, `plateL`, `plateR` | |
| `dumbbell` | `center` | |
| `bench` | `seat`, `back`, `foot`, `head` | `incline` (degrees) |
| `pullupBar` | `center` (the bar) | `height`, `width` |
| `station` (two cable columns) | `pulleyL`, `pulleyR`, `columnL`, `columnR` | `width`, `height`, `pulleyL`, `pulleyR` (pulley heights), `stacks` (weight stacks: 1 outside the columns, 2 behind them, 0 none) |
| `dHandle`, `rope`, `latBar` | `hook` (where the cable clips on) | `latBar`: `length` |
| `post` (a band anchor) | `anchor` | `height` |
| `wall` | `center` | `width`, `height` |

Large fixed pieces (bench, pull-up bar, station, post, wall) are drawn faintly behind the body.

A pose moves equipment with channels: `<id>.x`, `.y`, `.z` (metres, in the frame it sits in) and
`.pitch`, `.yaw`, `.roll` (degrees). The bench press lowers its bar with `'bar.y': -0.36`.

### Hands: `hands` and `grips`

- `hands`: both hands grip one prop `width` metres apart, elbows pointing toward `pole` (in the
  chest's frame, given for the left arm and mirrored for the right: `[0, -1, -0.7]` is down and
  back).
- `grips`: one hand at a time, `{ L: { prop, point?, offset?, pole? }, R: ... }`, for a hand on a
  column, on a bench, or on its own cable handle. A gripped arm is solved onto its grip; an arm
  without a grip follows its joint angles.

### Cables and bands: `links`

`links: [{ from: 'station.pulleyR', to: 'handle.hook' }]` draws a straight cable between two
points that move with whatever they belong to. `kind: 'band'` draws a resistance band as two
strands. Either end can be a prop point or a bone (`kneeL`, with an `@x,y,z` offset).

### Balance, path, camera, still

- `balance`: keeps a point over mid-foot, `com` (the body's centre of mass), a prop (`bar`), or a
  prop point (`bar.plateL`), by moving the joints in `adjust` together, each by its gain times one
  correction. For a squat that is the trunk lean: pelvis pitch and hip flexion together. Only
  with `feet` support.
- `trace`: a point whose path over the loop is drawn as a dashed line.
- `camera`: `yaw` range in degrees (0 in front, 90 the figure's left side), `pitch` above the
  horizon, `period` seconds for one sweep. The framing fits itself to the movement.
- `still`: the pose (or time in seconds) used for the still and for reduced motion.

The figure faces +z and its left is +x.

Check a new script with `npx vitest run src/lib/wire`: every script in `EXERCISES` must build,
solve and draw.

To see it, `node scripts/wire-preview.mjs <catalogue id | script id | path/to/script.ts> [out.png]`
(in `frontend/`) writes a contact sheet: front, side and the script's own camera, at the start and
halfway and the end of every move (`--frames N` samples the loop evenly instead).
