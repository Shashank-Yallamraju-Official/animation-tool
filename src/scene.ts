// A scene: a cast on a stage, beats on a timeline, and a flat 2D camera.
// state = f(scene, time). Like pose(), it is pure, so any moment can be scrubbed to.
import type { Action } from "./actions";
import { traitsOf, type Character } from "./character";
import { drawCharacter, rateOf } from "./render";
import { rigOf, sizesOf, type Traits } from "./rig";
import type { Skin, Theme } from "./skins";

export type Beat = {
  at: number;
  who: string;
  do: string;
  for?: number;
  to?: number;
  say?: string;
  face?: "left" | "right";
  look?: number; // head turn from here on: 0 faces the viewer, 1 is fully toward where they face
};
export type CamKey = { at: number; x: number; y: number; zoom: number };

// Shot sizes, widest to tightest. A shot holds until the next one; the change is a hard cut.
export const SHOT_SIZES = ["wide", "full", "two", "medium", "close", "extreme"] as const;
export type Shot = {
  at: number;
  size: (typeof SHOT_SIZES)[number];
  on: string[]; // who the shot is framed on
  place: "auto" | "left" | "centre" | "right"; // where the subject sits in frame; auto leaves room in front of them
  push: number; // slow push-in over the shot: 0.1 ends 10% tighter
  frame?: "left" | "right"; // a dark out-of-focus shape down one side, as if shot past something
  via: "cut" | "fade"; // how the shot arrives
};

export type Scene = {
  id: string;
  rig: string;
  title?: string; // shown on a card as the scene opens
  letterbox?: number; // a wider picture shape, e.g. 2.2, made with black bars
  duration: number;
  backdrop: { kind: "hills" | "room"; hue: number; hills: number; seed: number };
  cast: Record<string, { character: Character; x: number; face: "left" | "right"; look: number }>;
  beats: Beat[]; // sorted by time
  camera: CamKey[]; // eased keys; used when there are no shots
  shots: Shot[]; // sorted by time
};

export const W = 1280;
export const H = 720;
const U = H / 4.2; // one character unit in px at zoom 1
const VIEW_H = H / U; // units visible top to bottom at zoom 1
const VIEW_W = W / U;
const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

/** How long a beat lasts: its `for`, or until that character's next beat (or the scene's end). */
export function beatEnd(scene: Scene, beat: Beat): number {
  if (beat.for !== undefined) return beat.at + beat.for;
  const next = scene.beats.find((b) => b.who === beat.who && b.at > beat.at);
  return next ? next.at : scene.duration;
}

export const shotEnd = (scene: Scene, shot: Shot) => scene.shots.find((s) => s.at > shot.at)?.at ?? scene.duration;

export type ActorState = { traits: Traits; x: number; flip: boolean; look: number; action: Action; phase: number; say?: string };

export function actorAt(scene: Scene, who: string, t: number, actions: Action[]): ActorState | null {
  const member = scene.cast[who];
  const idle = actions.find((a) => a.id === "idle") ?? actions[0];
  if (!member || !idle) return null;
  const traits = traitsOf(member.character);
  let x = member.x;
  let flip = member.face === "left";
  let look = member.look;
  let active: Beat | null = null;
  for (const b of scene.beats) {
    if (b.who !== who || b.at > t) continue;
    if (b.face) flip = b.face === "left";
    if (b.look !== undefined) look = b.look;
    if (b.to !== undefined) {
      const k = clamp01((t - b.at) / Math.max(0.001, beatEnd(scene, b) - b.at));
      if (!b.face && b.to !== x) flip = b.to < x; // walk facing the way you are going
      x = x + (b.to - x) * k;
    }
    active = b;
  }
  const live = active && t < beatEnd(scene, active) ? active : null;
  const action = (live && actions.find((a) => a.id === live.do)) || idle;
  const since = live ? t - live.at : t;
  return { traits, x, flip, look, action, phase: ((since * rateOf(traits)) / action.duration) % 1, say: live?.say };
}

// A shot is a framing rule, resolved against where its subjects are standing right now.
const GOLD = 0.5 - 0.382; // how far off centre a subject sits when placed on a golden section
function frame(scene: Scene, shot: Shot, t: number, actions: Action[], skin: Skin): CamKey {
  const subjects = shot.on.map((w) => actorAt(scene, w, t, actions)).filter((a): a is ActorState => !!a);
  if (!subjects.length) return { at: t, x: 0, y: -1.1, zoom: 1 };
  const xs = subjects.map((a) => a.x);
  const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
  const span = Math.max(...xs) - Math.min(...xs);
  // Frame on the tallest subject, measured in this skin's proportions: T is their height, hd their head.
  const built = subjects.map((a) => sizesOf(rigOf(scene.rig), a.traits, skin.proportions)).sort((a, b) => b.root.h - a.root.h)[0];
  const T = built.root.h;
  const hd = built.head.h;
  // For each size: how many units the frame shows top to bottom, and how high its centre sits.
  // Tight shots are sized from the head, so they still work on a big-headed figure.
  const view = { wide: T * 1.45, full: T * 1.2, two: Math.max(T * 0.72, hd * 3.2), medium: Math.max(T * 0.6, hd * 2.9), close: Math.max(T * 0.3, hd * 2), extreme: Math.max(T * 0.17, hd * 1.15) }[shot.size];
  const centre = { wide: T * 0.52, full: T * 0.5, two: T - view * 0.44, medium: T - view * 0.45, close: T - view * 0.42, extreme: T - hd * 0.52 }[shot.size];
  let zoom = VIEW_H / view;
  if (shot.size === "wide" || shot.size === "two") zoom = Math.min(zoom, VIEW_W / (span + (shot.size === "wide" ? 3.2 : 1.5)));
  zoom *= 1 + shot.push * clamp01((t - shot.at) / Math.max(0.001, shotEnd(scene, shot) - shot.at));
  // Where the subject sits. Auto gives a lone subject looking room: space on the side they face.
  const off = (VIEW_W / zoom) * GOLD * (shot.size === "extreme" ? 0.4 : 1);
  let side = shot.place === "left" ? 1 : shot.place === "right" ? -1 : 0;
  if (shot.place === "auto" && subjects.length === 1 && shot.size !== "wide" && Math.abs(subjects[0].look) > 0.1) side = subjects[0].flip ? -1 : 1;
  return { at: t, x: mid + side * off, y: -centre, zoom };
}

const shotAt = (scene: Scene, t: number) => [...scene.shots].reverse().find((s) => s.at <= t) ?? scene.shots[0];

export function cameraAt(scene: Scene, t: number, actions: Action[], skin: Skin): CamKey {
  const shot = shotAt(scene, t);
  if (shot) return frame(scene, shot, t, actions, skin);
  const keys = scene.camera;
  if (t <= keys[0].at) return keys[0];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i].at) {
      const a = keys[i - 1], b = keys[i];
      const k = smooth((t - a.at) / (b.at - a.at || 1));
      return { at: t, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, zoom: a.zoom + (b.zoom - a.zoom) * k };
    }
  }
  return keys[keys.length - 1];
}

// ---- soft focus --------------------------------------------------------------------
// Draw something small, then enlarge it: a cheap blur that works in every browser.
let scratch: HTMLCanvasElement | null = null;
function soft(ctx: CanvasRenderingContext2D, k: number, draw: (c: CanvasRenderingContext2D) => void) {
  if (k <= 1) return draw(ctx);
  scratch ??= document.createElement("canvas");
  const w = Math.ceil(W / k), h = Math.ceil(H / k);
  if (scratch.width !== w || scratch.height !== h) {
    scratch.width = w;
    scratch.height = h;
  }
  const c = scratch.getContext("2d")!;
  c.setTransform(w / W, 0, 0, h / H, 0, 0);
  c.clearRect(0, 0, W, H);
  draw(c);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(scratch, 0, 0, W, H);
}

// Backdrop "hills": each ridge is a sum of two sines, and farther ridges slide
// and scale less with the camera (parallax).
function hills(ctx: CanvasRenderingContext2D, scene: Scene, cam: CamKey, theme: Theme) {
  const { hue, hills, seed } = scene.backdrop;
  const L = (step: number) => (theme.dark ? 9 + step * 3.2 : 93 - step * 5);
  ctx.fillStyle = `hsl(${hue} 22% ${L(0)}%)`;
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < hills; i++) {
    const depth = (i + 1) / (hills + 1); // 0 far .. 1 near
    const scale = U * (1 + (cam.zoom - 1) * depth);
    const base = H / 2 + (-0.25 - (1 - depth) * 1.5 - cam.y * depth) * scale;
    const f = 0.35 + depth * 0.5;
    const ph = seed * 1.7 + i * 2.3;
    ctx.fillStyle = `hsl(${hue + i * 6} ${18 + i * 3}% ${L(i + 1)}%)`;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let sx = 0; sx <= W; sx += 8) {
      const wx = cam.x * depth + (sx - W / 2) / scale;
      const y = Math.sin(wx * f + ph) + 0.5 * Math.sin(wx * f * 2.3 + ph * 1.9);
      ctx.lineTo(sx, base - y * scale * (0.25 + (1 - depth) * 0.25));
    }
    ctx.lineTo(W, H);
    ctx.fill();
  }
  const ground = H / 2 + (0 - cam.y) * U * cam.zoom;
  ctx.fillStyle = `hsl(${hue + hills * 6} ${20 + hills * 3}% ${L(hills + 1)}%)`;
  ctx.fillRect(0, ground - U * cam.zoom * 0.06, W, H);
}

// Backdrop "room": an office interior built from rectangles in world space, so every
// shot sees a different slice of it. Its colours come from the skin, so it belongs to the look.
function room(ctx: CanvasRenderingContext2D, scene: Scene, cam: CamKey, skin: Skin) {
  const hue = scene.backdrop.hue;
  const set = skin.look.backdrop;
  const col = (key: string, fallback: string) => (typeof set[key] === "string" ? (set[key] as string) : fallback);
  const [lx, ly] = skin.look.light;
  const px = U * cam.zoom;
  const X = (wx: number) => W / 2 + (wx - cam.x) * px;
  const Y = (wy: number) => H / 2 + (wy - cam.y) * px;
  const line = col("line", "#14151a");
  const box = (x0: number, y0: number, x1: number, y1: number, fill: string, edge = 0, lifted = false) => {
    if (lifted) {
      // Things on the wall throw a shadow away from the light, the same light that shades the cast.
      ctx.fillStyle = "rgba(0,0,10,0.2)";
      ctx.fillRect(X(x0 + lx * 0.09), Y(y0 + ly * 0.09), (x1 - x0) * px, (y1 - y0) * px);
    }
    ctx.fillStyle = fill;
    ctx.fillRect(X(x0), Y(y0), (x1 - x0) * px, (y1 - y0) * px);
    if (edge) {
      ctx.strokeStyle = line;
      ctx.lineWidth = edge * px;
      ctx.strokeRect(X(x0), Y(y0), (x1 - x0) * px, (y1 - y0) * px);
    }
  };
  ctx.fillStyle = col("wall", `hsl(${hue} 16% 62%)`);
  ctx.fillRect(0, 0, W, H);
  // The wall darkens toward the floor.
  const fall = ctx.createLinearGradient(0, Y(-3.2), 0, Y(0));
  fall.addColorStop(0, "rgba(0,0,10,0)");
  fall.addColorStop(1, "rgba(0,0,10,0.16)");
  ctx.fillStyle = fall;
  ctx.fillRect(0, 0, W, H);
  if (typeof set.glow === "string") {
    // A pool of light on the wall behind the cast.
    const g = ctx.createRadialGradient(X(0), Y(-1.5), 0, X(0), Y(-1.5), 4.2 * px);
    g.addColorStop(0, set.glow);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  if (set.grid === true) {
    // Drafting paper: a ruled grid, anchored to the room.
    ctx.strokeStyle = line;
    ctx.globalAlpha = 0.16;
    ctx.lineWidth = Math.max(1, px * 0.006);
    ctx.beginPath();
    for (let g = Math.floor(cam.x - 8); g < cam.x + 8; g += 0.5) {
      ctx.moveTo(X(g), 0);
      ctx.lineTo(X(g), H);
    }
    for (let g = -6; g < 2; g += 0.5) {
      ctx.moveTo(0, Y(g));
      ctx.lineTo(W, Y(g));
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
  box(-40, -0.95, 40, -0.9, col("rail", `hsl(${hue} 14% 46%)`)); // chair rail
  box(-40, -0.9, 40, 0, col("wallLow", `hsl(${hue} 14% 53%)`)); // wainscot
  for (const wx of [-4.6, 3.1]) {
    // A window with a blind: evenly spaced slats.
    box(wx, -2.75, wx + 1.9, -1.15, col("window", "hsl(200 45% 86%)"), 0.03);
    for (let i = 1; i < 12; i++) box(wx, -2.75 + i * 0.133, wx + 1.9, -2.75 + i * 0.133 + 0.05, col("slat", "hsl(40 12% 72%)"));
  }
  const wood = col("frame", "hsl(24 28% 24%)");
  box(-1.45, -2.6, -0.35, -1.75, wood, 0.03, true); // framed picture
  box(-1.33, -2.48, -0.47, -1.87, col("art", "hsl(38 30% 70%)"));
  box(0.7, -2.35, 1.3, -1.9, wood, 0.03, true); // a smaller one
  box(0.79, -2.26, 1.21, -1.99, col("art2", "hsl(150 16% 62%)"));
  box(5.6, -1.75, 6.5, 0, col("cabinet", `hsl(${hue} 8% 42%)`), 0.03, true); // filing cabinet
  for (let i = 0; i < 3; i++) box(5.9, -1.55 + i * 0.58, 6.2, -1.5 + i * 0.58, line);
  box(-40, 0, 40, 40, col("floor", "hsl(28 14% 28%)"));
  box(-40, -0.06, 40, 0, col("base", "hsl(28 12% 18%)")); // baseboard
}

// A plant close to the lens: nearer than the cast, so it slides faster than they do and stays soft.
function foreground(ctx: CanvasRenderingContext2D, cam: CamKey, tone: string) {
  const px = U * cam.zoom * 1.5;
  const bx = W / 2 + (-3.3 - cam.x) * px;
  const by = H / 2 + (0.55 - cam.y) * px;
  ctx.fillStyle = tone;
  for (let i = 0; i < 7; i++) {
    const a = ((-68 + i * 22) * Math.PI) / 180;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(a);
    ctx.beginPath();
    ctx.ellipse(0, -px * (0.75 + (i % 2) * 0.2), px * 0.16, px * (0.75 + (i % 2) * 0.2), 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

const FONT = { sans: "Inter, system-ui, sans-serif", serif: 'Georgia, "Times New Roman", serif', mono: '"JetBrains Mono", ui-monospace, Menlo, monospace' };

function say(ctx: CanvasRenderingContext2D, text: string, x: number, top: number, skin: Skin, theme: Theme, slot: number, floor: number) {
  const cap = skin.look.caption;
  ctx.font = `500 27px ${FONT[cap.font]}`;
  const words = text.split(/\s+/);
  const lines: string[] = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    if (last !== undefined && ctx.measureText(last + " " + w).width < 430) lines[lines.length - 1] = last + " " + w;
    else lines.push(w);
  }
  const bw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 44;
  const bh = lines.length * 36 + 26;
  // A bubble above the head when there is room; in tight shots, a caption along the bottom instead.
  const above = top - bh - 22 >= H - floor + 14 && x > 0 && x < W;
  const bx = above ? Math.max(16, Math.min(W - bw - 16, x - bw / 2)) : (W - bw) / 2;
  const by = above ? top - bh - 22 : floor - bh - 30 - slot * (bh + 10);
  ctx.fillStyle = cap.fill || theme.paper;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, cap.radius);
  ctx.fill();
  if (above) {
    ctx.beginPath();
    ctx.moveTo(x - 11, by + bh - 1);
    ctx.lineTo(x, by + bh + 15);
    ctx.lineTo(x + 11, by + bh - 1);
    ctx.fill();
  }
  ctx.fillStyle = cap.text;
  ctx.textBaseline = "middle";
  lines.forEach((l, i) => ctx.fillText(l, bx + 22, by + 13 + 18 + i * 36));
  return above ? 0 : 1;
}

// ---- finishing: grade, grain, vignette ----------------------------------------------
let noise: HTMLCanvasElement | null = null;
let dots: HTMLCanvasElement | null = null;
function tile(make: (c: CanvasRenderingContext2D, n: number) => void, n: number) {
  const el = document.createElement("canvas");
  el.width = el.height = n;
  make(el.getContext("2d")!, n);
  return el;
}
function finish(ctx: CanvasRenderingContext2D, skin: Skin, t: number) {
  const g = skin.look.grade;
  if (g.amount > 0) {
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = Math.min(1, g.amount);
    ctx.fillStyle = g.tint;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }
  if (g.halftone > 0) {
    dots ??= tile((c, n) => {
      c.fillStyle = "#fff";
      c.fillRect(0, 0, n, n);
      c.fillStyle = "#000";
      c.beginPath();
      c.arc(n / 2, n / 2, n * 0.2, 0, Math.PI * 2);
      c.fill();
    }, 9);
    ctx.globalCompositeOperation = "multiply";
    ctx.globalAlpha = g.halftone;
    ctx.fillStyle = ctx.createPattern(dots, "repeat")!;
    ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";
  }
  if (g.grain > 0) {
    noise ??= tile((c, n) => {
      const img = c.createImageData(n, n);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() * 255;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      c.putImageData(img, 0, 0);
    }, 256);
    // The grain is re-seated a dozen times a second, so it shimmers like film.
    const f = Math.floor(t * 12);
    const ox = (f * 97) % 256, oy = (f * 61) % 256;
    ctx.save();
    ctx.globalCompositeOperation = "overlay";
    ctx.globalAlpha = g.grain;
    ctx.translate(-ox, -oy);
    ctx.fillStyle = ctx.createPattern(noise, "repeat")!;
    ctx.fillRect(ox, oy, W, H);
    ctx.restore();
  }
  if (g.vignette > 0) {
    const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.62);
    v.addColorStop(0, "rgba(0,0,0,0)");
    v.addColorStop(1, `rgba(0,0,0,${g.vignette})`);
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, W, H);
  }
}

export function renderScene(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  t: number,
  actions: Action[],
  skin: Skin,
  theme: Theme,
  opts: { mono?: boolean } = {},
) {
  const cam = cameraAt(scene, t, actions, skin);
  const shot = shotAt(scene, t);
  const px = U * cam.zoom;
  const ground = H / 2 + (0 - cam.y) * px;
  const bar = scene.letterbox ? Math.max(0, (H - W / scene.letterbox) / 2) : 0;
  const set = skin.look.backdrop;
  const g = skin.look.grade;

  ctx.save();
  if (g.weave > 0) {
    // Gate weave: the whole picture drifts a pixel or two, as film does in a projector.
    const f = Math.floor(t * 12);
    ctx.translate(W / 2, H / 2);
    ctx.scale(1.012, 1.012);
    ctx.translate(-W / 2 + Math.sin(f * 12.9) * g.weave, -H / 2 + Math.sin(f * 78.2) * g.weave);
  }

  // Depth of field: the tighter the shot, the softer the set behind the cast.
  const blur = shot ? { wide: 1, full: 1, two: 1.5, medium: 3, close: 6, extreme: 9 }[shot.size] : cam.zoom > 1.5 ? 3 : 1;
  soft(ctx, blur, (c) => (scene.backdrop.kind === "room" ? room(c, scene, cam, skin) : hills(c, scene, cam, theme)));

  const said: { text: string; x: number; top: number }[] = [];
  for (const who of Object.keys(scene.cast)) {
    const a = actorAt(scene, who, t, actions);
    if (!a) continue;
    const x = W / 2 + (a.x - cam.x) * px;
    drawCharacter(ctx, a.traits, a.action, a.phase, skin, theme, { x, y: ground, px, flip: a.flip, extra: { "head.turn": a.look }, time: t, mono: opts.mono ? "#0b0b0d" : null });
    if (a.say) said.push({ text: a.say, x, top: ground - (sizesOf(rigOf(scene.rig), a.traits, skin.proportions).root.h + 0.12) * px });
  }

  // Things nearer than the cast: a plant by the lens, and any shape the shot is framed past.
  const tone = typeof set.foreground === "string" ? set.foreground : "rgba(18,20,28,0.9)";
  if (scene.backdrop.kind === "room" && set.foreground !== false) soft(ctx, 7, (c) => foreground(c, cam, tone));
  if (shot?.frame)
    soft(ctx, 10, (c) => {
      c.fillStyle = tone;
      c.beginPath();
      const left = shot.frame === "left";
      c.ellipse(left ? -W * 0.02 : W * 1.02, H * 0.62, W * 0.2, H * 0.75, 0, 0, Math.PI * 2);
      c.fill();
    });

  finish(ctx, skin, t);
  ctx.restore();

  let slot = 0;
  for (const s of said) slot += say(ctx, s.text, s.x, s.top, skin, theme, slot, H - bar); // speech sits above everything

  // Dips to black: into a shot that arrives by fade, and out at the very end.
  let dark = clamp01((t - (scene.duration - 0.6)) / 0.6);
  if (shot?.via === "fade") dark = Math.max(dark, 1 - clamp01((t - shot.at) / 0.25));
  const next = scene.shots.find((s) => s.at > t);
  if (next?.via === "fade") dark = Math.max(dark, 1 - clamp01((next.at - t) / 0.25));
  if (dark > 0) {
    ctx.fillStyle = `rgba(0,0,0,${dark})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (bar) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, W, bar);
    ctx.fillRect(0, H - bar, W, bar);
  }
  // The title card holds, then lifts to reveal the scene already under way.
  if (scene.title && t < 2) {
    ctx.globalAlpha = t < 1.5 ? 1 : 1 - (t - 1.5) / 0.5;
    ctx.fillStyle = "#0f1014";
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#f1eee6";
    ctx.font = `500 62px ${FONT[skin.look.caption.font]}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(scene.title, W / 2, H / 2);
    ctx.textAlign = "start";
    ctx.globalAlpha = 1;
  }
}
