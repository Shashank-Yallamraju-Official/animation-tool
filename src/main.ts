import initial from "virtual:toon-data";
import type { Action } from "./actions";
import { randomSeed, traitsOf, type Character } from "./character";
import type { ToonData } from "./data";
import { phaseOf, rateOf, render } from "./render";
import { TRAIT_KEYS, partIds, type Traits } from "./rig";
import { createSceneView } from "./sceneview";
import { makeSkin, type Skin, type Theme } from "./skins";

const MIN_ROWS = 8;
const STARTERS = [4127, 2718, 9053, 6602, 1389, 7741, 3310, 8264];
const SPEEDS = [1, 0.5, 0.25];
const SPEED_LABEL: Record<number, string> = { 1: "1×", 0.5: "½×", 0.25: "¼×" };
const ONION = [-1 / 12, -2 / 12]; // the two previous frames at 12 fps
const ICONS: Record<string, string> = {
  idle: "M2 8c2-3 4-3 6 0s4 3 6 0",
  speak: "M3 3.5h10v7H7.5L4.5 13v-2.5H3z",
  move: "M2.5 8h11M9.5 4l4 4-4 4",
  react: "M8 2.5v7M8 12.6v.4",
};
const icon = (id: string) =>
  ICONS[id] ? `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${ICONS[id]}"/></svg>` : `<span class="txt">${id}</span>`;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// A row is a character on the sheet. `name` set = pinned: it has a file in
// data/characters (dev) or is simply locked (static page).
type Row = { character: Character; traits: Traits; name?: string; edited: number; saver?: number };
type Cell = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; row: Row; action: Action; size: number };

let data: ToonData = initial;
let actions: Action[] = [];
let skins: Skin[] = [];
let skin: Skin;
let rows: Row[] = [];
let playing = true;
let speed = 1;
let onion = false;
let mono = false; // silhouette test: everything as a flat black shape
let selected: { row: Row; action: Action } | null = null;
let clock = 0;
let last = performance.now();
let theme: Theme = { paper: "#fff", shadow: "#0003", ink: "#000", dark: true };
let mode: "bench" | "scene" = "bench";
let sceneView: ReturnType<typeof createSceneView> | null = null;
let cells: Cell[] = [];
let solo: Cell | null = null;

function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  theme = {
    paper: cs.getPropertyValue("--paper").trim(),
    shadow: cs.getPropertyValue("--cast").trim(),
    ink: cs.getPropertyValue("--fg").trim(),
    dark: cs.colorScheme.includes("dark"),
  };
}

// ---- data: files in, rows out ---------------------------------------------------

const mkRow = (character: Character, name?: string): Row => ({ character, traits: traitsOf(character), name, edited: 0 });

function applyData(next: ToonData) {
  data = next;
  skins = next.skins.map(makeSkin);
  skin = skins.find((s) => s.id === skin?.id) ?? skins.find((s) => s.id === savedSkin()) ?? skins.find((s) => s.id === "soft") ?? skins[0];
  actions = next.actions.filter((a) => a.rig === skin.rig); // a skin shows the actions written for its rig

  const now = performance.now();
  const fresh = (r: Row) => now - r.edited < 800; // a local edit the file has not caught up with yet
  const names = new Set(next.characters.map((c) => c.name));
  const pinned = next.characters.map((pc) => {
    const old = rows.find((r) => r.name === pc.name);
    if (!old) return mkRow({ seed: pc.seed, overrides: pc.overrides }, pc.name);
    if (!fresh(old)) {
      old.character = { seed: pc.seed, overrides: pc.overrides };
      old.traits = traitsOf(old.character);
    }
    return old;
  });
  for (const r of rows) if (r.name && !names.has(r.name) && fresh(r)) pinned.push(r);
  const taken = new Set(pinned.map((r) => r.character.seed));
  const free = rows.filter((r) => !pinned.includes(r) && !taken.has(r.character.seed));
  free.forEach((r) => (r.name = undefined));
  const total = Math.max(MIN_ROWS, pinned.length);
  for (const seed of STARTERS) {
    if (pinned.length + free.length >= total) break;
    if (!taken.has(seed) && !free.some((r) => r.character.seed === seed)) free.push(mkRow({ seed }));
  }
  while (pinned.length + free.length < total) free.push(mkRow({ seed: randomSeed() }));
  rows = [...pinned, ...free.slice(0, total - pinned.length)];

  rebuild();
  sceneView?.apply();
}

/** Rebuild everything that depends on which actions are showing. */
function rebuild() {
  if (selected) {
    const action = actions.find((a) => a.id === selected!.action.id);
    selected = action && rows.includes(selected.row) ? { row: selected.row, action } : null;
  }
  $("errors").hidden = !data.errors.length;
  $("errors").textContent = data.errors.join("\n");
  buildSkins();
  buildGrid();
  buildCoverage();
  select(selected);
}

function setSkin(id: string) {
  const next = skins.find((x) => x.id === id);
  if (!next || next === skin) return;
  const rigChanged = next.rig !== skin.rig;
  skin = next;
  try {
    localStorage.setItem("toon.skin", skin.id);
  } catch {}
  if (rigChanged) {
    actions = data.actions.filter((a) => a.rig === skin.rig);
    rebuild();
  } else buildSkins();
  draw();
}

const savedSkin = () => {
  try {
    return localStorage.getItem("toon.skin");
  } catch {
    return null;
  }
};

// Write-back: in dev, a pinned character is a file, and the page edits that file.
function save(row: Row) {
  row.edited = performance.now();
  if (!data.dev || !row.name) return;
  clearTimeout(row.saver);
  row.saver = window.setTimeout(() => {
    fetch("/__toon/character", {
      method: "POST",
      body: JSON.stringify({ name: row.name, seed: row.character.seed, overrides: row.character.overrides }),
    }).catch(() => {});
  }, 200);
}

function togglePin(row: Row) {
  row.edited = performance.now();
  if (row.name) {
    if (data.dev) fetch("/__toon/character", { method: "DELETE", body: JSON.stringify({ name: row.name }) }).catch(() => {});
    row.name = undefined;
  } else {
    row.name = String(row.character.seed);
    save(row);
  }
  refreshLabel(row);
}

function reroll() {
  for (const r of rows) {
    if (r.name) continue;
    r.character = { seed: randomSeed() };
    r.traits = traitsOf(r.character);
    refreshLabel(r);
  }
  syncSolo();
  draw();
}

// ---- grid --------------------------------------------------------------------------

function refreshLabel(row: Row) {
  const el = document.getElementById(`seed-${rows.indexOf(row)}`);
  if (!el) return;
  const c = row.character;
  const edited = c.overrides && Object.keys(c.overrides).length > 0;
  const custom = row.name && row.name !== String(c.seed);
  el.textContent = (custom ? row.name! : String(c.seed)) + (edited ? "*" : "");
  el.setAttribute("aria-pressed", String(!!row.name));
  const where = data.dev ? `data/characters/${row.name}.yaml` : "Locked: reroll keeps this one";
  el.title =
    `seed ${c.seed}${edited ? " (edited)" : ""}\n` +
    TRAIT_KEYS.map((k) => `${k} ${row.traits[k].toFixed(2)}`).join("\n") +
    `\n${row.name ? where : data.dev ? "Click to pin as a file" : "Click to lock"}`;
}

function buildGrid() {
  const grid = $("grid");
  grid.replaceChildren();
  grid.style.gridTemplateColumns = `44px repeat(${actions.length}, minmax(0, 1fr))`;
  cells = [];
  grid.appendChild(document.createElement("div"));
  for (const a of actions) {
    const h = document.createElement("div");
    h.className = "head";
    h.title = `${a.id}  ·  ${a.duration}s`;
    h.innerHTML = icon(a.id);
    grid.appendChild(h);
  }
  rows.forEach((row, r) => {
    const label = document.createElement("button");
    label.className = "seed";
    label.id = `seed-${r}`;
    label.addEventListener("click", () => togglePin(row));
    grid.appendChild(label);
    refreshLabel(row);
    for (const action of actions) {
      const canvas = document.createElement("canvas");
      canvas.tabIndex = 0;
      canvas.setAttribute("role", "button");
      canvas.setAttribute("aria-label", `Character ${row.character.seed}, ${action.id}. Open in solo view`);
      const pick = () => select(selected?.row === row && selected.action === action ? null : { row, action });
      canvas.addEventListener("click", pick);
      canvas.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          pick();
        }
      });
      grid.appendChild(canvas);
      cells.push({ canvas, ctx: canvas.getContext("2d")!, row, action, size: 0 });
    }
  });
  resize();
}

function fit(cell: Cell) {
  const dpr = window.devicePixelRatio || 1;
  const size = cell.canvas.clientWidth;
  if (!size || size === cell.size) return;
  cell.size = size;
  cell.canvas.width = cell.canvas.height = Math.round(size * dpr);
  cell.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function resize() {
  cells.forEach(fit);
  if (solo) fit(solo);
  draw();
}

function draw() {
  if (!skin) return;
  if (mode === "scene") return sceneView?.draw();
  for (const c of cells)
    if (c.size) render(c.ctx, c.size, c.row.traits, c.action, phaseOf(c.row.traits, c.action, clock), skin, theme, [], { time: clock, mono: mono ? theme.ink : null });
  if (selected && solo?.size) {
    const { row, action } = selected;
    const phase = phaseOf(row.traits, action, clock);
    render(solo.ctx, solo.size, row.traits, action, phase, skin, theme, onion ? ONION : [], { time: clock, mono: mono ? theme.ink : null });
    if (playing) $<HTMLInputElement>("scrub").value = String(Math.round(phase * 1000));
  }
}

function tick(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (playing) {
    if (mode === "scene") sceneView?.tick(dt * speed);
    else clock += dt * speed;
    draw();
  }
  requestAnimationFrame(tick);
}

// ---- solo view ---------------------------------------------------------------------

function select(next: { row: Row; action: Action } | null) {
  selected = next;
  cells.forEach((c) => c.canvas.classList.toggle("on", !!next && c.row === next.row && c.action === next.action));
  $("solo").hidden = !next;
  syncSolo();
  if (next && solo) {
    fit(solo);
    draw();
  }
}

function syncSolo() {
  if (!selected) return;
  const { row, action } = selected;
  $("solo-name").textContent = `${row.name ?? row.character.seed} · ${action.id}`;
  for (const k of TRAIT_KEYS) {
    const input = $<HTMLInputElement>(`trait-${k}`);
    input.value = String(Math.round(row.traits[k] * 100));
    input.title = `${k} ${row.traits[k].toFixed(2)}`;
  }
}

function buildSolo() {
  const sc = $<HTMLCanvasElement>("solo-canvas");
  solo = { canvas: sc, ctx: sc.getContext("2d")!, row: rows[0], action: actions[0], size: 0 };
  const box = $("traits");
  for (const k of TRAIT_KEYS) {
    // Derived from the trait registry: a new trait gets a slider for free.
    const label = document.createElement("label");
    label.htmlFor = `trait-${k}`;
    label.textContent = k;
    const input = document.createElement("input");
    input.type = "range";
    input.id = `trait-${k}`;
    input.min = "0";
    input.max = "100";
    input.addEventListener("input", () => {
      if (!selected) return;
      const row = selected.row;
      row.character.overrides = { ...row.character.overrides, [k]: Number(input.value) / 100 };
      row.traits = traitsOf(row.character);
      input.title = `${k} ${row.traits[k].toFixed(2)}`;
      save(row);
      refreshLabel(row);
      draw();
    });
    box.append(label, input);
  }
  $("scrub").addEventListener("input", () => {
    if (!selected) return;
    setPlaying(false);
    const { row, action } = selected;
    clock = ((Number($<HTMLInputElement>("scrub").value) / 1000) * action.duration) / rateOf(row.traits);
    draw();
  });
  $("onion").addEventListener("click", () => {
    onion = !onion;
    $("onion").setAttribute("aria-pressed", String(onion));
    draw();
  });
  $("reset").addEventListener("click", () => {
    if (!selected) return;
    const row = selected.row;
    row.character = { seed: row.character.seed };
    row.traits = traitsOf(row.character);
    save(row);
    refreshLabel(row);
    syncSolo();
    draw();
  });
  $("close").addEventListener("click", () => select(null));
}

// ---- coverage matrix: which actions touch which parts ------------------------------

function buildCoverage() {
  const table = $("coverage-table");
  table.replaceChildren();
  const head = document.createElement("tr");
  head.appendChild(document.createElement("th"));
  for (const a of actions) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = a.id;
    head.appendChild(th);
  }
  table.appendChild(head);
  for (const part of partIds(skin.rig)) {
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = part;
    tr.appendChild(th);
    for (const a of actions) {
      const props = Object.keys(a.tracks)
        .filter((k) => k.startsWith(part + "."))
        .map((k) => k.split(".")[1]);
      if (a.swaps[part]) props.push("swap");
      const td = document.createElement("td");
      const dot = document.createElement("span");
      dot.className = props.length ? "dot" : "dot none";
      dot.style.setProperty("--n", String(Math.min(props.length, 4)));
      td.title = props.length ? `${a.id} animates ${part}: ${props.join(", ")}` : `${a.id} does not touch ${part}`;
      td.appendChild(dot);
      tr.appendChild(td);
    }
    table.appendChild(tr);
  }
}

// ---- toolbar -----------------------------------------------------------------------

function buildSkins() {
  const sel = $<HTMLSelectElement>("skins");
  sel.replaceChildren();
  for (const s of data.skins) {
    const o = document.createElement("option");
    o.value = o.textContent = s.id;
    o.selected = s.id === skin.id;
    sel.appendChild(o);
  }
  const d = data.skins.find((s) => s.id === skin.id);
  if (d) sel.title = `Skin: ${d.id}  ·  ${d.motion.fps ? `stepped at ${d.motion.fps} fps` : "smooth"}, exaggeration ${d.motion.exaggeration}`;
}

function setSpeed(next: number) {
  speed = next;
  $("speed").textContent = SPEED_LABEL[speed];
}

function setMode(next: "bench" | "scene") {
  mode = next;
  $("bench").hidden = mode !== "bench";
  $("scene").hidden = mode !== "scene";
  $("reroll").hidden = $("coverage-toggle").hidden = mode !== "bench";
  $("mode").setAttribute("aria-pressed", String(mode === "scene"));
  $("mode").title = mode === "scene" ? "Back to the character grid" : "Scene view";
  try {
    localStorage.setItem("toon.mode", mode);
  } catch {}
  if (mode === "bench") resize();
  else sceneView?.apply();
  draw();
}

function setPlaying(on: boolean) {
  playing = on;
  $("play").dataset.state = on ? "playing" : "paused";
  $("play").setAttribute("aria-label", on ? "Pause" : "Play");
  $("play").title = on ? "Pause" : "Play";
}

function start() {
  readTheme();
  applyData(data);
  buildSolo();
  new ResizeObserver(resize).observe($("grid"));
  new ResizeObserver(resize).observe($("solo-canvas"));

  $("skins").addEventListener("change", () => setSkin($<HTMLSelectElement>("skins").value));
  $("reroll").addEventListener("click", reroll);
  $("play").addEventListener("click", () => setPlaying(!playing));
  $("speed").addEventListener("click", () => {
    if (!sceneView?.recording()) setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]);
  });
  sceneView = createSceneView({
    data: () => data,
    skin: () => skin,
    // A scene is written for one rig; if the current skin is for another, switch to one that fits.
    useRig: (rig) => {
      if (skin.rig !== rig) setSkin(skins.find((s) => s.rig === rig)?.id ?? skin.id);
    },
    inScene: () => mode === "scene",
    mono: () => mono,
    theme: () => theme,
    playFromStart: () => {
      setSpeed(1);
      setPlaying(true);
    },
  });
  sceneView.apply();
  $("mode").addEventListener("click", () => setMode(mode === "scene" ? "bench" : "scene"));
  let savedMode: string | null = null;
  try {
    savedMode = localStorage.getItem("toon.mode");
  } catch {}
  setMode(location.hash === "#scene" || savedMode === "scene" ? "scene" : "bench");
  $("mono").addEventListener("click", () => {
    mono = !mono;
    $("mono").setAttribute("aria-pressed", String(mono));
    draw();
  });
  $("coverage-toggle").addEventListener("click", () => {
    const show = $("coverage").hidden;
    $("coverage").hidden = !show;
    $("coverage-toggle").setAttribute("aria-pressed", String(show));
  });

  const retheme = () => {
    readTheme();
    draw();
  };
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", retheme);
  new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  // Hot data: a saved file updates the page in place, without losing the clock.
  import.meta.hot?.on("toon:data", (next: ToonData) => applyData(next));

  setPlaying(!matchMedia("(prefers-reduced-motion: reduce)").matches);
  requestAnimationFrame(tick);
}

start();
