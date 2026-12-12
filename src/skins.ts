import type { EaseName } from "./actions";
import type { SkinData } from "./data";
import type { Traits } from "./rig";

export type Colors = { body: string; head: string; limb: string; eye: string };
export type Theme = { paper: string; shadow: string; ink: string };
export type DrawCtx = {
  ctx: CanvasRenderingContext2D;
  w: number; // part size in px
  h: number;
  px: number; // one character unit in px
  colors: Colors;
  theme: Theme;
};

// The skin contract. A skin decides how traits look, how each part is drawn,
// how motion feels, and how the scene is dressed. It cannot change the part list.
export type Skin = {
  id: string;
  palette: (t: Traits) => Colors;
  /** One draw function per rig part. Origin is the part's pivot. */
  parts: Record<string, (d: DrawCtx) => void>;
  motion: { ease: EaseName; exaggeration: number; fps: number | null };
  scene: { shadow: "soft" | "hard" };
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// --- soft: round, colourful, smooth, a little bouncy -------------------------
const softParts: Skin["parts"] = {
    body: ({ ctx, w, h, colors }) => {
      ctx.fillStyle = colors.body;
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h, w, h, Math.min(w, h) * 0.46);
      ctx.fill();
    },
    head: ({ ctx, w, colors }) => {
      ctx.fillStyle = colors.head;
      ctx.beginPath();
      ctx.arc(0, -w / 2, w / 2, 0, Math.PI * 2);
      ctx.fill();
    },
    eyes: ({ ctx, w, px, colors }) => {
      ctx.fillStyle = colors.eye;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(s * px * 0.11, 0, w / 2, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    hand: ({ ctx, w, colors }) => {
      ctx.fillStyle = colors.limb;
      ctx.beginPath();
      ctx.arc(0, 0, w / 2, 0, Math.PI * 2);
      ctx.fill();
    },
    foot: ({ ctx, w, h, colors }) => {
      ctx.fillStyle = colors.limb;
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h, w, h, h / 2);
      ctx.fill();
    },
};

// --- cutout: faceted grey paper, hard shadow, stepped on twos ----------------
function paper(d: DrawCtx, fill: string, pts: [number, number][]) {
  const { ctx, px, theme } = d;
  const path = () => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };
  ctx.lineJoin = "round";
  // Hard shadow: the screen-space offset is baked in by the renderer via shadowOffset.
  ctx.save();
  ctx.shadowColor = theme.shadow;
  ctx.shadowOffsetX = px * 0.035 * devicePixelRatio;
  ctx.shadowOffsetY = px * 0.045 * devicePixelRatio;
  ctx.shadowBlur = 0;
  ctx.strokeStyle = theme.paper;
  ctx.lineWidth = px * 0.07;
  path();
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = theme.paper;
  ctx.lineWidth = px * 0.07;
  path();
  ctx.stroke();
  ctx.fillStyle = fill;
  path();
  ctx.fill();
}

const cutoutParts: Skin["parts"] = {
    body: (d) =>
      paper(d, d.colors.body, [
        [-d.w * 0.5, 0],
        [-d.w * 0.36, -d.h],
        [d.w * 0.3, -d.h * 0.96],
        [d.w * 0.5, -d.h * 0.06],
      ]),
    head: (d) => {
      const r = d.w / 2;
      paper(d, d.colors.head, [
        [-r * 0.55, 0],
        [-r, -r * 0.8],
        [-r * 0.7, -r * 1.75],
        [r * 0.2, -r * 2],
        [r, -r * 1.3],
        [r * 0.75, -r * 0.2],
      ]);
    },
    eyes: ({ ctx, w, h, px, colors }) => {
      ctx.fillStyle = colors.eye;
      for (const s of [-1, 1]) ctx.fillRect(s * px * 0.11 - w * 0.7, -h * 0.35, w * 1.4, h * 0.7);
    },
    hand: (d) => {
      const r = d.w / 2;
      paper(d, d.colors.limb, [
        [0, -r],
        [r, 0],
        [0, r],
        [-r, 0],
      ]);
    },
    foot: (d) =>
      paper(d, d.colors.limb, [
        [-d.w / 2, 0],
        [-d.w * 0.3, -d.h],
        [d.w / 2, 0],
      ]),
};

// Artwork lives in code; everything else about a skin lives in its file.
export const DRAW_SETS: Record<string, Skin["parts"]> = { soft: softParts, cutout: cutoutParts };

export function makeSkin(d: SkinData): Skin {
  const { hue, saturation: sat, lightness } = d.palette;
  return {
    id: d.id,
    palette: (t) => {
      const h = lerp(hue[0], hue[1], t.warmth);
      const l = lerp(lightness[0], lightness[1], t.warmth);
      return {
        body: `hsl(${h} ${sat}% ${l}%)`,
        head: `hsl(${h} ${sat}% ${l + 12}%)`,
        limb: `hsl(${h} ${sat}% ${l - 14}%)`,
        eye: `hsl(${h} ${Math.min(sat, 40)}% 14%)`,
      };
    },
    parts: DRAW_SETS[d.draw] ?? {},
    motion: d.motion,
    scene: d.scene,
  };
}

// Parts that share artwork (left/right) resolve to one draw function.
export function drawFnFor(skin: Skin, partId: string) {
  return skin.parts[partId] ?? skin.parts[partId.replace(/[LR]$/, "")];
}
