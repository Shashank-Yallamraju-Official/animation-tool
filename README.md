# animation-tool

Generate rigged 2D characters quickly and see each one performing a set of actions, in swappable skins.

```
frame = render(rig, character, action, t, skin)
```

## Run

```
npm install
npm run build      # type-checks, then writes dist/toon-bench.html
open dist/toon-bench.html
```

## Layout

| File | What it holds |
|---|---|
| `src/rig.ts` | The part registry: parts, hierarchy, sizes, rest positions. Declared once. |
| `src/character.ts` | A character is a seed plus overrides; traits are derived from the seed. |
| `src/actions.ts` | Clips: keyframe tracks on `part.prop`, in normalized units. Validation with suggestions. |
| `src/skins.ts` | The skin contract: palette from traits, a draw function per part, motion profile, scene. |
| `src/render.ts` | `pose()` (state over time) and `render()` (one pose to one picture). Both pure. |
| `src/main.ts` | The grid viewer. |

## Rules

- Action values are relative to the part's own size, so one action fits every character.
- Characters describe traits; skins decide what traits look like.
- A skin cannot change the part list. New parts go in the rig, with a neutral default.

## Phases

1. Core: rig, generator, four actions, two skins, grid viewer (done)
2. Tuning loop: solo view, scrubber, slow motion, onion skinning, lock and reroll, sliders, coverage matrix (done)
3. Files: characters, actions, and skins as files, hot reload, CLI
4. Artwork skins: imported SVG or PNG parts, anchors, swap sets
5. Scene: several characters, background, camera, timeline, export
