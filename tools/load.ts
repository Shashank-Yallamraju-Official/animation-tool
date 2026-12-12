// Node side: read data/ from disk, and write characters back to it.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { assemble, type Source, type ToonData } from "../src/data";
import { TRAIT_KEYS } from "../src/rig";

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DATA_DIR = join(ROOT, "data");

function readDir(kind: string): Source[] {
  const dir = join(DATA_DIR, kind);
  if (!existsSync(dir)) return [];
  // One level of folders is allowed: actions are grouped by rig.
  const files = readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? readdirSync(join(dir, e.name)).map((f) => join(e.name, f)) : [e.name],
  );
  return files
    .filter((f) => /\.ya?ml$/.test(f))
    .sort()
    .map((f) => {
      const file = relative(ROOT, join(dir, f)).replace(/\\/g, "/");
      const text = readFileSync(join(dir, f), "utf8");
      try {
        return { file, text, value: parse(text) };
      } catch (e) {
        return { file, text, value: null, parseError: (e as Error).message.split("\n")[0] };
      }
    });
}

export function loadData(): Omit<ToonData, "dev"> {
  return assemble({ actions: readDir("actions"), skins: readDir("skins"), characters: readDir("characters"), scenes: readDir("scenes") });
}

const safeName = (name: unknown) => (typeof name === "string" && /^[\w-]{1,40}$/.test(name) ? name : null);

export function writeCharacter(input: { name?: unknown; seed?: unknown; overrides?: unknown }): string {
  const name = safeName(input.name);
  if (!name || typeof input.seed !== "number") throw new Error("a character needs a name and a numeric seed");
  let out = `seed: ${input.seed}\n`;
  const o = (input.overrides ?? {}) as Record<string, unknown>;
  const lines = TRAIT_KEYS.filter((k) => typeof o[k] === "number").map((k) => `  ${k}: ${(o[k] as number).toFixed(2)}`);
  if (lines.length) out += `overrides:\n${lines.join("\n")}\n`;
  const dir = join(DATA_DIR, "characters");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${name}.yaml`);
  if (!existsSync(path) || readFileSync(path, "utf8") !== out) writeFileSync(path, out);
  return relative(ROOT, path);
}

export function removeCharacter(nameIn: unknown) {
  const name = safeName(nameIn);
  if (!name) throw new Error("bad character name");
  rmSync(join(DATA_DIR, "characters", `${name}.yaml`), { force: true });
}

/** The page template, shared by the dev server and the static build. */
export const template = () => readFileSync(join(ROOT, "index.template.html"), "utf8");

/** Save a recorded clip to out/<name>.webm. */
export function writeExport(nameIn: unknown, bytes: Buffer): string {
  const name = safeName(nameIn);
  if (!name) throw new Error("bad export name");
  mkdirSync(join(ROOT, "out"), { recursive: true });
  writeFileSync(join(ROOT, "out", `${name}.webm`), bytes);
  return `out/${name}.webm`;
}
