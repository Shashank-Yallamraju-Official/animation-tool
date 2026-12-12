// A scene: a cast on a stage, beats on a timeline, and a flat 2D camera.
// state = f(scene, time). Like pose(), it is pure, so any moment can be scrubbed to.
import type { Action } from "./actions";
import { traitsOf, type Character } from "./character";
import { drawCharacter, rateOf } from "./render";
import { rigOf, type Traits } from "./rig";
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
  place: "left" | "centre" | "right"; // where the subject sits in frame
  push: number; // slow push-in over the shot: 0.1 ends 10% tighter
};

export type Scene = {
  id: string;
  rig: string;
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
function frame(scene: Scene, shot: Shot, t: number, actions: Action[]): CamKey {
  const subjects = shot.on.map((w) => actorAt(scene, w, t, actions)).filter((a): a is ActorState => !!a);
  if (!subjects.length) return { at: t, x: 0, y: -1.1, zoom: 1 };
  const xs = subjects.map((a) => a.x);
  const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
  const span = Math.max(...xs) - Math.min(...xs);
  const tall = Math.max(...subjects.map((a) => rigOf(scene.rig)[0].size(a.traits).h));
  // For each size: how much of the figure the frame's height covers, and where its centre sits (fractions of height).
  const [cover, centre] = {
    wide: [1.45, 0.52],
    full: [1.2, 0.5],
    two: [0.72, 0.68],
    medium: [0.6, 0.72],
    close: [0.3, 0.88],
    extreme: [0.17, 0.93],
  }[shot.size];
  let zoom = VIEW_H / (tall * cover);
  if (shot.size === "wide" || shot.size === "two") zoom = Math.min(zoom, VIEW_W / (span + (shot.size === "wide" ? 3.2 : 1.5)));
  zoom *= 1 + shot.push * clamp01((t - shot.at) / Math.max(0.001, shotEnd(scene, shot) - shot.at));
  const third = VIEW_W / zoom / 6; // slide the subject onto a third of the frame
  const x = mid + (shot.place === "left" ? third : shot.place === "right" ? -third : 0);
  return { at: t, x, y: -tall * centre, zoom };
}

export function cameraAt(scene: Scene, t: number, actions: Action[]): CamKey {
  const shot = [...scene.shots].reverse().find((s) => s.at <= t) ?? scene.shots[0];
  if (shot) return frame(scene, shot, t, actions);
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

// Backdrop "room": an office interior built from rectangles in world space, so
// every shot sees a different slice of it. The palette stays the same in both themes.
function room(ctx: CanvasRenderingContext2D, scene: Scene, cam: CamKey) {
  const hue = scene.backdrop.hue;
  const px = U * cam.zoom;
  const X = (wx: number) => W / 2 + (wx - cam.x) * px;
  const Y = (wy: number) => H / 2 + (wy - cam.y) * px;
  const box = (x0: number, y0: number, x1: number, y1: number, fill: string, line = 0) => {
    ctx.fillStyle = fill;
    ctx.fillRect(X(x0), Y(y0), (x1 - x0) * px, (y1 - y0) * px);
    if (line) {
      ctx.strokeStyle = "#14151a";
      ctx.lineWidth = line * px;
      ctx.strokeRect(X(x0), Y(y0), (x1 - x0) * px, (y1 - y0) * px);
    }
  };
  const wood = "hsl(24 28% 24%)";
  ctx.fillStyle = `hsl(${hue} 16% 62%)`; // wall
  ctx.fillRect(0, 0, W, H);
  box(-40, -0.95, 40, -0.9, `hsl(${hue} 14% 46%)`); // chair rail
  box(-40, -0.9, 40, 0, `hsl(${hue} 14% 53%)`); // wainscot
  for (const wx of [-4.6, 3.1]) {
    // A window with a blind: evenly spaced slats.
    box(wx, -2.75, wx + 1.9, -1.15, "hsl(200 45% 86%)", 0.03);
    for (let i = 1; i < 12; i++) box(wx, -2.75 + i * 0.133, wx + 1.9, -2.75 + i * 0.133 + 0.05, "hsl(40 12% 72%)");
  }
  box(-1.45, -2.6, -0.35, -1.75, wood, 0.03); // framed picture
  box(-1.33, -2.48, -0.47, -1.87, "hsl(38 30% 70%)");
  box(0.7, -2.35, 1.3, -1.9, wood, 0.03); // a smaller one
  box(0.79, -2.26, 1.21, -1.99, "hsl(150 16% 62%)");
  box(5.6, -1.75, 6.5, 0, `hsl(${hue} 8% 42%)`, 0.03); // filing cabinet
  for (let i = 0; i < 3; i++) box(5.9, -1.55 + i * 0.58, 6.2, -1.5 + i * 0.58, "#14151a");
  box(-40, 0, 40, 40, "hsl(28 14% 28%)"); // floor
  box(-40, -0.06, 40, 0, "hsl(28 12% 18%)"); // baseboard
}

function say(ctx: CanvasRenderingContext2D, text: string, x: number, top: number, theme: Theme, slot: number) {
  ctx.font = '500 27px Inter, system-ui, sans-serif';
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
  const above = top - bh - 22 >= 14 && x > 0 && x < W;
  const bx = above ? Math.max(16, Math.min(W - bw - 16, x - bw / 2)) : (W - bw) / 2;
  const by = above ? top - bh - 22 : H - bh - 34 - slot * (bh + 10);
  ctx.fillStyle = theme.paper;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 18);
  ctx.fill();
  if (above) {
    ctx.beginPath();
    ctx.moveTo(x - 11, by + bh - 1);
    ctx.lineTo(x, by + bh + 15);
    ctx.lineTo(x + 11, by + bh - 1);
    ctx.fill();
  }
  ctx.fillStyle = "#1b1c22";
  ctx.textBaseline = "middle";
  lines.forEach((l, i) => ctx.fillText(l, bx + 22, by + 13 + 18 + i * 36));
  return above ? 0 : 1;
}

export function renderScene(ctx: CanvasRenderingContext2D, scene: Scene, t: number, actions: Action[], skin: Skin, theme: Theme) {
  const cam = cameraAt(scene, t, actions);
  const px = U * cam.zoom;
  const ground = H / 2 + (0 - cam.y) * px;
  if (scene.backdrop.kind === "room") room(ctx, scene, cam);
  else hills(ctx, scene, cam, theme);
  const said: { text: string; x: number; top: number }[] = [];
  for (const who of Object.keys(scene.cast)) {
    const a = actorAt(scene, who, t, actions);
    if (!a) continue;
    const x = W / 2 + (a.x - cam.x) * px;
    drawCharacter(ctx, a.traits, a.action, a.phase, skin, theme, { x, y: ground, px, flip: a.flip, extra: { "head.turn": a.look } });
    if (a.say) said.push({ text: a.say, x, top: ground - (rigOf(scene.rig)[0].size(a.traits).h + 0.12) * px });
  }
  let slot = 0;
  for (const s of said) slot += say(ctx, s.text, s.x, s.top, theme, slot); // speech sits above everyone
}
