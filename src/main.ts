import { ACTIONS, validateActions } from "./actions";
import { randomSeed, traitsOf, type Character } from "./character";
import { render } from "./render";
import { PART_IDS, TRAIT_KEYS, type Traits } from "./rig";
import { SKINS, validateSkins, type Theme } from "./skins";

const ROWS = 8;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

type Cell = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; row: number; col: number; size: number };

let characters: Character[] = [4127, 2718, 9053, 6602, 1389, 7741, 3310, 8264].map((seed) => ({ seed }));
let traits: Traits[] = [];
let skin = SKINS[0];
let playing = true;
let clock = 0;
let last = performance.now();
let theme: Theme = { paper: "#fff", shadow: "#0003", ink: "#000" };
const cells: Cell[] = [];

function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  theme = {
    paper: cs.getPropertyValue("--paper").trim(),
    shadow: cs.getPropertyValue("--cast").trim(),
    ink: cs.getPropertyValue("--fg").trim(),
  };
}

function describe(seed: number, t: Traits) {
  return `seed ${seed}\n` + TRAIT_KEYS.map((k) => `${k} ${t[k].toFixed(2)}`).join("\n");
}

function setCharacters(next: Character[]) {
  characters = next;
  traits = characters.map(traitsOf);
  characters.forEach((c, i) => {
    const el = $(`seed-${i}`);
    el.textContent = String(c.seed);
    el.title = describe(c.seed, traits[i]);
  });
}

function build() {
  const grid = $("grid");
  for (let r = 0; r < ROWS; r++) {
    const label = document.createElement("div");
    label.className = "seed";
    label.id = `seed-${r}`;
    grid.appendChild(label);
    ACTIONS.forEach((a, c) => {
      const canvas = document.createElement("canvas");
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `Character ${r + 1}, ${a.id}`);
      grid.appendChild(canvas);
      cells.push({ canvas, ctx: canvas.getContext("2d")!, row: r, col: c, size: 0 });
    });
  }
  new ResizeObserver(resize).observe(grid);
}

function resize() {
  const dpr = window.devicePixelRatio || 1;
  for (const cell of cells) {
    const size = cell.canvas.clientWidth;
    if (!size || size === cell.size) continue;
    cell.size = size;
    cell.canvas.width = cell.canvas.height = Math.round(size * dpr);
    cell.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  draw();
}

function draw() {
  for (const cell of cells)
    if (cell.size) render(cell.ctx, cell.size, traits[cell.row], ACTIONS[cell.col], clock, skin, theme);
}

function tick(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (playing) {
    clock += dt;
    draw();
  }
  requestAnimationFrame(tick);
}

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
  readTheme();
  setCharacters(characters);

  document.querySelectorAll<HTMLButtonElement>("[data-skin]").forEach((b) => {
    b.addEventListener("click", () => setSkin(b.dataset.skin!));
  });
  $("reroll").addEventListener("click", () => {
    setCharacters(Array.from({ length: ROWS }, () => ({ seed: randomSeed() })));
    draw();
  });
  $("play").addEventListener("click", () => setPlaying(!playing));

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
