import type { Action, EaseName, Track } from "./actions";
import { PROPS, PROP_REST, RIG, type Prop, type Size, type Traits } from "./rig";
import { drawFnFor, type Skin, type Theme } from "./skins";

const EASE: Record<EaseName, (t: number) => number> = {
  linear: (t) => t,
  inOut: (t) => t * t * (3 - 2 * t),
  outBack: (t) => {
    const c = 1.70158;
    return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
  },
};

function sample(track: Track, t: number, ease: (t: number) => number): number {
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

export type Pose = Record<string, { x: number; y: number; rot: number; sx: number; sy: number; o: number; size: Size }>;

// State over time: pose = f(rig, traits, action, time, skin motion profile).
// Pure. Positions are in character units, in root space.
export function pose(traits: Traits, action: Action, seconds: number, skin: Skin): Pose {
  const rate = 0.8 + traits.energy * 0.45;
  let s = seconds * rate;
  if (skin.motion.fps) s = Math.floor(s * skin.motion.fps) / skin.motion.fps; // stepped playback
  const t = (s % action.duration) / action.duration;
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
      v[prop] = track ? rest + (sample(track, t, ease) - rest) * ex : rest;
    }
    const size = sizes[part.id];
    const rest = part.rest(traits, sizes);
    const parent = part.parent ? out[part.parent] : null;
    // Children follow a parent's position, rotation and stretch, but keep their own scale.
    const lx = rest.x * (parent?.sx ?? 1) + v.x * size.w;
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
    };
  }
  return out;
}

// Rendering: one pose in, one picture out.
export function render(
  ctx: CanvasRenderingContext2D,
  cell: number,
  traits: Traits,
  action: Action,
  seconds: number,
  skin: Skin,
  theme: Theme,
) {
  const p = pose(traits, action, seconds, skin);
  const px = cell * 0.4;
  const gx = cell / 2;
  const gy = cell * 0.86;
  const colors = skin.palette(traits);

  ctx.clearRect(0, 0, cell, cell);

  // Ground shadow shrinks as the character leaves the ground.
  const lift = Math.max(0, -p.root.y);
  const sw = p.body.size.w * px * (0.75 - lift * 1.2);
  ctx.fillStyle = theme.shadow;
  ctx.beginPath();
  if (skin.scene.shadow === "soft") ctx.ellipse(gx + p.root.x * px, gy, sw, px * 0.05, 0, 0, Math.PI * 2);
  else ctx.rect(gx + p.root.x * px - sw, gy - px * 0.02, sw * 2, px * 0.05);
  ctx.fill();

  for (const part of RIG) {
    const draw = drawFnFor(skin, part.id);
    if (!draw) continue;
    const s = p[part.id];
    ctx.save();
    ctx.translate(gx + s.x * px, gy + s.y * px);
    ctx.rotate((s.rot * Math.PI) / 180);
    ctx.scale(s.sx, s.sy);
    ctx.globalAlpha = s.o;
    draw({ ctx, w: s.size.w * px, h: s.size.h * px, px, colors, theme });
    ctx.restore();
  }
}
