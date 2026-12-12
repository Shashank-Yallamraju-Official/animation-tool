import { TRAIT_KEYS, type Traits } from "./rig";

// A character is a seed plus optional overrides. The seed is its identity.
export type Character = { seed: number; overrides?: Partial<Traits> };

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function traitsOf(c: Character): Traits {
  const rnd = mulberry32(c.seed);
  const t = {} as Traits;
  // Push values away from the middle so characters read as distinct.
  for (const k of TRAIT_KEYS) {
    const r = rnd();
    t[k] = 0.5 + Math.sign(r - 0.5) * Math.pow(Math.abs(r - 0.5) * 2, 0.6) * 0.5;
  }
  return { ...t, ...c.overrides };
}

export const randomSeed = () => 1000 + Math.floor(Math.random() * 9000);
