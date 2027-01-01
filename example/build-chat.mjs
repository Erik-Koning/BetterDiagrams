/**
 * build-chat.mjs — src/chat.js as one HTML file that loads nothing, which is
 * all a chat's frame allows: packages/better-diagrams/app/chat.html. Run by
 * `npm run build:app`; the browser tests build it for themselves.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

/** Until the diagram is here: one line, in the reader's light or dark. */
const HEAD = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Better Diagrams</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; padding: 16px; font: 13px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
  p { margin: 0 0 10px; }
</style>
</head>
<body>
<p id="bd-wait" role="status">Drawing…</p>
`;

export async function chatPage() {
  const { version } = JSON.parse(readFileSync(at("../packages/better-diagrams/package.json"), "utf8"));
  const result = await build({
    root: at("."),
    configFile: at("vite.config.js"),
    logLevel: "error",
    define: { __BD_VERSION__: JSON.stringify(version), "process.env.NODE_ENV": '"production"' },
    build: {
      write: false,
      copyPublicDir: false,
      lib: { entry: at("src/chat.js"), formats: ["iife"], name: "BDChat" },
      rolldownOptions: { output: { codeSplitting: false } },
    },
  });
  const chunk = (Array.isArray(result) ? result[0] : result).output.find((o) => o.type === "chunk");
  // As scripts/build-explorer-runtime.mjs: nothing in it may end the element it is in.
  const code = chunk.code.trim().replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
  return `${HEAD}<script>\n${code}\n</script>\n</body>\n</html>\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const page = await chatPage();
  writeFileSync(at("../packages/better-diagrams/app/chat.html"), page);
  console.log(`app/chat.html: ${Math.round(page.length / 1024)} kB`);
}
