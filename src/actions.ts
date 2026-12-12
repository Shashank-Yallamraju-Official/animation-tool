export type EaseName = "linear" | "inOut" | "outBack";

/** A cadence: value = rest + bias + amp · wave(cycles·t + phase). */
export type Wave = { fn: string; amp: number; cycles: number; phase: number; bias: number; decay: number };
// A track is keyframes (values spaced evenly, or [time 0..1, value] pairs) or a wave.
export type Track = number[] | [number, number][] | Wave;
export type Action = {
  id: string;
  rig: string; // which body plan this clip is authored for
  duration: number; // seconds at energy 0.5
  ease?: EaseName; // for keyframed tracks; overrides the skin's default
  tracks: Record<string, Track>; // "part.prop"
  /** Per part: which named artwork variant shows from each time on. */
  swaps: Record<string, [number, string][]>;
};

// Unknown names fail loudly, with a suggestion.
export function nearest(word: string, options: readonly string[]): string {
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
