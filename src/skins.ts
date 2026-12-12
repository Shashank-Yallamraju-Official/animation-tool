import type { EaseName } from "./actions";
import { unitShape } from "./curves";
import type { Param, ShapeSpec, SkinData } from "./data";
import { rigOf, type PartDef, type Traits } from "./rig";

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
};

// The skin contract. A skin decides how traits look, how each part is drawn,
// how motion feels, and how the scene is dressed. It cannot change the part list.
export type Skin = {
  id: string;
  rig: string;
  palette: (t: Traits) => Colors;
  /** One draw function per rig part. Origin is the part's pivot. */
  parts: Record<string, (d: DrawCtx) => void>;
  motion: { ease: EaseName; exaggeration: number; fps: number | null };
  scene: { shadow: "soft" | "hard" };
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const baseName = (partId: string) => partId.replace(/[LR]$/, "");
// Default colour role for a part when its shape names none.
const ROLE_OF: Record<string, string> = { body: "body", head: "head", hand: "limb", foot: "limb", eyes: "eye" };
const FALLBACK: ShapeSpec = { shape: "superellipse", params: {} };

/** A parameter is a number, or [low, high, trait]: the character's trait picks the value. */
const resolve = (p: Param, t: Traits) => (typeof p === "number" ? p : lerp(p[0], p[1], t[p[2]]));

// Every part of every skin is drawn by this one function: a formula, fitted to
// the part's box, hung from its anchor, painted in the skin's style.
function drawShape(d: DrawCtx, part: PartDef, spec: ShapeSpec, style: SkinData["style"]) {
  const { ctx, w, h, px, theme, traits } = d;
  const chosen = (d.swap && spec.swaps?.[d.swap]) || spec; // unknown swap: fall back to the base shape
  const params: Record<string, number> = {};
  for (const [k, v] of Object.entries(chosen.params)) params[k] = resolve(v, traits);
  const pts = unitShape(chosen.shape, params, resolve(chosen.rotate ?? 0, traits));
  const [sx, sy] = chosen.scale ?? [1, 1];
  const [ax, ay] = chosen.anchor ?? spec.anchor ?? part.anchor;
  const role = chosen.color ?? spec.color ?? ROLE_OF[baseName(part.id)] ?? "body";
  const color = role.startsWith("#") ? role : (d.colors[role] ?? d.colors.body);
  const flat = d.pair !== undefined; // small paired features are drawn without outline
  const fill = chosen.fill ?? spec.fill ?? (flat ? true : style.fill);
  // Outlines thicken more slowly than the figure grows, so a close-up is not all ink.
  const line = Math.pow(px, 0.75) * 3.6 * (chosen.stroke ?? spec.stroke ?? (flat ? 0 : style.stroke));
  const lineColor = style.line === "paper" ? theme.paper : style.line === "ink" ? theme.ink : style.line === "self" ? color : style.line;

  const path = (cx: number) => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => {
      const X = cx + (x * sx + 0.5 - ax) * w;
      const Y = (y * sy + 0.5 - ay) * h;
      i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
    });
    ctx.closePath();
  };
  const paint = (cx: number) => {
    ctx.lineJoin = "round";
    if (style.cast > 0 && !flat && line > 0) {
      // A hard offset shadow, like cut paper lifted off the page.
      ctx.save();
      ctx.shadowColor = theme.shadow;
      ctx.shadowOffsetX = px * style.cast * 0.8 * devicePixelRatio;
      ctx.shadowOffsetY = px * style.cast * devicePixelRatio;
      ctx.fillStyle = ctx.strokeStyle = style.line === "self" ? color : lineColor;
      ctx.lineWidth = line;
      path(cx);
      fill ? ctx.fill() : ctx.stroke();
      if (fill && line) ctx.stroke();
      ctx.restore();
    }
    if (fill) {
      if (line && style.line !== "self") {
        ctx.strokeStyle = lineColor;
        ctx.lineWidth = line;
        path(cx);
        ctx.stroke();
      }
      ctx.fillStyle = color;
      path(cx);
      ctx.fill();
    } else {
      ctx.strokeStyle = color;
      ctx.lineWidth = line || px * 0.03;
      path(cx);
      ctx.stroke();
    }
  };
  if (d.pair !== undefined) for (const s of [-1, 1]) paint(s * d.pair);
  else paint(0);
}

export function makeSkin(d: SkinData): Skin {
  const { hue, saturation: sat, lightness } = d.palette;
  const parts: Skin["parts"] = {};
  for (const part of rigOf(d.rig)) {
    if (part.id === "root") continue;
    const spec = d.parts[part.id] ?? d.parts[baseName(part.id)] ?? FALLBACK;
    parts[part.id] = (ctx) => drawShape(ctx, part, spec, d.style);
  }
  return {
    id: d.id,
    rig: d.rig,
    palette: (t) => {
      const h = lerp(hue[0], hue[1], t.warmth);
      const l = lerp(lightness[0], lightness[1], t.warmth);
      const out: Colors = {
        body: `hsl(${h} ${sat}% ${l}%)`,
        head: `hsl(${h} ${sat}% ${l + 12}%)`,
        limb: `hsl(${h} ${sat}% ${l - 14}%)`,
        eye: `hsl(${h} ${Math.min(sat, 40)}% 14%)`,
      };
      // Named colours, each bent by the character's traits.
      for (const [name, c] of Object.entries(d.colors)) out[name] = `hsl(${resolve(c.h, t)} ${resolve(c.s, t)}% ${resolve(c.l, t)}%)`;
      return out;
    },
    parts,
    motion: d.motion,
    scene: d.scene,
  };
}

export const drawFnFor = (skin: Skin, partId: string) => skin.parts[partId];
