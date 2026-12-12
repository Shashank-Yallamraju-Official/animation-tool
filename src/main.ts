import { ACTIONS, validateActions } from "./actions";
import { randomSeed, traitsOf, type Character } from "./character";
import { phaseOf, rateOf, render } from "./render";
import { PART_IDS, TRAIT_KEYS, type Traits } from "./rig";
import { SKINS, validateSkins, type Theme } from "./skins";

const ROWS = 8;
const SPEEDS = [1, 0.5, 0.25];
const SPEED_LABEL: Record<number, string> = { 1: "1×", 0.5: "½×", 0.25: "¼×" };
const ONION = [-1 / 12, -2 / 12]; // the two previous frames at 12 fps
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

type Cell = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; row: number; col: number; size: number };

let characters: Character[] = [4127, 2718, 9053, 6602, 1389, 7741, 3310, 8264].map((seed) => ({ seed }));
let traits: Traits[] = [];
const locked: boolean[] = Array(ROWS).fill(false);
let skin = SKINS[0];
let playing = true;
let speed = 1;
let onion = false;
let selected: { row: number; col: number } | null = null;
let clock = 0;
let last = performance.now();
let theme: Theme = { paper: "#fff", shadow: "#0003", ink: "#000" };
const cells: Cell[] = [];
let solo: Cell;

function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  theme = {
    paper: cs.getPropertyValue("--paper").trim(),
    shadow: cs.getPropertyValue("--cast").trim(),
    ink: cs.getPropertyValue("--fg").trim(),
  };
}

// ---- characters --------------------------------------------------------------

function refreshRow(i: number) {
  traits[i] = traitsOf(characters[i]);
  const el = $(`seed-${i}`);
  const c = characters[i];
  const edited = c.overrides && Object.keys(c.overrides).length > 0;
  el.textContent = String(c.seed) + (edited ? "*" : "");
  el.setAttribute("aria-pressed", String(locked[i]));
  el.title =
    `seed ${c.seed}${edited ? " (edited)" : ""}\n` +
    TRAIT_KEYS.map((k) => `${k} ${traits[i][k].toFixed(2)}`).join("\n") +
    `\n${locked[i] ? "Locked: reroll keeps this one" : "Click to lock"}`;
}

function reroll() {
  characters = characters.map((c, i) => (locked[i] ? c : { seed: randomSeed() }));
  for (let i = 0; i < ROWS; i++) refreshRow(i);
  syncSolo();
  draw();
}

// ---- grid ----------------------------------------------------------------------

function build() {
  const grid = $("grid");
  for (let r = 0; r < ROWS; r++) {
    const label = document.createElement("button");
    label.className = "seed";
    label.id = `seed-${r}`;
    label.addEventListener("click", () => {
      locked[r] = !locked[r];
      refreshRow(r);
    });
    grid.appendChild(label);
    ACTIONS.forEach((a, c) => {
      const canvas = document.createElement("canvas");
      canvas.tabIndex = 0;
      canvas.setAttribute("role", "button");
      canvas.setAttribute("aria-label", `Character ${r + 1}, ${a.id}. Open in solo view`);
      const pick = () => select(selected?.row === r && selected.col === c ? null : { row: r, col: c });
      canvas.addEventListener("click", pick);
      canvas.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          pick();
        }
      });
      grid.appendChild(canvas);
      cells.push({ canvas, ctx: canvas.getContext("2d")!, row: r, col: c, size: 0 });
    });
  }
  const sc = $<HTMLCanvasElement>("solo-canvas");
  solo = { canvas: sc, ctx: sc.getContext("2d")!, row: 0, col: 0, size: 0 };
  const ro = new ResizeObserver(resize);
  ro.observe(grid);
  ro.observe(sc);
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
  fit(solo);
  draw();
}

function draw() {
  for (const cell of cells)
    if (cell.size)
      render(cell.ctx, cell.size, traits[cell.row], ACTIONS[cell.col], phaseOf(traits[cell.row], ACTIONS[cell.col], clock), skin, theme);
  if (selected && solo.size) {
    const t = traits[selected.row];
    const a = ACTIONS[selected.col];
    const phase = phaseOf(t, a, clock);
    render(solo.ctx, solo.size, t, a, phase, skin, theme, onion ? ONION : []);
    if (playing) $<HTMLInputElement>("scrub").value = String(Math.round(phase * 1000));
  }
}

function tick(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (playing) {
    clock += dt * speed;
    draw();
  }
  requestAnimationFrame(tick);
}

// ---- solo view -----------------------------------------------------------------

function select(next: { row: number; col: number } | null) {
  selected = next;
  cells.forEach((c) => c.canvas.classList.toggle("on", !!next && c.row === next.row && c.col === next.col));
  $("solo").hidden = !next;
  syncSolo();
  if (next) {
    fit(solo);
    draw();
  }
}

function syncSolo() {
  if (!selected) return;
  const c = characters[selected.row];
  $("solo-name").textContent = `${c.seed} · ${ACTIONS[selected.col].id}`;
  for (const k of TRAIT_KEYS) {
    const input = $<HTMLInputElement>(`trait-${k}`);
    input.value = String(Math.round(traits[selected.row][k] * 100));
    input.title = `${k} ${traits[selected.row][k].toFixed(2)}`;
  }
}

function buildSolo() {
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
      const c = characters[selected.row];
      c.overrides = { ...c.overrides, [k]: Number(input.value) / 100 };
      refreshRow(selected.row);
      input.title = `${k} ${traits[selected.row][k].toFixed(2)}`;
      draw();
    });
    box.append(label, input);
  }
  $("scrub").addEventListener("input", () => {
    if (!selected) return;
    setPlaying(false);
    const a = ACTIONS[selected.col];
    clock = ((Number($<HTMLInputElement>("scrub").value) / 1000) * a.duration) / rateOf(traits[selected.row]);
    draw();
  });
  $("onion").addEventListener("click", () => {
    onion = !onion;
    $("onion").setAttribute("aria-pressed", String(onion));
    draw();
  });
  $("reset").addEventListener("click", () => {
    if (!selected) return;
    delete characters[selected.row].overrides;
    refreshRow(selected.row);
    syncSolo();
    draw();
  });
  $("close").addEventListener("click", () => select(null));
}

// ---- coverage matrix: which actions touch which parts --------------------------

function buildCoverage() {
  const table = $("coverage-table");
  const head = document.createElement("tr");
  head.innerHTML = "<th></th>" + ACTIONS.map((a) => `<th scope="col">${a.id}</th>`).join("");
  table.appendChild(head);
  for (const part of PART_IDS) {
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = part;
    tr.appendChild(th);
    for (const a of ACTIONS) {
      const props = Object.keys(a.tracks)
        .filter((k) => k.startsWith(part + "."))
        .map((k) => k.split(".")[1]);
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

// ---- toolbar -------------------------------------------------------------------

function setSkin(id: string) {
  skin = SKINS.find((s) => s.id === id) ?? SKINS[0];
  document.querySelectorAll<HTMLButtonElement>("[data-skin]").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.skin === skin.id));
  });
  try {
    localStorage.setItem("toon.skin", skin.id);
  } catch {}
  draw();
}

function setPlaying(on: boolean) {
  playing = on;
  $("play").dataset.state = on ? "playing" : "paused";
  $("play").setAttribute("aria-label", on ? "Pause" : "Play");
  $("play").title = on ? "Pause" : "Play";
}

function start() {
  const errors = [...validateActions(ACTIONS), ...validateSkins(SKINS, PART_IDS)];
  if (errors.length) {
    $("errors").hidden = false;
    $("errors").textContent = errors.join("\n");
  }
  build();
  buildSolo();
  buildCoverage();
  readTheme();
  for (let i = 0; i < ROWS; i++) refreshRow(i);

  document.querySelectorAll<HTMLButtonElement>("[data-skin]").forEach((b) => {
    b.addEventListener("click", () => setSkin(b.dataset.skin!));
  });
  $("reroll").addEventListener("click", reroll);
  $("play").addEventListener("click", () => setPlaying(!playing));
  $("speed").addEventListener("click", () => {
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    $("speed").textContent = SPEED_LABEL[speed];
  });
  $("coverage-toggle").addEventListener("click", () => {
    const show = $("coverage").hidden;
    $("coverage").hidden = !show;
    $("coverage-toggle").setAttribute("aria-pressed", String(show));
  });

  let saved: string | null = null;
  try {
    saved = localStorage.getItem("toon.skin");
  } catch {}
  setSkin(saved ?? SKINS[0].id);

  const retheme = () => {
    readTheme();
    draw();
  };
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", retheme);
  new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  setPlaying(!matchMedia("(prefers-reduced-motion: reduce)").matches);
  resize();
  requestAnimationFrame(tick);
}

start();
