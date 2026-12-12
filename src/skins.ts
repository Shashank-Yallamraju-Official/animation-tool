import type { EaseName } from "./actions";
import type { Size, Traits } from "./rig";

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
const soft: Skin = {
  id: "soft",
  palette: (t) => {
    const hue = lerp(215, 18, t.warmth);
    return {
      body: `hsl(${hue} 58% 60%)`,
      head: `hsl(${hue} 64% 72%)`,
      limb: `hsl(${hue} 52% 46%)`,
      eye: `hsl(${hue} 40% 16%)`,
    };
  },
  parts: {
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
  },
  motion: { ease: "inOut", exaggeration: 1.2, fps: null },
  scene: { shadow: "soft" },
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

const cutout: Skin = {
  id: "cutout",
  // The same trait, read differently: warmth becomes tone, not hue.
  palette: (t) => {
    const l = lerp(34, 70, t.warmth);
    return {
      body: `hsl(250 7% ${l}%)`,
      head: `hsl(250 7% ${l + 12}%)`,
      limb: `hsl(250 8% ${l - 14}%)`,
      eye: `hsl(250 10% 12%)`,
    };
  },
  parts: {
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
  },
  motion: { ease: "linear", exaggeration: 0.85, fps: 12 },
  scene: { shadow: "hard" },
};

export const SKINS: Skin[] = [soft, cutout];

// Parts that share artwork (left/right) resolve to one draw function.
export function drawFnFor(skin: Skin, partId: string) {
  return skin.parts[partId] ?? skin.parts[partId.replace(/[LR]$/, "")];
}

export function validateSkins(skins: Skin[], partIds: string[]): string[] {
  const errors: string[] = [];
  for (const s of skins)
    for (const id of partIds)
      if (id !== "root" && !drawFnFor(s, id)) errors.push(`skin "${s.id}" has no artwork for part "${id}".`);
  return errors;
}
