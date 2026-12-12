// Rigs: one registry per body plan, declared once. Everything else (validation,
// posing, draw order, skins) is derived from these lists. Adding a detail = one entry.

export type Traits = {
  warmth: number; // 0 cool .. 1 warm   (skins decide what this looks like)
  height: number; // 0 short .. 1 tall
  weight: number; // 0 slight .. 1 heavy
  head: number; // 0 small .. 1 large
  energy: number; // 0 slow .. 1 quick  (playback rate)
  tilt: number; // 0 leans one way .. 1 the other: a built-in asymmetry, so nobody stands perfectly square
};

export const TRAIT_KEYS = ["warmth", "height", "weight", "head", "energy", "tilt"] as const;

export type Size = { w: number; h: number };
export type Vec = { x: number; y: number };

export type PartDef = {
  id: string;
  parent: string | null; // parents must come before their children in the list
  /** Where the pivot sits inside the part's box: [0..1 across, 0..1 down]. Skins may override. */
  anchor: [number, number];
  /** Size in character units (1 unit = about half a human's height). */
  size: (t: Traits) => Size;
  /** Rest position of the pivot, relative to the parent's pivot, in units. */
  rest: (t: Traits, sizes: Record<string, Size>) => Vec;
  /** Draw order; higher is in front. Defaults to list order. */
  z?: number;
  /** Drawn twice, mirrored either side of the pivot, this far apart (units from centre). */
  pair?: (sizes: Record<string, Size>) => number;
  /** How far this feature slides across its parent when the parent turns (fraction of parent width). */
  turn?: number;
  /** Grows and shrinks with its parent when a skin changes proportions (a face follows its head). */
  inherit?: boolean;
  /** Follow-through: how strongly this part swings behind its parent's motion, then catches up. */
  lag?: number;
  /** A skin may leave this part out; it is then simply not drawn. */
  optional?: boolean;
  /** Root only: the figure's overall size, measured from its parts once proportions are applied. */
  fit?: (sizes: Record<string, Size>) => Size;
};

/** A skin's proportions: a multiplier per part, or [width, height] multipliers. */
export type Proportions = Record<string, number | [number, number]>;

/** Every part's size for one character, after the skin's proportions are applied. */
export function sizesOf(rig: PartDef[], t: Traits, prop: Proportions = {}): Record<string, Size> {
  const sizes: Record<string, Size> = {};
  const mult: Record<string, [number, number]> = {};
  for (const p of rig) {
    const own = prop[p.id] ?? prop[p.id.replace(/[LR]$/, "")] ?? 1;
    const [ow, oh] = Array.isArray(own) ? own : [own, own];
    const [pw, ph] = p.inherit && p.parent ? mult[p.parent] : [1, 1];
    mult[p.id] = [ow * pw, oh * ph];
    const s = p.size(t);
    sizes[p.id] = { w: s.w * mult[p.id][0], h: s.h * mult[p.id][1] };
  }
  if (rig[0].fit) sizes[rig[0].id] = rig[0].fit(sizes);
  return sizes;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const sq = (d: number): Size => ({ w: d, h: d });

// ---- blob: body, head, eyes, floating hands and feet ----------------------------
// Pivots: root = ground point, body/feet = bottom centre, head = neck, eyes/hands = centre.
const BLOB: PartDef[] = [
  {
    id: "root", parent: null, anchor: [0.5, 1],
    size: (t) => ({ w: lerp(0.5, 0.95, t.weight), h: lerp(0.7, 1.15, t.height) + 2 * lerp(0.26, 0.4, t.head) }),
    rest: () => ({ x: 0, y: 0 }),
    fit: (s) => ({ w: s.body.w, h: s.body.h + s.head.h }),
  },
  { id: "footL", parent: "root", anchor: [0.5, 1], size: (t) => ({ w: lerp(0.2, 0.3, t.weight), h: 0.13 }), rest: (_t, s) => ({ x: -s.body.w * 0.27, y: 0 }) },
  { id: "footR", parent: "root", anchor: [0.5, 1], size: (t) => ({ w: lerp(0.2, 0.3, t.weight), h: 0.13 }), rest: (_t, s) => ({ x: s.body.w * 0.27, y: 0 }) },
  { id: "body", parent: "root", anchor: [0.5, 1], size: (t) => ({ w: lerp(0.5, 0.95, t.weight), h: lerp(0.7, 1.15, t.height) }), rest: () => ({ x: 0, y: -0.07 }) },
  { id: "head", parent: "body", anchor: [0.5, 1], size: (t) => sq(2 * lerp(0.26, 0.4, t.head)), rest: (_t, s) => ({ x: 0, y: -s.body.h + 0.06 }) },
  { id: "eyes", parent: "head", anchor: [0.5, 0.5], size: () => sq(0.07), rest: (_t, s) => ({ x: 0, y: -s.head.h * 0.52 }), pair: () => 0.11, turn: 0.28, inherit: true },
  { id: "handL", parent: "body", anchor: [0.5, 0.5], size: (t) => sq(lerp(0.17, 0.24, t.weight)), rest: (_t, s) => ({ x: -(s.body.w / 2 + 0.1), y: -s.body.h * 0.48 }) },
  { id: "handR", parent: "body", anchor: [0.5, 0.5], size: (t) => sq(lerp(0.17, 0.24, t.weight)), rest: (_t, s) => ({ x: s.body.w / 2 + 0.1, y: -s.body.h * 0.48 }) },
];

// ---- human: realistic proportions, about seven and a half heads tall ------------
// Limbs pivot at their top joint (hip, shoulder, elbow, wrist). Left/right are the viewer's.
const H = (t: Traits) => lerp(1.85, 2.2, t.height); // total height
const shoulders = (t: Traits) => lerp(0.44, 0.6, t.weight);
const limb = (t: Traits) => lerp(0.105, 0.15, t.weight);
const headH = (t: Traits) => H(t) / lerp(7.9, 6.6, t.head);
const headW = (t: Traits) => headH(t) * 0.76;
const leg = (side: -1 | 1): PartDef => ({
  id: side < 0 ? "legL" : "legR", parent: "root", anchor: [0.5, 0.02], z: 1,
  size: (t) => ({ w: limb(t) * 1.35, h: H(t) * 0.49 }),
  rest: (_t, s) => ({ x: side * s.torso.w * 0.2, y: -s.legL.h * 0.98 }),
});
const foot = (side: -1 | 1): PartDef => ({
  id: side < 0 ? "footL" : "footR", parent: side < 0 ? "legL" : "legR", anchor: [0.4, 1], z: 2,
  size: (t) => ({ w: lerp(0.2, 0.24, t.weight), h: 0.075 }),
  rest: (_t, s) => ({ x: side * 0.02, y: s.legL.h * 0.98 }),
});
const arm = (side: -1 | 1): PartDef[] => {
  const s = side < 0 ? "L" : "R";
  return [
    { id: "arm" + s, parent: "torso", anchor: [0.5, 0.07], z: 8, size: (t) => ({ w: limb(t) * 1.1, h: H(t) * 0.18 }), rest: (_t, z) => ({ x: side * (z.torso.w / 2 - 0.035), y: -z.torso.h + 0.05 }) },
    { id: "fore" + s, parent: "arm" + s, anchor: [0.5, 0.05], z: 9, size: (t) => ({ w: limb(t) * 0.95, h: H(t) * 0.155 }), rest: (_t, z) => ({ x: 0, y: z["arm" + s].h * 0.88 }) },
    { id: "hand" + s, parent: "fore" + s, anchor: [0.5, 0.15], z: 10, lag: 0.5, size: (t) => ({ w: limb(t) * 0.8, h: 0.115 }), rest: (_t, z) => ({ x: 0, y: z["fore" + s].h * 0.93 }) },
  ];
};
const face = (id: string, y: number, w: number, h: number, turn: number, pair?: number): PartDef => ({
  id, parent: "head", anchor: [0.5, 0.5], z: 14, turn, inherit: true,
  size: (t) => ({ w: headW(t) * w, h: headH(t) * h }),
  rest: (_t, s) => ({ x: 0, y: -s.head.h * y }),
  pair: pair === undefined ? undefined : (s) => s.head.w * pair,
});
const HUMAN: PartDef[] = [
  {
    id: "root", parent: null, anchor: [0.5, 1], size: (t) => ({ w: shoulders(t), h: H(t) }), rest: () => ({ x: 0, y: 0 }),
    fit: (s) => ({ w: s.torso.w, h: s.legL.h * 0.93 + s.torso.h + s.neck.h * 0.4 + s.head.h * 1.06 }),
  },
  leg(-1), leg(1), foot(-1), foot(1),
  { id: "torso", parent: "root", anchor: [0.5, 1], z: 5, size: (t) => ({ w: shoulders(t), h: H(t) * 0.345 }), rest: (_t, s) => ({ x: 0, y: -s.legL.h * 0.93 }) },
  { id: "neck", parent: "torso", anchor: [0.5, 1], z: 4, size: (t) => ({ w: headW(t) * 0.5, h: H(t) * 0.07 }), rest: (_t, s) => ({ x: 0, y: -s.torso.h + 0.03 }) },
  { id: "shirt", parent: "torso", anchor: [0.5, 0], z: 6, inherit: true, size: (t) => ({ w: shoulders(t) * 0.36, h: H(t) * 0.15 }), rest: (_t, s) => ({ x: 0, y: -s.torso.h + 0.005 }) },
  { id: "tie", parent: "torso", anchor: [0.5, 0], z: 7, inherit: true, lag: 2.6, size: (t) => ({ w: 0.055, h: H(t) * 0.135 }), rest: (_t, s) => ({ x: 0, y: -s.torso.h + 0.02 }) },
  ...arm(-1), ...arm(1),
  { id: "head", parent: "torso", anchor: [0.5, 1], z: 12, size: (t) => ({ w: headW(t), h: headH(t) }), rest: (_t, s) => ({ x: 0, y: -s.torso.h - s.neck.h * 0.4 }) },
  { id: "hair", parent: "head", anchor: [0.5, 0], z: 13, turn: -0.06, inherit: true, lag: 1.6, size: (t) => ({ w: headW(t) * 1.08, h: headH(t) * 0.35 }), rest: (_t, s) => ({ x: 0, y: -s.head.h * 1.06 }) },
  face("brows", 0.63, 0.25, 0.04, 0.3, 0.215),
  face("eyes", 0.54, 0.19, 0.075, 0.3, 0.215),
  { ...face("cheeks", 0.33, 0.2, 0.085, 0.3, 0.31), optional: true },
  face("nose", 0.38, 0.13, 0.17, 0.46),
  face("mouth", 0.2, 0.34, 0.045, 0.3),
];

export const RIGS: Record<string, PartDef[]> = { blob: BLOB, human: HUMAN };

// Limbs that a skin may draw as one curved tube: the joints it runs through, shoulder to wrist or hip to ankle.
export const CHAINS: Record<string, { segments: string[]; end: string }[]> = {
  human: [
    { segments: ["armL", "foreL"], end: "handL" },
    { segments: ["armR", "foreR"], end: "handR" },
    { segments: ["legL"], end: "footL" },
    { segments: ["legR"], end: "footR" },
  ],
};

// Offsets every character carries all the time, keyed "part.prop":
// asymmetry from the tilt trait, and a slow breath so a held pose never freezes.
export function standing(rig: string, t: Traits, time: number): Record<string, number> {
  const k = t.tilt - 0.5;
  const breath = Math.sin((time * Math.PI * 2) / 3.4 + t.energy * 6);
  if (rig === "human")
    return { "head.rot": k * 7, "torso.rot": k * 1.6, "hair.x": k * 0.22, "brows.rot": k * 9, "torso.sy": breath * 0.006, "head.y": -breath * 0.012 };
  return { "head.rot": k * 6, "body.sy": breath * 0.008 };
}
export const rigOf = (rig: string) => RIGS[rig] ?? BLOB;
export const partIds = (rig: string) => rigOf(rig).map((p) => p.id);

// The closed vocabulary of animatable properties.
// x, y: offset from rest, in multiples of the part's OWN size (normalized).
// rot: degrees. sx, sy: scale multipliers. o: opacity.
// turn: -1..1, a head turn; face features slide across to suggest the angle.
export const PROPS = ["x", "y", "rot", "sx", "sy", "o", "turn"] as const;
export type Prop = (typeof PROPS)[number];
export const PROP_REST: Record<Prop, number> = { x: 0, y: 0, rot: 0, sx: 1, sy: 1, o: 1, turn: 0 };
