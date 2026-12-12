import type { Action, EaseName, Track } from "./actions";
import { WAVES } from "./curves";
import { PROPS, PROP_REST, rigOf, type Prop, type Size, type Traits } from "./rig";
import { drawFnFor, type Skin, type Theme } from "./skins";

const EASE: Record<EaseName, (t: number) => number> = {
  linear: (t) => t,
  inOut: (t) => t * t * (3 - 2 * t),
  outBack: (t) => {
    const c = 1.70158;
    return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
  },
};

function sample(track: Track, t: number, ease: (t: number) => number, rest: number): number {
  if (!Array.isArray(track)) {
    const wave = WAVES[track.fn] ?? WAVES.sine;
    return rest + track.bias + track.amp * wave(track.cycles * t + track.phase, t, track.decay);
  }
  const keys: [number, number][] =
    typeof track[0] === "number"
      ? (track as number[]).map((v, i, a) => [a.length > 1 ? i / (a.length - 1) : 0, v])
      : (track as [number, number][]);
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, v1] = keys[i];
    if (t <= t1) {
      const [t0, v0] = keys[i - 1];
      return v0 + (v1 - v0) * ease((t - t0) / (t1 - t0 || 1));
    }
  }
  return keys[keys.length - 1][1];
}

export type Pose = Record<string, { x: number; y: number; rot: number; sx: number; sy: number; o: number; size: Size; swap?: string; turn: number; pair?: number }>;

/** Playback rate: every character performs at its own speed. */
export const rateOf = (t: Traits) => 0.8 + t.energy * 0.45;

/** Where in the clip (0..1) a character is at a given clock time. */
export function phaseOf(traits: Traits, action: Action, seconds: number): number {
  return ((seconds * rateOf(traits)) % action.duration) / action.duration;
}

// State over time: pose = f(rig, traits, action, phase, skin motion profile).
// Pure. Positions are in character units, in root space.
/** `extra` adds offsets on top of the clip, keyed "part.prop": how a scene turns a head. */
export function pose(traits: Traits, action: Action, phase: number, skin: Skin, extra?: Record<string, number>): Pose {
  const RIG = rigOf(action.rig);
  let s = (((phase % 1) + 1) % 1) * action.duration;
  if (skin.motion.fps) s = Math.floor(s * skin.motion.fps + 1e-6) / skin.motion.fps; // stepped playback
  const t = s / action.duration;
  const ease = EASE[action.ease ?? skin.motion.ease];
  const ex = skin.motion.exaggeration;

  const sizes: Record<string, Size> = {};
  for (const p of RIG) sizes[p.id] = p.size(traits);

  const out: Pose = {};
  for (const part of RIG) {
    const v = {} as Record<Prop, number>;
    for (const prop of PROPS) {
      const track = action.tracks[`${part.id}.${prop}`];
      const rest = PROP_REST[prop];
      v[prop] = (track ? rest + (sample(track, t, ease, rest) - rest) * ex : rest) + (extra?.[`${part.id}.${prop}`] ?? 0);
    }
    const size = sizes[part.id];
    const rest = part.rest(traits, sizes);
    const parent = part.parent ? out[part.parent] : null;
    // Children follow a parent's position, rotation and stretch, but keep their own scale.
    // A turning parent slides this feature sideways and narrows it, like a face on a sphere.
    const slide = part.turn && parent ? parent.turn * part.turn * parent.size.w : 0;
    if (part.turn && parent) v.sx *= 1 - 0.3 * Math.abs(parent.turn);
    const lx = rest.x * (parent?.sx ?? 1) + v.x * size.w + slide;
    const ly = rest.y * (parent?.sy ?? 1) + v.y * size.h;
    const pr = ((parent?.rot ?? 0) * Math.PI) / 180;
    out[part.id] = {
      x: (parent?.x ?? 0) + lx * Math.cos(pr) - ly * Math.sin(pr),
      y: (parent?.y ?? 0) + lx * Math.sin(pr) + ly * Math.cos(pr),
      rot: (parent?.rot ?? 0) + v.rot,
      sx: v.sx,
      sy: v.sy,
      o: v.o * (parent?.o ?? 1),
      size,
      turn: v.turn,
      pair: part.pair?.(sizes),
      // Swaps hold: the latest key at or before t wins.
      swap: action.swaps[part.id]?.reduce<string | undefined>((cur, [kt, name]) => (kt <= t + 1e-9 ? name : cur), undefined),
    };
  }
  return out;
}

// Rendering: one pose in, one picture out. Draws a character with its ground
// point at (x, y), one character unit = px pixels. `ghosts` are extra poses at
// the given offsets (in seconds of clip time), drawn faintly: onion skinning.
export function drawCharacter(
  ctx: CanvasRenderingContext2D,
  traits: Traits,
  action: Action,
  phase: number,
  skin: Skin,
  theme: Theme,
  at: { x: number; y: number; px: number; flip?: boolean; extra?: Record<string, number> },
  ghosts: number[] = [],
) {
  const { px } = at;
  const order = rigOf(action.rig).map((part, i) => ({ part, z: part.z ?? i })).sort((a, b) => a.z - b.z);
  const colors = skin.palette(traits);
  const drawPose = (p: Pose, alpha: number) => {
    for (const { part } of order) {
      const draw = drawFnFor(skin, part.id);
      if (!draw) continue;
      const s = p[part.id];
      ctx.save();
      ctx.translate(s.x * px, s.y * px);
      ctx.rotate((s.rot * Math.PI) / 180);
      ctx.scale(s.sx, s.sy);
      ctx.globalAlpha = s.o * alpha;
      draw({ ctx, w: s.size.w * px, h: s.size.h * px, px, colors, theme, traits, swap: s.swap, pair: s.pair === undefined ? undefined : s.pair * px });
      ctx.restore();
    }
  };

  const p = pose(traits, action, phase, skin, at.extra);
  ctx.save();
  ctx.translate(at.x, at.y);
  if (at.flip) ctx.scale(-1, 1);

  // Ground shadow shrinks as the character leaves the ground.
  const lift = Math.max(0, -p.root.y);
  const sw = p.root.size.w * px * (0.75 - lift * 1.2);
  ctx.fillStyle = theme.shadow;
  ctx.beginPath();
  if (skin.scene.shadow === "soft") ctx.ellipse(p.root.x * px, 0, sw, px * 0.05, 0, 0, Math.PI * 2);
  else ctx.rect(p.root.x * px - sw, -px * 0.02, sw * 2, px * 0.05);
  ctx.fill();

  ghosts.forEach((off, i) => drawPose(pose(traits, action, phase + off / action.duration, skin, at.extra), 0.26 - i * 0.09));
  drawPose(p, 1);
  ctx.restore();
}

/** One character, fitted to a square cell. */
export function render(
  ctx: CanvasRenderingContext2D,
  cell: number,
  traits: Traits,
  action: Action,
  phase: number,
  skin: Skin,
  theme: Theme,
  ghosts: number[] = [],
) {
  // Fit: tall characters scale down so a jump never leaves the cell.
  const rootH = rigOf(action.rig)[0].size(traits).h;
  const px = Math.min(cell * 0.4, (cell * 0.76) / (rootH * 1.25));
  ctx.clearRect(0, 0, cell, cell);
  drawCharacter(ctx, traits, action, phase, skin, theme, { x: cell / 2, y: cell * 0.86, px }, ghosts);
}
