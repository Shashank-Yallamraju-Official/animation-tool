// Rigs: one registry per body plan, declared once. Everything else (validation,
// posing, draw order, skins) is derived from these lists. Adding a detail = one entry.

export type Traits = {
  warmth: number; // 0 cool .. 1 warm   (skins decide what this looks like)
  height: number; // 0 short .. 1 tall
  weight: number; // 0 slight .. 1 heavy
  head: number; // 0 small .. 1 large
  energy: number; // 0 slow .. 1 quick  (playback rate)
};

export const TRAIT_KEYS = ["warmth", "height", "weight", "head", "energy"] as const;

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
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const sq = (d: number): Size => ({ w: d, h: d });

// ---- blob: body, head, eyes, floating hands and feet ----------------------------
// Pivots: root = ground point, body/feet = bottom centre, head = neck, eyes/hands = centre.
const BLOB: PartDef[] = [
  {
    id: "root", parent: null, anchor: [0.5, 1],
    size: (t) => ({ w: lerp(0.5, 0.95, t.weight), h: lerp(0.7, 1.15, t.height) + 2 * lerp(0.26, 0.4, t.head) }),
    rest: () => ({ x: 0, y: 0 }),
  },
  { id: "footL", parent: "root", anchor: [0.5, 1], size: (t) => ({ w: lerp(0.2, 0.3, t.weight), h: 0.13 }), rest: (_t, s) => ({ x: -s.body.w * 0.27, y: 0 }) },
  { id: "footR", parent: "root", anchor: [0.5, 1], size: (t) => ({ w: lerp(0.2, 0.3, t.weight), h: 0.13 }), rest: (_t, s) => ({ x: s.body.w * 0.27, y: 0 }) },
  { id: "body", parent: "root", anchor: [0.5, 1], size: (t) => ({ w: lerp(0.5, 0.95, t.weight), h: lerp(0.7, 1.15, t.height) }), rest: () => ({ x: 0, y: -0.07 }) },
  { id: "head", parent: "body", anchor: [0.5, 1], size: (t) => sq(2 * lerp(0.26, 0.4, t.head)), rest: (_t, s) => ({ x: 0, y: -s.body.h + 0.06 }) },
  { id: "eyes", parent: "head", anchor: [0.5, 0.5], size: () => sq(0.07), rest: (_t, s) => ({ x: 0, y: -s.head.h * 0.52 }), pair: () => 0.11, turn: 0.28 },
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
  rest: (t, s) => ({ x: side * s.torso.w * 0.2, y: -H(t) * 0.48 }),
});
const foot = (side: -1 | 1): PartDef => ({
  id: side < 0 ? "footL" : "footR", parent: side < 0 ? "legL" : "legR", anchor: [0.4, 1], z: 2,
  size: (t) => ({ w: lerp(0.2, 0.24, t.weight), h: 0.075 }),
  rest: (t) => ({ x: side * 0.02, y: H(t) * 0.48 }),
});
const arm = (side: -1 | 1): PartDef[] => {
  const s = side < 0 ? "L" : "R";
  return [
    { id: "arm" + s, parent: "torso", anchor: [0.5, 0.07], z: 8, size: (t) => ({ w: limb(t) * 1.1, h: H(t) * 0.18 }), rest: (_t, z) => ({ x: side * (z.torso.w / 2 - 0.035), y: -z.torso.h + 0.05 }) },
    { id: "fore" + s, parent: "arm" + s, anchor: [0.5, 0.05], z: 9, size: (t) => ({ w: limb(t) * 0.95, h: H(t) * 0.155 }), rest: (_t, z) => ({ x: 0, y: z["arm" + s].h * 0.88 }) },
    { id: "hand" + s, parent: "fore" + s, anchor: [0.5, 0.15], z: 10, size: (t) => ({ w: limb(t) * 0.8, h: 0.115 }), rest: (_t, z) => ({ x: 0, y: z["fore" + s].h * 0.93 }) },
  ];
};
const face = (id: string, y: number, w: number, h: number, turn: number, pair?: number): PartDef => ({
  id, parent: "head", anchor: [0.5, 0.5], z: 14, turn,
  size: (t) => ({ w: headW(t) * w, h: headH(t) * h }),
  rest: (t) => ({ x: 0, y: -headH(t) * y }),
  pair: pair === undefined ? undefined : (s) => s.head.w * pair,
});
const HUMAN: PartDef[] = [
  { id: "root", parent: null, anchor: [0.5, 1], size: (t) => ({ w: shoulders(t), h: H(t) }), rest: () => ({ x: 0, y: 0 }) },
  leg(-1), leg(1), foot(-1), foot(1),
  { id: "torso", parent: "root", anchor: [0.5, 1], z: 5, size: (t) => ({ w: shoulders(t), h: H(t) * 0.345 }), rest: (t) => ({ x: 0, y: -H(t) * 0.455 }) },
  { id: "neck", parent: "torso", anchor: [0.5, 1], z: 4, size: (t) => ({ w: headW(t) * 0.5, h: H(t) * 0.07 }), rest: (_t, s) => ({ x: 0, y: -s.torso.h + 0.03 }) },
  { id: "shirt", parent: "torso", anchor: [0.5, 0], z: 6, size: (t) => ({ w: shoulders(t) * 0.36, h: H(t) * 0.15 }), rest: (_t, s) => ({ x: 0, y: -s.torso.h + 0.005 }) },
  { id: "tie", parent: "torso", anchor: [0.5, 0], z: 7, size: (t) => ({ w: 0.055, h: H(t) * 0.135 }), rest: (_t, s) => ({ x: 0, y: -s.torso.h + 0.02 }) },
  ...arm(-1), ...arm(1),
  { id: "head", parent: "torso", anchor: [0.5, 1], z: 12, size: (t) => ({ w: headW(t), h: headH(t) }), rest: (t, s) => ({ x: 0, y: -s.torso.h - H(t) * 0.028 }) },
  { id: "hair", parent: "head", anchor: [0.5, 0], z: 13, turn: -0.06, size: (t) => ({ w: headW(t) * 1.08, h: headH(t) * 0.35 }), rest: (t) => ({ x: 0, y: -headH(t) * 1.06 }) },
  face("brows", 0.63, 0.25, 0.04, 0.3, 0.215),
  face("eyes", 0.54, 0.19, 0.075, 0.3, 0.215),
  face("nose", 0.38, 0.13, 0.17, 0.46),
  face("mouth", 0.2, 0.34, 0.045, 0.3),
];

export const RIGS: Record<string, PartDef[]> = { blob: BLOB, human: HUMAN };
export const rigOf = (rig: string) => RIGS[rig] ?? BLOB;
export const partIds = (rig: string) => rigOf(rig).map((p) => p.id);

// The closed vocabulary of animatable properties.
// x, y: offset from rest, in multiples of the part's OWN size (normalized).
// rot: degrees. sx, sy: scale multipliers. o: opacity.
// turn: -1..1, a head turn; face features slide across to suggest the angle.
export const PROPS = ["x", "y", "rot", "sx", "sy", "o", "turn"] as const;
export type Prop = (typeof PROPS)[number];
export const PROP_REST: Record<Prop, number> = { x: 0, y: 0, rot: 0, sx: 1, sy: 1, o: 1, turn: 0 };
