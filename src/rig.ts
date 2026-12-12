// The rig: one registry, declared once. Everything else (validation, posing,
// draw order, skins) is derived from this list. Adding a detail = one entry.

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
  parent: string | null;
  /** Size in character units (1 unit = a nominal body height). */
  size: (t: Traits) => Size;
  /** Where the pivot sits inside the part's box: [0..1 across, 0..1 down]. Skins may override. */
  anchor: [number, number];
  /** Rest position of the pivot, relative to the parent's pivot, in units. */
  rest: (t: Traits, sizes: Record<string, Size>) => Vec;
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// Draw order is list order. Pivots: root = ground point, body/feet = bottom
// centre, head = neck, eyes/hands = centre.
export const RIG: PartDef[] = [
  {
    id: "root",
    anchor: [0.5, 1],
    parent: null,
    size: (t) => ({ w: 1, h: lerp(0.7, 1.15, t.height) + 2 * lerp(0.26, 0.4, t.head) }),
    rest: () => ({ x: 0, y: 0 }),
  },
  {
    id: "footL",
    anchor: [0.5, 1],
    parent: "root",
    size: (t) => ({ w: lerp(0.2, 0.3, t.weight), h: 0.13 }),
    rest: (_t, s) => ({ x: -s.body.w * 0.27, y: 0 }),
  },
  {
    id: "footR",
    anchor: [0.5, 1],
    parent: "root",
    size: (t) => ({ w: lerp(0.2, 0.3, t.weight), h: 0.13 }),
    rest: (_t, s) => ({ x: s.body.w * 0.27, y: 0 }),
  },
  {
    id: "body",
    anchor: [0.5, 1],
    parent: "root",
    size: (t) => ({ w: lerp(0.5, 0.95, t.weight), h: lerp(0.7, 1.15, t.height) }),
    rest: () => ({ x: 0, y: -0.07 }),
  },
  {
    id: "head",
    anchor: [0.5, 1],
    parent: "body",
    size: (t) => {
      const d = 2 * lerp(0.26, 0.4, t.head);
      return { w: d, h: d };
    },
    rest: (_t, s) => ({ x: 0, y: -s.body.h + 0.06 }),
  },
  {
    id: "eyes",
    anchor: [0.5, 0.5],
    parent: "head",
    size: (_t) => ({ w: 0.07, h: 0.07 }),
    rest: (_t, s) => ({ x: 0, y: -s.head.h * 0.52 }),
  },
  {
    id: "handL",
    anchor: [0.5, 0.5],
    parent: "body",
    size: (t) => {
      const d = lerp(0.17, 0.24, t.weight);
      return { w: d, h: d };
    },
    rest: (_t, s) => ({ x: -(s.body.w / 2 + 0.1), y: -s.body.h * 0.48 }),
  },
  {
    id: "handR",
    anchor: [0.5, 0.5],
    parent: "body",
    size: (t) => {
      const d = lerp(0.17, 0.24, t.weight);
      return { w: d, h: d };
    },
    rest: (_t, s) => ({ x: s.body.w / 2 + 0.1, y: -s.body.h * 0.48 }),
  },
];

export const PART_IDS = RIG.map((p) => p.id);

// The closed vocabulary of animatable properties.
// x, y: offset from rest, in multiples of the part's OWN size (normalized).
// rot: degrees. sx, sy: scale multipliers. o: opacity.
export const PROPS = ["x", "y", "rot", "sx", "sy", "o"] as const;
export type Prop = (typeof PROPS)[number];
export const PROP_REST: Record<Prop, number> = { x: 0, y: 0, rot: 0, sx: 1, sy: 1, o: 1 };
