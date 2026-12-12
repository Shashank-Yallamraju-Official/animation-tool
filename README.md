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

Everything you tune is a file in `data/`.

```yaml
# data/actions/react.yaml          one file per action; the file name is its id
duration: 1.8
ease: outBack                      # linear | inOut | outBack
tracks:
  root.y: [[0, 0], [0.22, -0.16], [0.4, 0], [1, 0]]   # [time 0..1, value] pairs
  body.sy: [1, 1.1, 1]                                  # or values spaced evenly
```

```yaml
# data/characters/moss.yaml        a pinned character
seed: 4127
overrides:
  warmth: 0.82                     # warmth | height | weight | head | energy, 0..1
```

```yaml
# data/skins/soft.yaml
draw: soft                         # artwork set, defined in src/skins.ts
palette: { hue: [215, 18], saturation: 58, lightness: [60, 60] }   # [cool, warm]
motion: { ease: inOut, exaggeration: 1.2, fps: null }              # fps: 12 = stepped
scene: { shadow: soft }
```

Parts: `root`, `body`, `head`, `eyes`, `handL`, `handR`, `footL`, `footR`.
Properties: `x`, `y` (multiples of the part's own size), `rot` (degrees), `sx`, `sy`, `o`.

The page writes back to the same files: clicking a seed pins it as `data/characters/<seed>.yaml`
(clicking again removes that file), and the trait sliders save to a pinned character's file.

## Layout

| Path | What it holds |
|---|---|
| `data/` | Actions, skins, and pinned characters, as YAML. |
| `src/rig.ts` | The part registry: parts, hierarchy, sizes, rest positions. Declared once. |
| `src/character.ts` | A character is a seed plus overrides; traits are derived from the seed. |
| `src/data.ts` | The file contracts and their validation, shared by the server, CLI, and build. |
| `src/skins.ts` | Artwork sets (a draw function per part) and how a skin file becomes a skin. |
| `src/render.ts` | `pose()` (state over time) and `render()` (one pose to one picture). Both pure. |
| `src/main.ts` | The grid viewer. |
| `tools/`, `vite.config.ts`, `bin/toon.mjs` | File loading, the CLI, and the dev server plugin. |

## Rules

- Action values are relative to the part's own size, so one action fits every character.
- Characters describe traits; skins decide what traits look like.
- A skin cannot change the part list. New parts go in the rig, with a neutral default.

## Phases

1. Core: rig, generator, four actions, two skins, grid viewer (done)
2. Tuning loop: solo view, scrubber, slow motion, onion skinning, lock and reroll, sliders, coverage matrix (done)
3. Files: characters, actions, and skins as files, hot reload, CLI (done)
4. Artwork skins: imported SVG or PNG parts, anchors, swap sets
5. Scene: several characters, background, camera, timeline, export
