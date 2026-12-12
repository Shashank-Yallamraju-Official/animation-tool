# animation-tool

Generate rigged 2D characters quickly and see each one performing a set of actions, in swappable skins.

```
frame = render(rig, character, action, t, skin)
```

## Run

```
npm install
npm run dev        # opens the grid at http://localhost:5199 with hot reload
```

| Command | What it does |
|---|---|
| `npx toon` or `npm run dev` | Run the grid. Saving a file in `data/` updates the page in place, keeping the playback position. |
| `npx toon check` | Validate everything in `data/`. Errors name the file, the line, and the closest valid name. |
| `npx toon build` | Write the whole grid as one page to `dist/toon-bench.html`. |
| `npx toon new character <name> [seed]` | Pin a character as a file. |
| Silhouette test (half-filled circle in the toolbar) | Shows every figure as a flat shape, to check the poses read. |
| `npx toon new action <rig>/<name>` | Start a new action file for the `blob` or `human` rig. A new file is a new column. |

## Data

Everything you tune is a file in `data/`, and everything in it is mathematics: shapes are
named curves, motion is keyframes or named waves.

### Actions: motion

```yaml
# data/actions/blob/move.yaml      one file per action; the folder is its rig, the file name its id
duration: 0.9
ease: inOut                        # for keyframed tracks: linear | inOut | outBack
tracks:
  footL.x: { fn: sine, amp: 0.7, phase: -0.25 }        # a wave (a cadence)
  footL.y: { fn: hop, amp: -1.1 }
  body.sy: [1, 1.1, 1]                                  # keyframes, spaced evenly
  root.y: [[0, 0], [0.22, -0.16], [0.4, 0], [1, 0]]    # keyframes as [time 0..1, value]
  eyes.swap: [[0, open], [0.2, wide], [0.75, open]]    # named artwork variants
```

A wave track is `rest + bias + amp · wave(cycles·t + phase)`, with `t` running 0 to 1 over the clip.
Whole-number `cycles` loop cleanly.

| Wave | Shape |
|---|---|
| `sine` | Smooth swing either side of rest |
| `triangle` | Constant-speed swing |
| `square` | Snaps between two values |
| `saw` | Ramps, then snaps back |
| `bounce` | One arc per cycle, 0 to 1 and back: `|sin|` |
| `hop` | Up for half a cycle, grounded for the other half |
| `spring` | Damped oscillation: `e^(-decay·t) · sin`. Struck once per loop, then settles |

There are two rigs (body plans). An action belongs to the rig whose folder it is in, and a skin
names its rig, so picking a skin shows the actions written for that rig.

| Rig | Parts |
|---|---|
| `blob` | `root`, `body`, `head`, `eyes`, `handL`, `handR`, `footL`, `footR` |
| `human` | `root`, `legL/R`, `footL/R`, `torso`, `neck`, `shirt`, `tie`, `armL/R`, `foreL/R`, `handL/R`, `head`, `hair`, `brows`, `eyes`, `nose`, `mouth` |

Properties: `x`, `y` (multiples of the part's own size), `rot` (degrees), `sx`, `sy`, `o`, `swap`,
and `turn` (-1 to 1 on a head: the face features slide across to suggest a three-quarter view).
Human limbs pivot at their top joint, and left and right are the viewer's.

### Skins: artwork

```yaml
# data/skins/gielis.yaml
parts:                             # one formula per part; hand and foot cover left and right
  body: { shape: superformula, m: [3, 7, weight], n1: 4, n2: 7, n3: 7, rotate: 90 }
  head: { shape: superformula, m: 6, n1: [1.2, 6, head], n2: 4, n3: 4 }
  eyes:
    shape: superellipse
    n: 2
    swaps:                         # variants an action can ask for by name
      wide: { shape: superellipse, n: 2, scale: 1.8 }
palette: { hue: [165, 48], saturation: 52, lightness: [52, 62] }    # [cool, warm]
style: { fill: true, stroke: 0.03, line: ink, cast: 0 }              # line: self | paper | ink
motion: { ease: inOut, exaggeration: 1, fps: 8 }                     # fps: null = smooth
scene: { shadow: soft }
```

Any setting can be a number or `[low, high, trait]`, so a character's traits bend the formula.
Each shape is fitted to its part's box. Optional per shape: `rotate`, `scale`, `anchor`, `swaps`,
and `color`, `fill`, `stroke` to override the skin's style for that part.

A skin sets `rig: human` to dress the human rig (the default is `blob`), and can name its own
colours, each channel optionally following a trait:

```yaml
rig: human
colors:
  suit: { h: [218, 28, energy], s: 16, l: [20, 36, weight] }
  skin: { h: 24, s: [34, 46, warmth], l: [44, 76, warmth] }
parts:
  torso: { shape: tapered, n: 5, taper: [0.14, 0.26, weight], color: suit }
  shirt: { shape: polygon, sides: 3, rotate: -90, color: "#f1f1ee" }
style: { fill: true, stroke: 0.028, line: "#111216" }     # line may be a literal colour
```
If a skin has no variant for a swap an action asks for, the base shape is used.

| Shape | Formula | Settings |
|---|---|---|
| `superellipse` | `|x|^n + |y|^n = 1` | `n` (2 ellipse, more is boxier, 1 diamond, less is a star) |
| `tapered` | superellipse whose width changes with height | `n`, `taper` (more than 0 is wider at the top; high `n` is a trapezoid) |
| `superformula` | `r = (|cos(mθ/4)|^n2 + |sin(mθ/4)|^n3)^(-1/n1)` | `m` lobes, `n1`, `n2`, `n3` |
| `harmonic` | `r = 1 + Σ (amp/j)·cos(j·k·θ + j·twist)` | `k`, `amp`, `terms`, `twist` |
| `rose` | `r = cos(kθ)` | `k` |
| `epicycloid` | circle rolling outside a circle | `k` cusps |
| `hypocycloid` | circle rolling inside a circle | `k` cusps |
| `lissajous` | `x = sin(a·t + δπ), y = sin(b·t)` | `a`, `b`, `delta` |
| `polygon` | regular polygon | `sides` |

Blob skins: `soft` (superellipses, smooth), `cutout` (polygons, on twos), `gielis` (superformula,
on threes), `cycloid` (rolling-circle line art, on ones), `harmonic` (Fourier blobs).
Human skins: `agent` (suits, heavy outline, cel shading), `noir` (the same in greys, side-lit),
and six big-headed ones: `midcentury`, `cutpaper`, `blueprint`, `hose`, `silhouette`, `clay`.

#### Proportions, palette, light, set, and finish

A skin can also reshape the figure and finish the whole frame. Everything here is optional.

```yaml
proportions:                 # size multipliers per part: a number, or [width, height]
  head: 1.9                  # face parts and hair grow with the head
  leg: [1.15, 0.5]
colors:
  suit: { pick: ["#27323f", "#3b4a44", "#4b3a34"], by: energy }   # fixed swatches, chosen by a trait
  skin: { h: 24, s: [34, 46, warmth], l: [44, 76, warmth] }       # or computed from traits
style:
  stroke: 0.014              # inner line width
  outer: 0.034               # a heavier line around the whole silhouette
  line: "#111216"            # self | paper | ink | shade (a darker tone of each fill) | a colour
  shade: 0.2                 # cel shading on the side away from the light
  rim: 0.3                   # a light edge on the side facing the light
  glint: true                # a highlight in each eye
  wobble: 0.007              # hand-drawn boil: outlines jitter between redraws
  cast: 0.035                # hard offset shadow under each piece
  limbs: tube                # each arm and leg is one curved stroke through its joints
light: [0.6, 0.8]            # the direction light travels; shared by shading and the set's shadows
backdrop:                    # the room's colours, so the set belongs to the skin
  wall: "#9aa7a6"            # also: wallLow, rail, floor, base, window, slat, frame, art, art2,
  glow: "rgba(255,226,150,0.85)"   # cabinet, line, glow (a pool of light), grid, foreground
grade: { tint: "#ffe9cf", amount: 0.22, vignette: 0.28, grain: 0.07, halftone: 0, weave: 0 }
caption: { fill: "#f4f0e6", text: "#16171b", radius: 6, font: sans }      # sans | serif | mono
```

The human rig has an optional `cheeks` part: a skin that gives it a shape gets blush, the rest
draw nothing. Mouths can define `small`, `open`, and `oh` swaps for lip shapes.

Two things happen to every character regardless of skin: the `tilt` trait gives each one a
slight built-in asymmetry (head tilt, uneven brows, hair parting), and a slow breath keeps a held
pose from freezing. Hair, ties, and hands swing behind the body's motion and catch up.

### Scenes

```yaml
# data/scenes/hello.yaml
duration: 12
backdrop: { hue: 232, hills: 3, seed: 7 }     # ridges are sums of sines, with parallax
cast:                                         # positions in character units; x = 0 is centre stage
  ada: { seed: 4127, x: -4.6 }
  bo: { character: moss, x: 1.3, face: left } # or a pinned character, by name
beats:
  - { at: 0.0, who: ada, do: move, to: -0.9, for: 3 }                 # walk to x = -0.9 over 3 s
  - { at: 3.0, who: ada, do: speak, for: 2.4, say: "Is this the right planet?" }
  - { at: 3.5, who: bo, do: react, for: 1.8 }
camera:                                       # eased between keys; y is negative upward
  - { at: 0, x: -1.7, zoom: 0.9 }
  - { at: 3, x: 0.2, zoom: 1.15 }
```

A beat plays an action on one cast member from `at`, for `for` seconds or until that member's
next beat. Outside a beat a character idles. `to` moves them across the stage, facing the way
they walk; `face` overrides that; `say` shows a speech bubble for the length of the beat.

#### Shots and cuts

Instead of easing the camera between keys, a scene can list shots. Each shot is a framing that
holds until the next one, and the change between them is a hard cut. A shot is resolved against
where its subjects are standing, so it follows them.

```yaml
rig: human
backdrop: { kind: room, hue: 205 }            # an office interior; "hills" is the default
cast:
  vale:  { seed: 4127, x: -4.4, look: 0.5 }   # look: head turn; 0 faces the viewer
  quinn: { seed: 2718, x: 1.0, face: left, look: 0.5 }
beats:
  - { at: 17.6, who: vale, do: idle, look: 0 }                 # turn to camera from here on
shots:
  - { at: 0.0,  size: wide }
  - { at: 2.6,  size: medium, on: vale, place: left }
  - { at: 8.0,  size: close,  on: vale, place: left, push: 0.08 }
  - { at: 12.4, size: two,    on: [vale, quinn] }
```

| Size | Frames |
|---|---|
| `wide` | Everyone, head to toe, with room around them |
| `full` | The subject head to toe |
| `two` | Two subjects from about the waist up |
| `medium` | One subject from about the waist up |
| `close` | Head and shoulders |
| `extreme` | The face |

`place` is `auto` by default: a lone subject gets looking room, sitting on a golden section with
space on the side they face. `left`, `right`, and `centre` override it. `push` is a slow push-in
over the shot: `0.1` ends 10% tighter. `frame: left` or `right` shoots past a dark out-of-focus
shape on that side. `via: fade` arrives by a dip to black instead of a cut. The set behind the
cast goes softer the tighter the shot. In tight shots speech appears as a caption along the bottom
instead of a bubble.

A scene can also set `title` (a card that opens it) and `letterbox` (a wider picture shape, such
as `2.1`, made with black bars). Every scene fades out at the end.

Open the scene view with the screen icon in the toolbar. Scrub with the slider or by dragging on a
timeline lane. In `npm run dev`, the record button plays the scene once and saves it to
`out/<scene>.webm` (1280 by 720, 30 fps).

### Characters

```yaml
# data/characters/moss.yaml        a pinned character
seed: 4127
overrides:
  warmth: 0.82                     # warmth | height | weight | head | energy, 0..1
```

The page writes back to the same files: clicking a seed pins it as `data/characters/<seed>.yaml`
(clicking again removes that file), and the trait sliders save to a pinned character's file.

## Layout

| Path | What it holds |
|---|---|
| `data/` | Actions, skins, and pinned characters, as YAML. |
| `src/rig.ts` | The part registry: parts, hierarchy, sizes, rest positions. Declared once. |
| `src/character.ts` | A character is a seed plus overrides; traits are derived from the seed. |
| `src/data.ts` | The file contracts and their validation, shared by the server, CLI, and build. |
| `src/curves.ts` | The shape formulas and the motion waves. Add a curve or a wave here and files can use it. |
| `src/skins.ts` | Turns a skin file into a skin: one function draws every part from its formula. |
| `src/render.ts` | `pose()` (state over time) and `render()` (one pose to one picture). Both pure. |
| `src/scene.ts` | A scene's state at time t (who is where, doing what, camera) and how it is drawn. |
| `src/main.ts`, `src/sceneview.ts` | The grid viewer and the scene view. |
| `tools/`, `vite.config.ts`, `bin/toon.mjs` | File loading, the CLI, and the dev server plugin. |

## Rules

- Action values are relative to the part's own size, so one action fits every character.
- Characters describe traits; skins decide what traits look like.
- Artwork and motion are formulas from a closed list, so every file can be checked.
- A skin cannot change the part list. New parts go in the rig, with a neutral default.

## Phases

1. Core: rig, generator, four actions, two skins, grid viewer (done)
2. Tuning loop: solo view, scrubber, slow motion, onion skinning, lock and reroll, sliders, coverage matrix (done)
3. Files: characters, actions, and skins as files, hot reload, CLI (done)
4. Artwork skins: formula-based parts, wave cadences, anchors, swap sets (done; imported SVG or PNG parts still to come)
5. Scene: several characters, background, camera, timeline, export (done)
6. Human rig, head turns, shot-based camera with cuts, an office scene (done)
7. Looks: proportions, fixed palettes, line weight, cel shading, tube limbs, follow-through, skin-aware sets, depth of field, film finish (done)
