import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build as esbuild } from "esbuild";
import { DATA_DIR, ROOT, loadData, template, writeCharacter } from "./load";

const [cmd = "dev", ...args] = process.argv.slice(2);
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;

function check() {
  const data = loadData();
  for (const e of data.errors) console.error(red(e));
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
  console.log(
    `${data.errors.length ? red(n(data.errors.length, "error")) : "ok"}  ` +
      dim(`${n(data.actions.length, "action")}, ${n(data.skins.length, "skin")}, ${n(data.characters.length, "pinned character")}, ${n(data.scenes.length, "scene")}`),
  );
  return data;
}

async function main() {
  if (cmd === "dev") {
    const { createServer } = await import("vite");
    const server = await createServer({ root: ROOT, configFile: join(ROOT, "vite.config.ts"), server: { open: args.includes("--open") } });
    await server.listen();
    check();
    server.printUrls();
  } else if (cmd === "check") {
    if (check().errors.length) process.exit(1);
  } else if (cmd === "build") {
    const data = check();
    if (data.errors.length) process.exit(1);
    const out = await esbuild({
      entryPoints: [join(ROOT, "src/main.ts")],
      bundle: true,
      format: "iife",
      minify: true,
      write: false,
      target: "es2020",
      define: { "import.meta.hot": "undefined" },
      plugins: [
        {
          name: "toon-data",
          setup(b) {
            b.onResolve({ filter: /^virtual:toon-data$/ }, (a) => ({ path: a.path, namespace: "toon" }));
            b.onLoad({ filter: /.*/, namespace: "toon" }, () => ({
              contents: `export default ${JSON.stringify({ ...data, dev: false })}`,
              loader: "js",
            }));
          },
        },
      ],
    });
    const js = out.outputFiles[0].text.replace(/<\/script/g, "<\\/script");
    mkdirSync(join(ROOT, "dist"), { recursive: true });
    writeFileSync(join(ROOT, "dist/toon-bench.html"), template().replace("/*BUNDLE*/", () => js));
    console.log("wrote dist/toon-bench.html");
  } else if (cmd === "new") {
    const [kind, name, seed] = args;
    if (kind === "character" && name) {
      console.log("wrote " + writeCharacter({ name, seed: seed ? Number(seed) : 1000 + Math.floor(Math.random() * 9000) }));
    } else if (kind === "action" && /^[\w-]+\/[\w-]+$/.test(name ?? "")) {
      const path = join(DATA_DIR, "actions", `${name}.yaml`);
      if (existsSync(path)) throw new Error(`data/actions/${name}.yaml already exists`);
      mkdirSync(join(path, ".."), { recursive: true });
      writeFileSync(path, `duration: 1\ntracks:\n  head.rot: { fn: sine, amp: 4 }\n`);
      console.log(`wrote data/actions/${name}.yaml`);
    } else {
      console.error("usage: toon new character <name> [seed]\n       toon new action <rig>/<name>");
      process.exit(1);
    }
  } else {
    console.log(
      [
        "toon [dev] [--open]             run the grid with hot reload",
        "toon check                      validate everything in data/",
        "toon build                      write the single-page grid to dist/",
        "toon new character <name> [seed]",
        "toon new action <rig>/<name>",
      ].join("\n"),
    );
    if (cmd !== "help") process.exit(1);
  }
}

main().catch((e) => {
  console.error(red(e.message));
  process.exit(1);
});
