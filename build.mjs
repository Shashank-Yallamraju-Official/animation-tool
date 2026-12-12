import { buildSync } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "fs";
const js = buildSync({ entryPoints: ["src/main.ts"], bundle: true, format: "iife", minify: true, write: false, target: "es2020" }).outputFiles[0].text;
mkdirSync("dist", { recursive: true });
writeFileSync("dist/toon-bench.html", readFileSync("index.template.html", "utf8").replace("/*BUNDLE*/", () => js.replace(/<\/script/g, "<\\/script")));
