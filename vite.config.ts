import { defineConfig, type Plugin } from "vite";
import { DATA_DIR, loadData, removeCharacter, template, writeCharacter, writeExport } from "./tools/load";

const VID = "virtual:toon-data";
const RID = "\0" + VID;

// Serves data/ as one module, pushes changes to the open page without a reload
// (so playback position survives an edit), and lets the page write characters back.
function toon(): Plugin {
  return {
    name: "toon",
    resolveId: (id) => (id === VID ? RID : undefined),
    load: (id) => (id === RID ? `export default ${JSON.stringify({ ...loadData(), dev: true })}` : undefined),
    configureServer(server) {
      server.watcher.add(DATA_DIR);
      let timer: NodeJS.Timeout;
      server.watcher.on("all", (_event, file) => {
        if (!file.startsWith(DATA_DIR)) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          const mod = server.moduleGraph.getModuleById(RID);
          if (mod) server.moduleGraph.invalidateModule(mod);
          const data = { ...loadData(), dev: true };
          for (const e of data.errors) server.config.logger.error(`\x1b[31m${e}\x1b[0m`);
          server.ws.send({ type: "custom", event: "toon:data", data });
        }, 30);
      });

      server.middlewares.use("/__toon/character", (req, res) => {
        let body = "";
        req.on("data", (c) => (body += c));
        req.on("end", () => {
          try {
            const input = JSON.parse(body || "{}");
            if (req.method === "DELETE") removeCharacter(input.name);
            else if (req.method === "POST") writeCharacter(input);
            else throw new Error("unsupported method");
            res.end("ok");
          } catch (e) {
            res.statusCode = 400;
            res.end((e as Error).message);
          }
        });
      });

      // The page records a scene and posts the clip here; it lands in out/.
      server.middlewares.use("/__toon/export", (req, res) => {
        const chunks: Buffer[] = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
          try {
            const name = new URL(req.url ?? "", "http://x").searchParams.get("name");
            const path = writeExport(name, Buffer.concat(chunks));
            server.config.logger.info(`wrote ${path}`);
            res.end(path);
          } catch (e) {
            res.statusCode = 400;
            res.end((e as Error).message);
          }
        });
      });

      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "").split("?")[0];
        if (url !== "/" && url !== "/index.html") return next();
        const page =
          `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
          `<style>body{margin:0}[hidden]{display:none!important}</style></head><body>` +
          template().replace("<script>/*BUNDLE*/</script>", `<script type="module" src="/src/main.ts"></script>`) +
          `</body></html>`;
        server
          .transformIndexHtml("/", page)
          .then((html) => {
            res.setHeader("content-type", "text/html");
            res.end(html);
          })
          .catch(next);
      });
    },
  };
}

export default defineConfig({ plugins: [toon()], server: { port: 5199 }, appType: "custom" });
