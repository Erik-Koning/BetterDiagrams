/**
 * The built editor `better-diagrams` serves must ship with the package: it is
 * built from the example app, outside this package, so `npm run build` here
 * doesn't make it. The release workflow builds it (`build:app`) before it
 * publishes, as `npm run release:dry` at the repo root does; a publish
 * without it would ship a command with no editor. With it comes app/host/, the
 * app's own reading of a document, which `render` and `mcp` share with it, and
 * app/chat.html, the page `mcp` shows a diagram in where a chat shows pages.
 */
import { existsSync } from "node:fs";

if (["index.html", "chat.html", "host/documents.js"].some((file) => !existsSync(new URL(`../app/${file}`, import.meta.url)))) {
  console.error("app/ is missing or incomplete — run `npm run build:app` at the repo root first (`npm run release:dry` there does both).");
  process.exit(1);
}
