// The file contracts. Everything in data/ is parsed, then checked here, so the
// dev server, the CLI and the static build all agree on what is valid.
import { nearest, type Action, type EaseName, type Track } from "./actions";
import type { Character } from "./character";
import { PART_IDS, PROPS, TRAIT_KEYS, type Traits } from "./rig";

const EASES: readonly EaseName[] = ["linear", "inOut", "outBack"];

export type SkinData = {
  id: string;
  draw: string;
  palette: { hue: [number, number]; saturation: number; lightness: [number, number] };
  motion: { ease: EaseName; exaggeration: number; fps: number | null };
  scene: { shadow: "soft" | "hard" };
};
export type PinnedCharacter = Character & { name: string };
export type ToonData = {
  actions: Action[];
  skins: SkinData[];
  characters: PinnedCharacter[];
  errors: string[];
  dev: boolean;
};

/** One parsed file: its path, raw text (for line numbers) and parsed value. */
export type Source = { file: string; text: string; value: unknown; parseError?: string };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isPair = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(isNum);
const idOf = (file: string) => file.replace(/^.*\//, "").replace(/\.ya?ml$/, "");

function lineOf(text: string, needle: string): number {
  const i = text.split("\n").findIndex((l) => l.includes(needle));
  return i < 0 ? 1 : i + 1;
}

export function assemble(
  src: { actions: Source[]; skins: Source[]; characters: Source[] },
  drawSets: string[],
): Omit<ToonData, "dev"> {
  const errors: string[] = [];
  const err = (s: Source, needle: string, msg: string) => errors.push(`${s.file}:${lineOf(s.text, needle)}  ${msg}`);
  const usable = (s: Source) => {
    if (s.parseError) errors.push(`${s.file}  ${s.parseError}`);
    else if (!isObj(s.value)) errors.push(`${s.file}:1  expected a mapping of keys to values.`);
    return !s.parseError && isObj(s.value);
  };

  const actions: Action[] = [];
  for (const s of src.actions.filter(usable)) {
    const v = s.value as Record<string, unknown>;
    if (!isNum(v.duration) || v.duration <= 0) {
      err(s, "duration", `"duration" must be a number of seconds greater than 0.`);
      continue;
    }
    let ease: EaseName | undefined;
    if (v.ease !== undefined) {
      if (EASES.includes(v.ease as EaseName)) ease = v.ease as EaseName;
      else err(s, "ease", `unknown ease "${v.ease}". Did you mean "${nearest(String(v.ease), EASES)}"?`);
    }
    const tracks: Record<string, Track> = {};
    for (const [key, track] of Object.entries(isObj(v.tracks) ? v.tracks : {})) {
      const [part, prop, extra] = key.split(".");
      if (!PART_IDS.includes(part))
        err(s, key, `unknown part "${part}" in "${key}". Did you mean "${nearest(part, PART_IDS)}"?`);
      else if (extra !== undefined || !(PROPS as readonly string[]).includes(prop))
        err(s, key, `unknown property "${prop}" in "${key}". Did you mean "${nearest(prop ?? "", PROPS)}"?`);
      else if (!Array.isArray(track) || !track.length || !(track.every(isNum) || track.every(isPair)))
        err(s, key, `"${key}" must be a list of numbers, or a list of [time, value] pairs.`);
      else tracks[key] = track as Track;
    }
    actions.push({ id: idOf(s.file), duration: v.duration, ease, tracks });
  }

  const skins: SkinData[] = [];
  for (const s of src.skins.filter(usable)) {
    const v = s.value as Record<string, unknown>;
    if (!drawSets.includes(String(v.draw))) {
      err(s, "draw", `unknown draw set "${v.draw}". Did you mean "${nearest(String(v.draw), drawSets)}"?`);
      continue;
    }
    const p = isObj(v.palette) ? v.palette : {};
    const m = isObj(v.motion) ? v.motion : {};
    const sc = isObj(v.scene) ? v.scene : {};
    if (m.ease !== undefined && !EASES.includes(m.ease as EaseName))
      err(s, "ease", `unknown ease "${m.ease}". Did you mean "${nearest(String(m.ease), EASES)}"?`);
    if (sc.shadow !== undefined && sc.shadow !== "soft" && sc.shadow !== "hard")
      err(s, "shadow", `unknown shadow "${sc.shadow}". Use "soft" or "hard".`);
    skins.push({
      id: idOf(s.file),
      draw: String(v.draw),
      palette: {
        hue: isPair(p.hue) ? p.hue : [215, 18],
        saturation: isNum(p.saturation) ? p.saturation : 50,
        lightness: isPair(p.lightness) ? p.lightness : [60, 60],
      },
      motion: {
        ease: EASES.includes(m.ease as EaseName) ? (m.ease as EaseName) : "inOut",
        exaggeration: isNum(m.exaggeration) ? m.exaggeration : 1,
        fps: isNum(m.fps) && m.fps > 0 ? m.fps : null,
      },
      scene: { shadow: sc.shadow === "hard" ? "hard" : "soft" },
    });
  }

  const characters: PinnedCharacter[] = [];
  for (const s of src.characters.filter(usable)) {
    const v = s.value as Record<string, unknown>;
    if (!isNum(v.seed)) {
      err(s, "seed", `"seed" must be a number.`);
      continue;
    }
    const overrides: Partial<Traits> = {};
    for (const [k, val] of Object.entries(isObj(v.overrides) ? v.overrides : {})) {
      if (!(TRAIT_KEYS as readonly string[]).includes(k))
        err(s, k, `unknown trait "${k}". Did you mean "${nearest(k, TRAIT_KEYS)}"?`);
      else if (!isNum(val) || val < 0 || val > 1) err(s, k, `trait "${k}" must be a number from 0 to 1.`);
      else overrides[k as keyof Traits] = val;
    }
    characters.push({ name: idOf(s.file), seed: v.seed, overrides });
  }

  if (!actions.length) errors.push("data/actions  no valid actions found.");
  if (!skins.length) errors.push("data/skins  no valid skins found.");
  return { actions, skins, characters, errors };
}
