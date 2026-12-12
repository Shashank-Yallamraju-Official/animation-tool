// The file contracts. Everything in data/ is parsed, then checked here, so the
// dev server, the CLI and the static build all agree on what is valid.
import { nearest, type Action, type EaseName, type Track, type Wave } from "./actions";
import type { Character } from "./character";
import { CURVES, WAVES } from "./curves";
import { PROPS, RIGS, TRAIT_KEYS, partIds, rigOf, type Proportions, type Traits } from "./rig";
import { SHOT_SIZES, type Beat, type CamKey, type Scene, type Shot } from "./scene";

const EASES: readonly EaseName[] = ["linear", "inOut", "outBack"];

/** A number, or [low, high, trait]: the character's trait picks a value in the range. */
export type Param = number | [number, number, keyof Traits];
export type ShapeSpec = {
  shape: string; // a curve from src/curves.ts
  params: Record<string, Param>;
  rotate?: Param; // degrees
  scale?: [number, number];
  anchor?: [number, number];
  color?: string; // a colour role from the skin, or a literal like "#f2f2f2"
  fill?: boolean; // override the skin's style for this part
  stroke?: number;
  swaps?: Record<string, ShapeSpec>;
};
export type SkinData = {
  id: string;
  rig: string;
  /** Size multipliers per part: a number, or [width, height]. Face parts follow the head. */
  proportions: Proportions;
  parts: Record<string, ShapeSpec>;
  /** Named colours: computed from traits (h, s, l), or picked from a fixed list of swatches by a trait. */
  colors: Record<string, { h: Param; s: Param; l: Param } | { pick: string[]; by: keyof Traits }>;
  style: {
    fill: boolean;
    stroke: number; // inner line width, in character units
    line: string; // "self" | "paper" | "ink" | "shade" (a darker tone of each fill) | a literal colour
    cast: number; // hard offset shadow under each piece
    outer: number; // a heavier line around the whole figure's silhouette
    wobble: number; // hand-drawn boil: how far outlines jitter between redraws
    shade: number; // cel shading: strength of the shadow on the side away from the light
    rim: number; // strength of a light edge on the side facing the light
    glint: boolean; // a highlight in each eye
    limbs: "parts" | "tube"; // tube: each arm and leg is one curved stroke instead of rigid segments
  };
  light: [number, number]; // the direction light travels across the frame, e.g. [0.6, 0.8] is from upper left
  /** Colours and switches for the set behind the characters, so it belongs to the skin. */
  backdrop: Record<string, string | boolean>;
  /** Finishing over the whole frame. */
  grade: { tint: string; amount: number; vignette: number; grain: number; halftone: number; weave: number };
  caption: { fill: string; text: string; radius: number; font: "sans" | "serif" | "mono" };
  palette: { hue: [number, number]; saturation: number; lightness: [number, number] };
  motion: { ease: EaseName; exaggeration: number; fps: number | null };
  scene: { shadow: "soft" | "hard" };
};
export type PinnedCharacter = Character & { name: string };
export type ToonData = {
  actions: Action[];
  skins: SkinData[];
  characters: PinnedCharacter[];
  scenes: Scene[];
  errors: string[];
  dev: boolean;
};

/** One parsed file: its path, raw text (for line numbers) and parsed value. */
export type Source = { file: string; text: string; value: unknown; parseError?: string };

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isPair = (v: unknown): v is [number, number] => Array.isArray(v) && v.length === 2 && v.every(isNum);
const idOf = (file: string) => file.replace(/^.*\//, "").replace(/\.ya?ml$/, "");
const rigNames = Object.keys(RIGS);
// What a skin may recolour or switch in the set. Colours are CSS colours; grid and foreground are on/off.
export const BACKDROP_KEYS = ["wall", "wallLow", "rail", "floor", "base", "window", "slat", "frame", "art", "art2", "cabinet", "line", "glow", "grid", "foreground"] as const;

function lineOf(text: string, needle: string): number {
  const i = text.split("\n").findIndex((l) => l.includes(needle));
  return i < 0 ? 1 : i + 1;
}

export function assemble(src: { actions: Source[]; skins: Source[]; characters: Source[]; scenes?: Source[] }): Omit<ToonData, "dev"> {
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
    // The folder names the rig: data/actions/<rig>/<action>.yaml
    const rig = s.file.split("/").slice(-2)[0];
    if (!rigNames.includes(rig)) {
      errors.push(`${s.file}  actions live in a folder named after their rig. "${rig}" is not a rig. Did you mean "${nearest(rig, rigNames)}"?`);
      continue;
    }
    const PART_IDS = partIds(rig);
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
    const swaps: Action["swaps"] = {};
    const waveNames = Object.keys(WAVES);
    for (const [key, track] of Object.entries(isObj(v.tracks) ? v.tracks : {})) {
      const [part, prop, extra] = key.split(".");
      if (!PART_IDS.includes(part))
        err(s, key, `unknown part "${part}" in "${key}". Did you mean "${nearest(part, PART_IDS)}"?`);
      else if (extra === undefined && prop === "swap") {
        // Named artwork variants: [open, wide, open] spaced evenly, or [[0, open], [0.2, wide]].
        const list = Array.isArray(track) ? track : [];
        const keys = list.map((k, i): [number, string] | null =>
          typeof k === "string" ? [i / list.length, k] : Array.isArray(k) && isNum(k[0]) && typeof k[1] === "string" ? [k[0], k[1]] : null,
        );
        if (!keys.length || keys.includes(null)) err(s, key, `"${key}" must be a list of names, or a list of [time, name] pairs.`);
        else swaps[part] = keys as [number, string][];
      } else if (extra !== undefined || !(PROPS as readonly string[]).includes(prop))
        err(s, key, `unknown property "${prop}" in "${key}". Did you mean "${nearest(prop ?? "", [...PROPS, "swap"])}"?`);
      else if (isObj(track)) {
        // A cadence: { fn: sine, amp: 0.1, cycles: 1, phase: 0, bias: 0, decay: 4 }
        const known = ["fn", "amp", "cycles", "phase", "bias", "decay"];
        const bad = Object.keys(track).find((k) => !known.includes(k));
        if (!waveNames.includes(String(track.fn)))
          err(s, key, `unknown wave "${track.fn}" in "${key}". Did you mean "${nearest(String(track.fn), waveNames)}"?`);
        else if (bad) err(s, key, `unknown wave setting "${bad}" in "${key}". Did you mean "${nearest(bad, known)}"?`);
        else if (!isNum(track.amp)) err(s, key, `"${key}" needs a numeric "amp".`);
        else {
          const num = (k: string, d: number) => (isNum(track[k]) ? (track[k] as number) : d);
          tracks[key] = { fn: String(track.fn), amp: track.amp, cycles: num("cycles", 1), phase: num("phase", 0), bias: num("bias", 0), decay: num("decay", 4) } satisfies Wave;
        }
      } else if (!Array.isArray(track) || !track.length || !(track.every(isNum) || track.every(isPair)))
        err(s, key, `"${key}" must be a list of numbers, a list of [time, value] pairs, or a wave like { fn: sine, amp: 0.1 }.`);
      else tracks[key] = track as Track;
    }
    actions.push({ id: idOf(s.file), rig, duration: v.duration, ease, tracks, swaps });
  }

  const skins: SkinData[] = [];
  for (const s of src.skins.filter(usable)) {
    const v = s.value as Record<string, unknown>;
    // Artwork: one formula per part. handL/handR and footL/footR may share "hand" and "foot".
    const rig = v.rig === undefined ? "blob" : String(v.rig);
    if (!rigNames.includes(rig)) {
      err(s, "rig", `unknown rig "${rig}". Did you mean "${nearest(rig, rigNames)}"?`);
      continue;
    }
    const PART_IDS = partIds(rig);
    function readParam(val: unknown, where: string): Param | null {
      if (isNum(val)) return val;
      if (Array.isArray(val) && val.length === 3 && isNum(val[0]) && isNum(val[1])) {
        if ((TRAIT_KEYS as readonly string[]).includes(val[2])) return [val[0], val[1], val[2]];
        err(s, where, `unknown trait "${val[2]}" in "${where}". Did you mean "${nearest(String(val[2]), TRAIT_KEYS)}"?`);
        return null;
      }
      err(s, where, `"${where}" must be a number, or [low, high, trait].`);
      return null;
    }
    const curveNames = Object.keys(CURVES);
    const SPEC_KEYS = ["shape", "rotate", "scale", "anchor", "color", "fill", "stroke", "swaps"];
    const colors: SkinData["colors"] = {};
    for (const [name, raw] of Object.entries(isObj(v.colors) ? v.colors : {})) {
      const c = isObj(raw) ? raw : {};
      if (Array.isArray(c.pick)) {
        // A fixed list of swatches; one of the character's traits chooses which.
        if (!c.pick.length || !c.pick.every((x) => typeof x === "string")) err(s, name, `"${name}.pick" must be a list of colours.`);
        else if (!(TRAIT_KEYS as readonly string[]).includes(String(c.by)))
          err(s, name, `"${name}.by" must name a trait. Did you mean "${nearest(String(c.by), TRAIT_KEYS)}"?`);
        else colors[name] = { pick: c.pick as string[], by: c.by as keyof Traits };
        continue;
      }
      const h = readParam(c.h, name), sat = readParam(c.s, name), l = readParam(c.l, name);
      if (h !== null && sat !== null && l !== null) colors[name] = { h, s: sat, l };
    }
    const roles = ["body", "head", "limb", "eye", ...Object.keys(colors)];
    const readSpec = (raw: unknown, where: string): ShapeSpec | null => {
      if (!isObj(raw) || !curveNames.includes(String(raw.shape))) {
        const got = isObj(raw) ? raw.shape : raw;
        err(s, where, `unknown shape "${got}" for "${where}". Did you mean "${nearest(String(got), curveNames)}"?`);
        return null;
      }
      const def = CURVES[String(raw.shape)];
      const spec: ShapeSpec = { shape: String(raw.shape), params: {} };
      for (const [k, val] of Object.entries(raw)) {
        if (k === "shape") continue;
        if (k === "rotate") {
          const r = readParam(val, k);
          if (r !== null) spec.rotate = r;
        } else if (k === "scale") spec.scale = isPair(val) ? val : isNum(val) ? [val, val] : undefined;
        else if (k === "anchor") spec.anchor = isPair(val) ? val : undefined;
        else if (k === "fill") spec.fill = val !== false;
        else if (k === "stroke") spec.stroke = isNum(val) ? val : undefined;
        else if (k === "color") {
          if (typeof val === "string" && (val.startsWith("#") || roles.includes(val))) spec.color = val;
          else err(s, `color: ${val}`, `unknown colour "${val}" for "${where}". Use a literal like "#f2f2f2" or one of: ${roles.join(", ")}.`);
        }
        else if (k === "swaps") {
          spec.swaps = {};
          for (const [name, sub] of Object.entries(isObj(val) ? val : {})) {
            const sp = readSpec(sub, name);
            if (sp) spec.swaps[name] = sp;
          }
        } else if (k in def.params) {
          const r = readParam(val, k);
          if (r !== null) spec.params[k] = r;
        } else
          err(s, k, `"${raw.shape}" has no setting "${k}" (in "${where}"). Did you mean "${nearest(k, [...Object.keys(def.params), ...SPEC_KEYS])}"?`);
      }
      return spec;
    };
    const parts: Record<string, ShapeSpec> = {};
    const partKeys = [...new Set(PART_IDS.filter((p) => p !== "root").flatMap((p) => [p, p.replace(/[LR]$/, "")]))];
    for (const [k, raw] of Object.entries(isObj(v.parts) ? v.parts : {})) {
      if (!partKeys.includes(k)) {
        err(s, k, `unknown part "${k}". Did you mean "${nearest(k, partKeys)}"?`);
        continue;
      }
      const spec = readSpec(raw, k);
      if (spec) parts[k] = spec;
    }
    const proportions: Proportions = {};
    for (const [k, val] of Object.entries(isObj(v.proportions) ? v.proportions : {})) {
      if (!partKeys.includes(k)) err(s, k, `unknown part "${k}" in proportions. Did you mean "${nearest(k, partKeys)}"?`);
      else if (isNum(val) && val > 0) proportions[k] = val;
      else if (isPair(val) && val[0] > 0 && val[1] > 0) proportions[k] = val;
      else err(s, k, `proportion "${k}" must be a number above 0, or [width, height].`);
    }
    for (const { id, optional } of rigOf(rig))
      if (id !== "root" && !optional && !parts[id] && !parts[id.replace(/[LR]$/, "")])
        err(s, "parts", `no shape for part "${id}". It will be drawn as a plain ellipse.`);
    const st = isObj(v.style) ? v.style : {};
    if (st.line !== undefined && !["self", "paper", "ink", "shade"].includes(String(st.line)) && !String(st.line).startsWith("#"))
      err(s, "line", `unknown line "${st.line}". Use "self", "paper", "ink", "shade", or a literal colour like "#111".`);
    // Catch typos in the free-form blocks: every key must be one the tool knows.
    const known = (block: string, obj: Record<string, unknown>, keys: readonly string[]) => {
      for (const k of Object.keys(obj)) if (!keys.includes(k)) err(s, k, `unknown ${block} setting "${k}". Did you mean "${nearest(k, keys)}"?`);
    };
    const bd = isObj(v.backdrop) ? v.backdrop : {};
    const gr = isObj(v.grade) ? v.grade : {};
    const cap = isObj(v.caption) ? v.caption : {};
    known("style", st, ["fill", "stroke", "line", "cast", "outer", "wobble", "shade", "rim", "glint", "limbs"]);
    known("backdrop", bd, BACKDROP_KEYS);
    known("grade", gr, ["tint", "amount", "vignette", "grain", "halftone", "weave"]);
    known("caption", cap, ["fill", "text", "radius", "font"]);
    const backdrop: SkinData["backdrop"] = {};
    for (const [k, val] of Object.entries(bd)) if (typeof val === "string" || typeof val === "boolean") backdrop[k] = val;
    const num = (val: unknown, d: number) => (isNum(val) ? val : d);
    const p = isObj(v.palette) ? v.palette : {};
    const m = isObj(v.motion) ? v.motion : {};
    const sc = isObj(v.scene) ? v.scene : {};
    if (m.ease !== undefined && !EASES.includes(m.ease as EaseName))
      err(s, "ease", `unknown ease "${m.ease}". Did you mean "${nearest(String(m.ease), EASES)}"?`);
    if (sc.shadow !== undefined && sc.shadow !== "soft" && sc.shadow !== "hard")
      err(s, "shadow", `unknown shadow "${sc.shadow}". Use "soft" or "hard".`);
    skins.push({
      id: idOf(s.file),
      rig,
      proportions,
      parts,
      colors,
      style: {
        fill: st.fill !== false,
        stroke: isNum(st.stroke) ? st.stroke : 0,
        line: typeof st.line === "string" && (["paper", "ink", "shade"].includes(st.line) || st.line.startsWith("#")) ? st.line : "self",
        cast: num(st.cast, 0),
        outer: num(st.outer, 0),
        wobble: num(st.wobble, 0),
        shade: num(st.shade, 0),
        rim: num(st.rim, 0),
        glint: st.glint === true,
        limbs: st.limbs === "tube" ? "tube" : "parts",
      },
      light: isPair(v.light) ? v.light : [0.6, 0.8],
      backdrop,
      grade: {
        tint: typeof gr.tint === "string" ? gr.tint : "#ffffff",
        amount: num(gr.amount, 0),
        vignette: num(gr.vignette, 0),
        grain: num(gr.grain, 0),
        halftone: num(gr.halftone, 0),
        weave: num(gr.weave, 0),
      },
      caption: {
        fill: typeof cap.fill === "string" ? cap.fill : "",
        text: typeof cap.text === "string" ? cap.text : "#1b1c22",
        radius: num(cap.radius, 18),
        font: cap.font === "serif" || cap.font === "mono" ? cap.font : "sans",
      },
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

  // Scenes come last: they refer to actions and pinned characters by name.
  const scenes: Scene[] = [];
  for (const s of (src.scenes ?? []).filter(usable)) {
    const v = s.value as Record<string, unknown>;
    const rig = v.rig === undefined ? "blob" : String(v.rig);
    if (!rigNames.includes(rig)) {
      err(s, "rig", `unknown rig "${rig}". Did you mean "${nearest(rig, rigNames)}"?`);
      continue;
    }
    const actionIds = actions.filter((a) => a.rig === rig).map((a) => a.id);
    if (!isNum(v.duration) || v.duration <= 0) {
      err(s, "duration", `"duration" must be a number of seconds greater than 0.`);
      continue;
    }
    const cast: Scene["cast"] = {};
    for (const [who, raw] of Object.entries(isObj(v.cast) ? v.cast : {})) {
      const m = isObj(raw) ? raw : {};
      let character: Character | null = null;
      if (typeof m.character === "string") {
        const pc = characters.find((c) => c.name === m.character);
        if (pc) character = { seed: pc.seed, overrides: pc.overrides };
        else {
          const names = characters.map((c) => c.name);
          err(s, who, `"${who}" uses character "${m.character}", which is not pinned in data/characters.${names.length ? ` Did you mean "${nearest(m.character, names)}"?` : ""}`);
        }
      } else if (isNum(m.seed)) character = { seed: m.seed };
      else err(s, who, `cast member "${who}" needs a "seed" number or a "character" name.`);
      if (m.face !== undefined && m.face !== "left" && m.face !== "right") err(s, who, `"face" must be "left" or "right".`);
      if (character) cast[who] = { character, x: isNum(m.x) ? m.x : 0, face: m.face === "left" ? "left" : "right", look: isNum(m.look) ? m.look : 0 };
    }
    const names = Object.keys(cast);
    const beats: Beat[] = [];
    for (const raw of Array.isArray(v.beats) ? v.beats : []) {
      const b = isObj(raw) ? raw : {};
      const tag = `who: ${b.who}`;
      if (!isNum(b.at)) err(s, tag, `every beat needs a numeric "at" time.`);
      else if (!names.includes(String(b.who)))
        err(s, tag, `beat at ${b.at}: "${b.who}" is not in the cast.${names.length ? ` Did you mean "${nearest(String(b.who), names)}"?` : ""}`);
      else if (!actionIds.includes(String(b.do)))
        err(s, `do: ${b.do}`, `beat at ${b.at}: the ${rig} rig has no action "${b.do}". Did you mean "${nearest(String(b.do), actionIds)}"?`);
      else
        beats.push({
          at: b.at,
          who: String(b.who),
          do: String(b.do),
          for: isNum(b.for) && b.for > 0 ? b.for : undefined,
          to: isNum(b.to) ? b.to : undefined,
          say: typeof b.say === "string" ? b.say : undefined,
          face: b.face === "left" || b.face === "right" ? b.face : undefined,
          look: isNum(b.look) ? b.look : undefined,
        });
    }
    const camera: CamKey[] = [];
    for (const raw of Array.isArray(v.camera) ? v.camera : []) {
      const c = isObj(raw) ? raw : {};
      if (!isNum(c.at)) err(s, "camera", `every camera key needs a numeric "at" time.`);
      else camera.push({ at: c.at, x: isNum(c.x) ? c.x : 0, y: isNum(c.y) ? c.y : -1.1, zoom: isNum(c.zoom) && c.zoom > 0 ? c.zoom : 1 });
    }
    if (!camera.length) camera.push({ at: 0, x: 0, y: -1.1, zoom: 1 });
    // Shots: each one is a framing that holds until the next. The change between them is a cut.
    const shots: Shot[] = [];
    for (const raw of Array.isArray(v.shots) ? v.shots : []) {
      const c = isObj(raw) ? raw : {};
      const on = (Array.isArray(c.on) ? c.on : c.on === undefined ? [] : [c.on]).map(String);
      const missing = on.find((w) => !names.includes(w));
      const tag = `size: ${c.size}`;
      if (!isNum(c.at)) err(s, tag, `every shot needs a numeric "at" time.`);
      else if (!(SHOT_SIZES as readonly string[]).includes(String(c.size)))
        err(s, tag, `shot at ${c.at}: unknown size "${c.size}". Did you mean "${nearest(String(c.size), SHOT_SIZES)}"?`);
      else if (missing) err(s, tag, `shot at ${c.at}: "${missing}" is not in the cast. Did you mean "${nearest(missing, names)}"?`);
      else if (c.place !== undefined && !["auto", "left", "centre", "right"].includes(String(c.place)))
        err(s, tag, `shot at ${c.at}: "place" must be auto, left, centre or right.`);
      else if (c.frame !== undefined && !["left", "right"].includes(String(c.frame)))
        err(s, tag, `shot at ${c.at}: "frame" must be left or right.`);
      else if (c.via !== undefined && !["cut", "fade"].includes(String(c.via)))
        err(s, tag, `shot at ${c.at}: "via" must be cut or fade.`);
      else
        shots.push({
          at: c.at,
          size: c.size as Shot["size"],
          on: on.length ? on : names,
          place: (c.place as Shot["place"]) ?? "auto",
          push: isNum(c.push) ? c.push : 0,
          frame: c.frame as Shot["frame"],
          via: c.via === "fade" ? "fade" : "cut",
        });
    }
    const bd = isObj(v.backdrop) ? v.backdrop : {};
    scenes.push({
      id: idOf(s.file),
      duration: v.duration,
      rig,
      title: typeof v.title === "string" ? v.title : undefined,
      letterbox: isNum(v.letterbox) && v.letterbox > 16 / 9 ? v.letterbox : undefined,
      backdrop: {
        kind: bd.kind === "room" ? "room" : "hills",
        hue: isNum(bd.hue) ? bd.hue : 230,
        hills: isNum(bd.hills) ? Math.max(0, Math.min(6, Math.round(bd.hills))) : 3,
        seed: isNum(bd.seed) ? bd.seed : 1,
      },
      shots: shots.sort((a, b) => a.at - b.at),
      cast,
      beats: beats.sort((a, b) => a.at - b.at),
      camera: camera.sort((a, b) => a.at - b.at),
    });
  }

  if (!actions.length) errors.push("data/actions  no valid actions found.");
  if (!skins.length) errors.push("data/skins  no valid skins found.");
  return { actions, skins, characters, scenes, errors };
}
