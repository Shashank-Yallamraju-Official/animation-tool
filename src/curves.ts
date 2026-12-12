// Artwork as mathematics. Every shape is a named closed curve with a few
// numeric parameters; every motion cadence is a named wave. Both are closed
// vocabularies, so files can be validated and typos get a suggestion.

export type Pt = [number, number];
type CurveDef = { params: Record<string, number>; ints?: string[]; pts: (p: Record<string, number>) => Pt[] };

const N = 120;
const TAU = Math.PI * 2;
const sgnPow = (v: number, e: number) => Math.sign(v) * Math.pow(Math.abs(v), e);
const sweep = (f: (t: number) => Pt, turns = 1, n = N): Pt[] =>
  Array.from({ length: n }, (_, i) => f((i / n) * TAU * turns));
const polar = (r: (t: number) => number, turns = 1) =>
  sweep((t) => {
    const v = r(t);
    const k = Number.isFinite(v) ? Math.min(v, 50) : 50;
    return [k * Math.cos(t), k * Math.sin(t)];
  }, turns);

export const CURVES: Record<string, CurveDef> = {
  // Lamé curve: |x|^n + |y|^n = 1.  n=2 circle, n>2 squircle, n=1 diamond, n<1 star.
  superellipse: { params: { n: 2 }, pts: (p) => sweep((t) => [sgnPow(Math.cos(t), 2 / p.n), sgnPow(Math.sin(t), 2 / p.n)]) },
  // Tapered superellipse: a Lamé curve whose width grows or shrinks with height.
  // High n gives a trapezoid, n near 2 an egg. taper > 0 is wider at the top.
  tapered: {
    params: { n: 4, taper: 0.2 },
    pts: (p) => sweep((t) => [sgnPow(Math.cos(t), 2 / p.n) * (1 + p.taper * sgnPow(Math.sin(t), 2 / p.n)), sgnPow(Math.sin(t), 2 / p.n)]),
  },
  // Gielis superformula: r = (|cos(mθ/4)|^n2 + |sin(mθ/4)|^n3)^(-1/n1).  m = number of lobes.
  superformula: {
    params: { m: 4, n1: 2, n2: 2, n3: 2 },
    ints: ["m"],
    pts: (p) =>
      polar((t) => Math.pow(Math.pow(Math.abs(Math.cos((p.m * t) / 4)), p.n2) + Math.pow(Math.abs(Math.sin((p.m * t) / 4)), p.n3), -1 / p.n1)),
  },
  // Harmonic blob: r = 1 + Σ (amp/j)·cos(j·k·θ + j·twist).  A truncated Fourier series.
  harmonic: {
    params: { k: 3, amp: 0.15, terms: 3, twist: 0 },
    ints: ["k", "terms"],
    pts: (p) =>
      polar((t) => {
        let r = 1;
        for (let j = 1; j <= p.terms; j++) r += (p.amp / j) * Math.cos(j * p.k * t + j * p.twist);
        return Math.max(0.05, r);
      }),
  },
  // Rose: r = cos(kθ).  k odd gives k petals, k even gives 2k.
  rose: { params: { k: 3 }, ints: ["k"], pts: (p) => polar((t) => Math.cos(p.k * t)) },
  // Epicycloid: a circle rolling outside another.  k cusps: 1 cardioid, 2 nephroid.
  epicycloid: {
    params: { k: 3 },
    ints: ["k"],
    pts: (p) => sweep((t) => [(p.k + 1) * Math.cos(t) - Math.cos((p.k + 1) * t), (p.k + 1) * Math.sin(t) - Math.sin((p.k + 1) * t)]),
  },
  // Hypocycloid: a circle rolling inside another.  k cusps: 3 deltoid, 4 astroid.
  hypocycloid: {
    params: { k: 3 },
    ints: ["k"],
    pts: (p) => sweep((t) => [(p.k - 1) * Math.cos(t) + Math.cos((p.k - 1) * t), (p.k - 1) * Math.sin(t) - Math.sin((p.k - 1) * t)]),
  },
  // Lissajous: x = sin(a·t + δ), y = sin(b·t).
  lissajous: {
    params: { a: 1, b: 2, delta: 0.5 },
    ints: ["a", "b"],
    pts: (p) => sweep((t) => [Math.sin(p.a * t + p.delta * Math.PI), Math.sin(p.b * t)], 1, 240),
  },
  // Regular polygon.
  polygon: { params: { sides: 5 }, ints: ["sides"], pts: (p) => sweep((t) => [Math.cos(t), Math.sin(t)], 1, Math.max(3, p.sides)) },
};

/** Points of a curve, rotated, then fitted to the unit box [-0.5, 0.5]². */
const cache = new Map<string, Pt[]>();
export function unitShape(curve: string, params: Record<string, number>, rotateDeg: number): Pt[] {
  const def = CURVES[curve] ?? CURVES.superellipse;
  const p: Record<string, number> = { ...def.params };
  for (const k of Object.keys(def.params)) if (params[k] !== undefined) p[k] = def.ints?.includes(k) ? Math.round(params[k]) : params[k];
  const key = curve + JSON.stringify(p) + rotateDeg.toFixed(1);
  const hit = cache.get(key);
  if (hit) return hit;
  // Curves are y-up; the canvas is y-down. Rotate so 0° keeps the curve's own "up" pointing up.
  const a = (rotateDeg * Math.PI) / 180;
  const raw = def.pts(p).map(([x, y]): Pt => [x * Math.cos(a) + y * Math.sin(a), -(y * Math.cos(a) - x * Math.sin(a))]);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of raw) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const out = raw.map(([x, y]): Pt => [(x - x0) / (x1 - x0 || 1) - 0.5, (y - y0) / (y1 - y0 || 1) - 0.5]);
  if (cache.size > 4000) cache.clear();
  cache.set(key, out);
  return out;
}

// ---- cadences: named waves for motion ------------------------------------------
// u = cycles·t + phase, with t running 0..1 over the clip. Whole-number cycles loop cleanly.
export const WAVES: Record<string, (u: number, t: number, decay: number) => number> = {
  sine: (u) => Math.sin(TAU * u),
  triangle: (u) => (2 / Math.PI) * Math.asin(Math.sin(TAU * u)),
  square: (u) => Math.sign(Math.sin(TAU * u)),
  saw: (u) => 2 * (u - Math.floor(u)) - 1,
  bounce: (u) => Math.abs(Math.sin(Math.PI * u)), // 0..1, one arc per cycle
  hop: (u) => Math.max(0, Math.sin(TAU * u)), // up for half a cycle, grounded for the other half
  spring: (u, t, decay) => Math.exp(-decay * t) * Math.sin(TAU * u), // a damped oscillation
};
