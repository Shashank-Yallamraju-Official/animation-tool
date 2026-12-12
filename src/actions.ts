import { PART_IDS, PROPS } from "./rig";

export type EaseName = "linear" | "inOut" | "outBack";
// A track is values evenly spaced over the clip, or explicit [time 0..1, value] pairs.
export type Track = number[] | [number, number][];
export type Action = {
  id: string;
  duration: number; // seconds at energy 0.5
  ease?: EaseName; // overrides the skin's default
  tracks: Record<string, Track>; // "part.prop"
};

// Authored once, on the rig. Plays on every character and every skin.
export const ACTIONS: Action[] = [
  {
    id: "idle",
    duration: 2.6,
    tracks: {
      "body.sy": [1, 1.035, 1],
      "body.sx": [1, 0.985, 1],
      "handL.y": [0, 0.12, 0],
      "handR.y": [0, 0.12, 0],
      "head.rot": [0, 1.5, 0, -1.5, 0],
    },
  },
  {
    id: "speak",
    duration: 1.6,
    tracks: {
      "head.rot": [0, -5, 2, -3, 0],
      "head.y": [0, -0.04, 0, -0.03, 0],
      "body.rot": [0, 2, 0, 1, 0],
      "handR.y": [0, -1.6, -1.1, -1.5, 0],
      "handR.x": [0, 0.5, 0.9, 0.4, 0],
      "handL.y": [0, -0.2, 0, -0.2, 0],
    },
  },
  {
    id: "move",
    duration: 0.9,
    ease: "inOut",
    tracks: {
      "root.y": [0, -0.03, 0, -0.03, 0],
      "body.rot": [5, 6, 5, 6, 5],
      "body.sy": [1, 1.03, 1, 1.03, 1],
      "footL.x": [-0.7, 0.7, -0.7],
      "footL.y": [0, -1.1, 0, 0, 0],
      "footR.x": [0.7, -0.7, 0.7],
      "footR.y": [0, 0, 0, -1.1, 0],
      "handL.x": [0.8, -0.8, 0.8],
      "handR.x": [-0.8, 0.8, -0.8],
    },
  },
  {
    id: "react",
    duration: 1.8,
    ease: "outBack",
    tracks: {
      "root.y": [[0, 0], [0.1, 0], [0.22, -0.16], [0.4, 0], [1, 0]],
      "body.sy": [[0, 1], [0.1, 0.88], [0.22, 1.14], [0.4, 0.95], [0.52, 1], [1, 1]],
      "body.sx": [[0, 1], [0.1, 1.1], [0.22, 0.92], [0.4, 1.04], [0.52, 1], [1, 1]],
      "eyes.sy": [[0, 1], [0.1, 1], [0.2, 1.9], [0.62, 1.9], [0.75, 1], [1, 1]],
      "eyes.sx": [[0, 1], [0.1, 1], [0.2, 1.5], [0.62, 1.5], [0.75, 1], [1, 1]],
      "handL.y": [[0, 0], [0.1, 0], [0.22, -1.8], [0.62, -1.5], [0.8, 0], [1, 0]],
      "handR.y": [[0, 0], [0.1, 0], [0.22, -1.8], [0.62, -1.5], [0.8, 0], [1, 0]],
      "handL.x": [[0, 0], [0.22, -0.5], [0.62, -0.4], [0.8, 0], [1, 0]],
      "handR.x": [[0, 0], [0.22, 0.5], [0.62, 0.4], [0.8, 0], [1, 0]],
      "head.y": [[0, 0], [0.1, 0.03], [0.22, -0.06], [0.45, 0], [1, 0]],
    },
  },
];

// Errors that teach: unknown names fail loudly, with a suggestion.
function nearest(word: string, options: readonly string[]): string {
  const dist = (a: string, b: string) => {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  };
  return [...options].sort((x, y) => dist(word, x) - dist(word, y))[0];
}

export function validateActions(actions: Action[]): string[] {
  const errors: string[] = [];
  for (const a of actions) {
    for (const key of Object.keys(a.tracks)) {
      const [part, prop, extra] = key.split(".");
      if (!PART_IDS.includes(part))
        errors.push(`${a.id}: unknown part "${part}" in "${key}". Did you mean "${nearest(part, PART_IDS)}"?`);
      else if (extra !== undefined || !(PROPS as readonly string[]).includes(prop))
        errors.push(`${a.id}: unknown property "${prop}" in "${key}". Did you mean "${nearest(prop ?? "", PROPS)}"?`);
    }
  }
  return errors;
}
