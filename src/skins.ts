import type { EaseName } from "./actions";
import { unitShape } from "./curves";
import type { Param, ShapeSpec, SkinData } from "./data";
import { rigOf, type PartDef, type Proportions, type Traits } from "./rig";

export type Colors = Record<string, string>; // role name -> CSS colour
export type Theme = { paper: string; shadow: string; ink: string; dark: boolean };
export type DrawCtx = {
  ctx: CanvasRenderingContext2D;
  w: number; // part size in px
  h: number;
  px: number; // one character unit in px
  colors: Colors;
  theme: Theme;
  traits: Traits;
  swap?: string; // named artwork variant requested by the action, if any
  pair?: number; // for paired parts (eyes, brows): distance of each copy from the pivot, in px
  pass: "outer" | "fill"; // outer: only the heavy silhouette stroke
  rot: number; // the part's rotation on screen, in degrees, so light can stay put while parts turn
  flip: boolean; // the character is mirrored
  frame: number; // redraw counter for the line boil
  mono: string | null; // silhouette test: draw everything flat in this one colour
};

// The skin contract. A skin decides how traits look, how each part is drawn,
// how motion feels, and how the scene is dressed. It cannot change the part list.
export type Skin = {
  id: string;
  rig: string;
  /** Size multipliers per part: how a skin makes the same rig stocky, lanky or big-headed. */
  proportions: Proportions;
  palette: (t: Traits) => Colors;
  /** One draw function per rig part. Origin is the part's pivot. */
  parts: Record<string, (d: DrawCtx) => void>;
  /** Draws a whole limb as one curved stroke through its joints (character space, px). */
  tube: (d: DrawCtx, firstPart: string, joints: { x: number; y: number }[]) => void;
  style: SkinData["style"];
  motion: { ease: EaseName; exaggeration: number; fps: number | null };
  scene: { shadow: "soft" | "hard" };
  /** How the frame around the characters is finished. */
  look: Pick<SkinData, "light" | "backdrop" | "grade" | "caption">;
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const baseName = (partId: string) => partId.replace(/[LR]$/, "");
// Default colour role for a part when its shape names none.
const ROLE_OF: Record<string, string> = { body: "body", head: "head", hand: "limb", foot: "limb", eyes: "eye" };
const FALLBACK: ShapeSpec = { shape: "superellipse", params: {} };

/** A parameter is a number, or [low, high, trait]: the character's trait picks the value. */
const resolve = (p: Param, t: Traits) => (typeof p === "number" ? p : lerp(p[0], p[1], t[p[2]]));
// Lines thicken more slowly than the figure grows, so a close-up is not all ink.
const lineAt = (px: number, width: number) => Math.pow(px, 0.75) * 3.6 * width;
// A cheap, repeatable random number in -1..1 for the line boil.
const jitter = (a: number, b: number, c: number) => {
  const v = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
};
const hashOf = (id: string) => [...id].reduce((n, ch) => n * 31 + ch.charCodeAt(0), 7) % 997;

/** The light's direction in a part's own frame, so shading stays put while the part rotates. */
function localLight(d: DrawCtx, light: [number, number]): [number, number] {
  const len = Math.hypot(light[0], light[1]) || 1;
  const lx = ((d.flip ? -1 : 1) * light[0]) / len;
  const ly = light[1] / len;
  const a = (-d.rot * Math.PI) / 180;
  return [lx * Math.cos(a) - ly * Math.sin(a), lx * Math.sin(a) + ly * Math.cos(a)];
}

function colourOf(d: DrawCtx, role: string) {
  if (d.mono) return d.mono;
  return role.startsWith("#") ? role : (d.colors[role] ?? d.colors.body);
}

/** Stroke the current path in the skin's line colour. "shade" lines are a darker tone of the fill. */
function strokeLine(d: DrawCtx, style: SkinData["style"], color: string, width: number) {
  const { ctx, theme } = d;
  ctx.lineWidth = width;
  if (style.line === "shade") {
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.strokeStyle = "rgba(0,0,0,0.42)";
    ctx.stroke();
    return;
  }
  ctx.strokeStyle = style.line === "paper" ? theme.paper : style.line === "ink" ? theme.ink : style.line;
  ctx.stroke();
}

// Every part of every skin is drawn by this one function: a formula, fitted to
// the part's box, hung from its anchor, painted in the skin's style.
function drawShape(d: DrawCtx, part: PartDef, spec: ShapeSpec, data: SkinData) {
  const { ctx, w, h, px, theme, traits } = d;
  const style = data.style;
  const chosen = (d.swap && spec.swaps?.[d.swap]) || spec; // unknown swap: fall back to the base shape
  const params: Record<string, number> = {};
  for (const [k, v] of Object.entries(chosen.params)) params[k] = resolve(v, traits);
  const pts = unitShape(chosen.shape, params, resolve(chosen.rotate ?? 0, traits));
  const [sx, sy] = chosen.scale ?? [1, 1];
  const [ax, ay] = chosen.anchor ?? spec.anchor ?? part.anchor;
  const role = chosen.color ?? spec.color ?? ROLE_OF[baseName(part.id)] ?? "body";
  const color = colourOf(d, role);
  const flat = d.pair !== undefined; // small paired features are drawn without outline
  const fill = !!d.mono || (chosen.fill ?? spec.fill ?? (flat ? true : style.fill));
  const line = d.mono ? 0 : lineAt(px, chosen.stroke ?? spec.stroke ?? (flat ? 0 : style.stroke));
  const boil = d.mono ? 0 : style.wobble * px;
  const seed = hashOf(part.id);

  // Add the shape to the current path, shifted by (ox, oy).
  const trace = (ox: number, oy: number) => {
    pts.forEach(([x, y], i) => {
      let X = ox + (x * sx + 0.5 - ax) * w;
      let Y = oy + (y * sy + 0.5 - ay) * h;
      if (boil) {
        X += jitter(seed, i, d.frame) * boil;
        Y += jitter(seed + 1, i, d.frame) * boil;
      }
      i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
    });
    ctx.closePath();
  };
  const path = (cx: number) => {
    ctx.beginPath();
    trace(cx, 0);
  };

  const paint = (cx: number) => {
    ctx.lineJoin = "round";
    if (d.pass === "outer") {
      // The heavy line. The parts drawn later cover its inside, leaving the silhouette edge.
      if (flat || !fill || (chosen.stroke ?? spec.stroke) === 0) return;
      path(cx);
      strokeLine(d, style, color, lineAt(px, style.outer) * 2);
      return;
    }
    if (style.cast > 0 && !flat && line > 0) {
      // A hard offset shadow, like cut paper lifted off the page.
      ctx.save();
      ctx.shadowColor = theme.shadow;
      ctx.shadowOffsetX = px * style.cast * 0.8 * devicePixelRatio;
      ctx.shadowOffsetY = px * style.cast * devicePixelRatio;
      ctx.fillStyle = ctx.strokeStyle = style.line === "paper" ? theme.paper : color;
      ctx.lineWidth = line;
      path(cx);
      fill ? ctx.fill() : ctx.stroke();
      if (fill && line) ctx.stroke();
      ctx.restore();
    }
    if (!fill) {
      ctx.strokeStyle = color;
      ctx.lineWidth = line || px * 0.03;
      path(cx);
      ctx.stroke();
      return;
    }
    if (line && style.line !== "self") {
      path(cx);
      strokeLine(d, style, color, line);
    }
    ctx.fillStyle = color;
    path(cx);
    ctx.fill();

    // Cel shading and rim light: clip to the part, then tint the strip that a copy of the
    // part, slid along the light, leaves uncovered. One flat shadow shape, one light edge.
    if (!flat && !d.mono && (style.shade > 0 || style.rim > 0)) {
      const [lx, ly] = localLight(d, data.light);
      const m = Math.min(w, h);
      const far = 4 * Math.max(w, h) + 10;
      const strip = (slide: number, tint: string) => {
        ctx.beginPath();
        ctx.rect(-far, -far, far * 2, far * 2);
        trace(cx + lx * slide, ly * slide);
        ctx.fillStyle = tint;
        ctx.fill("evenodd");
      };
      ctx.save();
      path(cx);
      ctx.clip();
      if (style.shade > 0) strip(-m * 0.2, `rgba(0,0,12,${style.shade})`);
      if (style.rim > 0) strip(m * 0.07, `rgba(255,250,235,${style.rim})`);
      ctx.restore();
    }
    // A glint in each eye, on the side the light comes from.
    if (flat && style.glint && !d.mono && part.id === "eyes" && d.swap !== "shut") {
      const [lx, ly] = localLight(d, data.light);
      const ex = w * sx, ey = h * sy;
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.beginPath();
      ctx.arc(cx + (0.5 - ax) * w - lx * ex * 0.2, (0.5 - ay) * h - ly * ey * 0.22, Math.min(ex, ey) * 0.17, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  if (d.pair !== undefined) for (const s of [-1, 1]) paint(s * d.pair);
  else paint(0);
}

// A limb as one stroke: shoulder to wrist through the elbow, with round ends.
function drawTube(d: DrawCtx, spec: ShapeSpec, data: SkinData, joints: { x: number; y: number }[]) {
  const { ctx, px } = d;
  const style = data.style;
  const color = colourOf(d, spec.color ?? "body");
  const width = d.w * (spec.scale?.[0] ?? 1);
  const line = d.mono ? 0 : lineAt(px, spec.stroke ?? style.stroke);
  const path = (ox: number, oy: number) => {
    ctx.beginPath();
    ctx.moveTo(joints[0].x + ox, joints[0].y + oy);
    if (joints.length === 3) {
      // A curve that passes through the middle joint.
      const [a, b, c] = joints;
      ctx.quadraticCurveTo(2 * b.x - (a.x + c.x) / 2 + ox, 2 * b.y - (a.y + c.y) / 2 + oy, c.x + ox, c.y + oy);
    } else for (const j of joints.slice(1)) ctx.lineTo(j.x + ox, j.y + oy);
  };
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (d.pass === "outer") {
    path(0, 0);
    strokeLine(d, style, color, width + lineAt(px, style.outer) * 2);
    ctx.lineCap = "butt";
    return;
  }
  if (line && style.line !== "self" && style.fill) {
    path(0, 0);
    strokeLine(d, style, color, width + line);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = style.fill || d.mono ? width : line || px * 0.03;
  path(0, 0);
  ctx.stroke();
  if (style.shade > 0 && style.fill && !d.mono) {
    // The shaded side of the tube: a narrower dark stroke, slid along the light.
    const [lx, ly] = localLight({ ...d, rot: 0 }, data.light);
    ctx.strokeStyle = `rgba(0,0,12,${style.shade})`;
    ctx.lineWidth = width * 0.42;
    path(lx * width * 0.27, ly * width * 0.27);
    ctx.stroke();
  }
  ctx.lineCap = "butt";
}

export function makeSkin(d: SkinData): Skin {
  const { hue, saturation: sat, lightness } = d.palette;
  const parts: Skin["parts"] = {};
  const specOf = (id: string) => d.parts[id] ?? d.parts[baseName(id)];
  for (const part of rigOf(d.rig)) {
    if (part.id === "root") continue;
    const given = specOf(part.id);
    if (!given && part.optional) continue; // an optional part the skin leaves out
    const spec = given ?? FALLBACK;
    parts[part.id] = (ctx) => drawShape(ctx, part, spec, d);
  }
  return {
    id: d.id,
    rig: d.rig,
    proportions: d.proportions,
    palette: (t) => {
      const h = lerp(hue[0], hue[1], t.warmth);
      const l = lerp(lightness[0], lightness[1], t.warmth);
      const out: Colors = {
        body: `hsl(${h} ${sat}% ${l}%)`,
        head: `hsl(${h} ${sat}% ${l + 12}%)`,
        limb: `hsl(${h} ${sat}% ${l - 14}%)`,
        eye: `hsl(${h} ${Math.min(sat, 40)}% 14%)`,
      };
      // Named colours: bent by the character's traits, or picked from the skin's fixed swatches.
      for (const [name, c] of Object.entries(d.colors))
        out[name] =
          "pick" in c
            ? c.pick[Math.min(c.pick.length - 1, Math.floor(t[c.by] * c.pick.length))]
            : `hsl(${resolve(c.h, t)} ${resolve(c.s, t)}% ${resolve(c.l, t)}%)`;
      return out;
    },
    parts,
    tube: (ctx, firstPart, joints) => drawTube(ctx, specOf(firstPart) ?? FALLBACK, d, joints),
    style: d.style,
    motion: d.motion,
    scene: d.scene,
    look: { light: d.light, backdrop: d.backdrop, grade: d.grade, caption: d.caption },
  };
}

export const drawFnFor = (skin: Skin, partId: string) => skin.parts[partId];
