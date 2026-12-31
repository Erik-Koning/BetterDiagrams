/**
 * build-mcpb.mjs — better-diagrams.mcpb, for Claude Desktop: the server, the
 * editor and the chat's page in one file, installed by opening it. `npm run
 * build:mcpb`, after `npm run build` and `npm run build:app`; `--unpacked`
 * leaves the folder beside it, to run as it is. What it packed is started
 * once, on an empty folder, before the file is written.
 *
 * The bundle is a ZIP with a manifest.json (MCPB 0.3). Node comes with Claude
 * Desktop, so nothing in it is for one system only.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { constants, deflateRawSync } from "node:zlib";
import { build } from "vite";
import { zipBytes } from "../packages/better-diagrams/src/react/zip.ts";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const PACKAGE = at("../packages/better-diagrams/");
const OUT = join(PACKAGE, "better-diagrams.mcpb");
const pkg = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));

if (!existsSync(join(PACKAGE, "app/chat.html")) || !existsSync(join(PACKAGE, "dist/agent.js"))) {
  console.error("Build the package and its editor first: npm run build && npm run build:app.");
  process.exit(1);
}

const result = await build({
  root: at("."),
  configFile: at("vite.config.js"),
  logLevel: "error",
  define: { __BD_VERSION__: JSON.stringify(pkg.version), "process.env.NODE_ENV": '"production"' },
  ssr: { noExternal: true, target: "node" },
  build: { write: false, copyPublicDir: false, minify: true, ssr: at("src/desktop.js"), target: "node20", rolldownOptions: { output: { codeSplitting: false, entryFileNames: "index.mjs" } } },
});
const server = (Array.isArray(result) ? result[0] : result).output.filter((o) => o.type === "chunk");
if (server.length !== 1) throw new Error(`build-mcpb: one file was wanted, not ${server.map((o) => o.fileName).join(", ")}`);

/** What the person reads before they install it: the tools, as the server itself lists them for a chat that shows pages. */
const { folderServer } = await import(pathToFileURL(join(PACKAGE, "dist/agent.js")).href);
const documents = await import(pathToFileURL(join(PACKAGE, "app/host/documents.js")).href);
const asked = folderServer({ root: PACKAGE, home: PACKAGE, documents, version: pkg.version, appDir: join(PACKAGE, "app"), browse: async () => false });
const pages = { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } };
await asked.handle({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: pages } });
const listed = await asked.handle({ jsonrpc: "2.0", id: 2, method: "tools/list" });
const tools = listed.result.tools.filter((tool) => tool._meta?.ui?.visibility?.includes("model") ?? true).map(({ name, title }) => ({ name, description: title }));

const manifest = {
  manifest_version: "0.3",
  name: "better-diagrams",
  display_name: "Better Diagrams",
  version: pkg.version,
  description: "Draw, show and edit architecture, process and sequence diagrams with Claude.",
  long_description:
    "Ask for a diagram and Claude draws it, checks it and shows it in the chat, where you can search it, open its levels and follow its lines. Edit opens the full editor in your browser, on the same file.\n\nDiagrams are files in the folder you choose. The extension sends nothing anywhere itself: Claude has what it reads, and what it shows you in the chat.\n\nTo look at its own drawing, Claude needs a Chromium browser on the computer (Chrome, Edge, Chromium or Brave).",
  author: { name: pkg.author },
  repository: { type: "git", url: pkg.repository.url.replace(/^git\+/, "") },
  homepage: pkg.homepage,
  support: pkg.bugs.url,
  license: pkg.license,
  keywords: ["diagram", "architecture", "sequence", "bpmn", "c4", "uml"],
  icon: "icon.png",
  server: { type: "node", entry_point: "server/index.mjs", mcp_config: { command: "node", args: ["${__dirname}/server/index.mjs", "${user_config.folder}"], env: {} } },
  tools,
  compatibility: { platforms: ["darwin", "win32", "linux"], runtimes: { node: ">=20" } },
  user_config: {
    folder: { type: "directory", title: "Diagrams folder", description: "Where diagrams are kept. It is made if it isn't there.", default: "${HOME}/Diagrams", required: true },
  },
};

const files = new Map([
  ["manifest.json", Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)],
  ["icon.png", readFileSync(at("../plugins/better-diagrams/.claude-plugin/icon.png"))],
  ["LICENSE", readFileSync(at("../LICENSE"))],
  ["server/index.mjs", Buffer.from(server[0].code)],
]);
const app = join(PACKAGE, "app");
for (const entry of readdirSync(app, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  files.set(`app/${relative(app, path).split(sep).join("/")}`, readFileSync(path));
}

const unpack = (folder) => {
  for (const [name, data] of files) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), data);
  }
};

// Started as Claude Desktop starts it, with nothing beside it to lean on.
const trial = mkdtempSync(join(tmpdir(), "bd-mcpb-"));
try {
  unpack(join(trial, "ext"));
  const args = manifest.server.mcp_config.args.map((arg) => arg.replace("${__dirname}", join(trial, "ext")).replace("${user_config.folder}", join(trial, "Diagrams")));
  const messages = [
    { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: pages } },
    { id: 2, method: "tools/list" },
    { id: 3, method: "tools/call", params: { name: "write_better_diagram", arguments: { file: "a.json", diagram: JSON.stringify({ version: 1, nodes: [{ id: "a", label: "A", kind: "service" }], edges: [] }) } } },
    { id: 4, method: "tools/call", params: { name: "show_better_diagram", arguments: { file: "a.json" } } },
    { id: 5, method: "resources/read", params: { uri: "ui://better-diagrams/diagram.html" } },
  ];
  const ran = spawnSync(process.execPath, args, { encoding: "utf8", maxBuffer: 2 ** 26, timeout: 30_000, env: { ...process.env, BD_HOME: join(trial, "home") }, input: messages.map((m) => `${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`).join("") });
  const said = Object.fromEntries(ran.stdout.split("\n").filter(Boolean).map((line) => JSON.parse(line)).map((m) => [m.id, m.result]));
  const wrong =
    ran.status !== 0 || said[1]?.serverInfo?.version !== pkg.version
      ? "it doesn't start"
      : !tools.every(({ name }) => said[2]?.tools?.some((tool) => tool.name === name))
        ? "it hasn't the tools its manifest names"
        : said[3]?.isError !== false || said[4]?.isError !== false || !said[4]._meta
          ? "it can't write a diagram and show it"
          : !said[5]?.contents?.[0]?.text.startsWith("<!DOCTYPE html>")
            ? "it hasn't its page"
            : "";
  if (wrong) throw new Error(`build-mcpb: ${wrong} (exit ${ran.status ?? ran.signal})\n${ran.stderr.slice(-2000)}${ran.stdout.split("\n").map((line) => line.slice(0, 300)).join("\n")}`);
} finally {
  rmSync(trial, { recursive: true, force: true });
}

const archive = zipBytes(
  [...files].map(([name, data]) => ({ name, data })),
  (data) => deflateRawSync(data, { level: constants.Z_BEST_COMPRESSION }),
);
writeFileSync(OUT, archive);
if (process.argv.includes("--unpacked")) {
  const folder = `${OUT.slice(0, -".mcpb".length)}.mcpb-unpacked`;
  rmSync(folder, { recursive: true, force: true });
  unpack(folder);
}
console.log(`better-diagrams.mcpb: ${files.size} files, ${Math.round(archive.length / 1024)} kB, ${tools.length} tools`);
