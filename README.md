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
| `npx toon new action <name>` | Start a new action file. A new file is a new column. |

## Data

Everything you tune is a file in `data/`, and everything in it is mathematics: shapes are
named curves, motion is keyframes or named waves.

### Actions: motion

```yaml
# data/actions/move.yaml           one file per action; the file name is its id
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

Parts: `root`, `body`, `head`, `eyes`, `handL`, `handR`, `footL`, `footR`.
Properties: `x`, `y` (multiples of the part's own size), `rot` (degrees), `sx`, `sy`, `o`, `swap`.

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
Each shape is fitted to its part's box. Optional per shape: `rotate`, `scale`, `anchor`, `swaps`.
If a skin has no variant for a swap an action asks for, the base shape is used.

| Shape | Formula | Settings |
|---|---|---|
| `superellipse` | `|x|^n + |y|^n = 1` | `n` (2 ellipse, more is boxier, 1 diamond, less is a star) |
| `superformula` | `r = (|cos(mθ/4)|^n2 + |sin(mθ/4)|^n3)^(-1/n1)` | `m` lobes, `n1`, `n2`, `n3` |
| `harmonic` | `r = 1 + Σ (amp/j)·cos(j·k·θ + j·twist)` | `k`, `amp`, `terms`, `twist` |
| `rose` | `r = cos(kθ)` | `k` |
| `epicycloid` | circle rolling outside a circle | `k` cusps |
| `hypocycloid` | circle rolling inside a circle | `k` cusps |
| `lissajous` | `x = sin(a·t + δπ), y = sin(b·t)` | `a`, `b`, `delta` |
| `polygon` | regular polygon | `sides` |

The five skins: `soft` (superellipses, smooth), `cutout` (polygons, on twos), `gielis`
(superformula, on threes), `cycloid` (rolling-circle line art, on ones), `harmonic` (Fourier blobs).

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
| `src/main.ts` | The grid viewer. |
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
5. Scene: several characters, background, camera, timeline, export
