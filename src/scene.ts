// A scene: a cast on a stage, beats on a timeline, and a flat 2D camera.
// state = f(scene, time). Like pose(), it is pure, so any moment can be scrubbed to.
import type { Action } from "./actions";
import { traitsOf, type Character } from "./character";
import { drawCharacter, rateOf } from "./render";
import { RIG, type Traits } from "./rig";
import type { Skin, Theme } from "./skins";

export type Beat = { at: number; who: string; do: string; for?: number; to?: number; say?: string; face?: "left" | "right" };
export type CamKey = { at: number; x: number; y: number; zoom: number };
export type Scene = {
  id: string;
  duration: number;
  backdrop: { hue: number; hills: number; seed: number };
  cast: Record<string, { character: Character; x: number; face: "left" | "right" }>;
  beats: Beat[]; // sorted by time
  camera: CamKey[]; // sorted by time
};

export const W = 1280;
export const H = 720;
const U = H / 4.2; // one character unit in px at zoom 1
const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

/** How long a beat lasts: its `for`, or until that character's next beat (or the scene's end). */
export function beatEnd(scene: Scene, beat: Beat): number {
  if (beat.for !== undefined) return beat.at + beat.for;
  const next = scene.beats.find((b) => b.who === beat.who && b.at > beat.at);
  return next ? next.at : scene.duration;
}

export type ActorState = { traits: Traits; x: number; flip: boolean; action: Action; phase: number; say?: string };

export function actorAt(scene: Scene, who: string, t: number, actions: Action[]): ActorState | null {
  const member = scene.cast[who];
  const idle = actions.find((a) => a.id === "idle") ?? actions[0];
  if (!member || !idle) return null;
  const traits = traitsOf(member.character);
  let x = member.x;
  let flip = member.face === "left";
  let active: Beat | null = null;
  for (const b of scene.beats) {
    if (b.who !== who || b.at > t) continue;
    if (b.face) flip = b.face === "left";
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
  return { traits, x, flip, action, phase: ((since * rateOf(traits)) / action.duration) % 1, say: live?.say };
}

export function cameraAt(scene: Scene, t: number): CamKey {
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

// The backdrop is also a formula: each ridge is a sum of two sines, and
// farther ridges slide and scale less with the camera (parallax).
function backdrop(ctx: CanvasRenderingContext2D, scene: Scene, cam: CamKey, theme: Theme) {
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

function bubble(ctx: CanvasRenderingContext2D, text: string, x: number, top: number, theme: Theme) {
  ctx.font = '500 27px Inter, system-ui, sans-serif';
  const words = text.split(/\s+/);
  const lines: string[] = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    if (last !== undefined && ctx.measureText(last + " " + w).width < 380) lines[lines.length - 1] = last + " " + w;
    else lines.push(w);
  }
  const bw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 44;
  const bh = lines.length * 36 + 26;
  const bx = Math.max(16, Math.min(W - bw - 16, x - bw / 2));
  const by = Math.max(16, top - bh - 22);
  ctx.fillStyle = theme.paper;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 18);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - 11, by + bh - 1);
  ctx.lineTo(x, by + bh + 15);
  ctx.lineTo(x + 11, by + bh - 1);
  ctx.fill();
  ctx.fillStyle = "#1b1c22";
  ctx.textBaseline = "middle";
  lines.forEach((l, i) => ctx.fillText(l, bx + 22, by + 13 + 18 + i * 36));
}

export function renderScene(ctx: CanvasRenderingContext2D, scene: Scene, t: number, actions: Action[], skin: Skin, theme: Theme) {
  const cam = cameraAt(scene, t);
  const px = U * cam.zoom;
  const ground = H / 2 + (0 - cam.y) * px;
  backdrop(ctx, scene, cam, theme);
  const said: { text: string; x: number; top: number }[] = [];
  for (const who of Object.keys(scene.cast)) {
    const a = actorAt(scene, who, t, actions);
    if (!a) continue;
    const x = W / 2 + (a.x - cam.x) * px;
    drawCharacter(ctx, a.traits, a.action, a.phase, skin, theme, { x, y: ground, px, flip: a.flip });
    if (a.say) said.push({ text: a.say, x, top: ground - (RIG[0].size(a.traits).h + 0.12) * px });
  }
  for (const s of said) bubble(ctx, s.text, s.x, s.top, theme); // bubbles sit above everyone
}
