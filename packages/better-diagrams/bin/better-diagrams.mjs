#!/usr/bin/env node
/**
 * better-diagrams — the editor, for the diagrams a repo keeps beside its code.
 *
 *   better-diagrams                          # link this folder, open the editor
 *   better-diagrams docs/BetterDiagram.json  # open that file, live
 *   better-diagrams ../other-repo docs/arch  # link folders; files and folders mix
 *     --new        start a .json path that isn't there yet as an empty diagram
 *     --port <n>   the port to try first (default 5199; the next free one is taken)
 *     --no-open    don't open the browser
 *     --vscode     as a tab in VS Code, with its Better Diagrams extension, and
 *                  not in a browser: nothing is left running
 *   better-diagrams prompt                   # the format, for an agent to write one
 *   better-diagrams check docs/arch.json     # what the editor would drop or change in it
 *   better-diagrams render docs/arch.json    # the picture of it, docs/arch.png
 *   better-diagrams compare docs/arch.json   # its arrangements side by side, to pick one
 *   better-diagrams import notes.md          # an indented list as a mind map or a fishbone
 *   better-diagrams mcp docs                 # tools for an agent, on that folder's diagrams
 *
 * Those six are agent-commands.mjs. A folder of one of those names opens as ./check.
 *
 * Serves the built editor on 127.0.0.1 with the disk store behind it: files
 * open live — edits save back to them, formatted the way their repo formats
 * JSON, and edits made to them elsewhere reload in the editor. Save as…
 * writes a new file anywhere and keeps editing it there. Links and
 * scratch live in ~/.better-diagrams (BD_HOME moves them). No checkout of
 * Better Diagrams needed — `npx @mosphere/better-diagrams` runs it.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { COMMANDS, COMMAND_USAGE, runCommand } from "./agent-commands.mjs";
import { openLink, vscodeLink } from "./open-in-vscode.mjs";

/** What the command that opens the editor takes, beside `--port <n>`. */
const SWITCHES = ["new", "no-open", "vscode", "help", "version"];
const USAGE = ["usage: better-diagrams [file.json | folder]... [--new] [--port <n>] [--no-open] [--vscode] [--version]", ...COMMAND_USAGE.map((line) => `       ${line}`)].join("\n");

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  const unknown = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h") flags.help = true;
    else if (a === "-v") flags.version = true;
    else if (a === "--port") {
      // `--port` at the end, or before another flag, names no port: an error, not the default.
      const value = argv[i + 1];
      flags.port = value === undefined || value.startsWith("-") ? "" : argv[++i];
    } else if (a.startsWith("--port=")) flags.port = a.slice("--port=".length);
    else if (a.startsWith("--") && SWITCHES.includes(a.slice(2))) flags[a.slice(2)] = true;
    else if (a.startsWith("-") && a !== "-") unknown.push(a);
    else positional.push(a);
  }
  return { positional, flags, unknown };
}

if (COMMANDS.includes(process.argv[2])) process.exit(await runCommand(process.argv[2], process.argv.slice(3)));

// Before the build is looked for: help is there whether or not it is.
const { positional, flags, unknown } = parseArgs(process.argv.slice(2));
if (flags.help) {
  console.error(USAGE); // on stderr, like everything else this prints (scripts/smoke-cli.mjs reads it there)
  process.exit(0);
}
if (flags.version) {
  console.log(JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version);
  process.exit(0);
}
// A flag nobody knows is a slip, and not a reason to start the editor without it.
if (unknown.length) {
  console.error(`better-diagrams: no flag ${unknown.join(", ")}`);
  console.error(USAGE);
  process.exit(2);
}
const port = flags.port === undefined ? 5199 : flags.port === "" ? NaN : Number(flags.port);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(flags.port ? `better-diagrams: --port wants a port number, not ${flags.port}` : "better-diagrams: --port wants a port number");
  console.error(USAGE);
  process.exit(2);
}

if (flags.vscode) {
  const path = positional.length === 1 ? resolve(positional[0]) : "";
  if (!path.endsWith(".json") || !existsSync(path)) {
    console.error(`better-diagrams: --vscode opens one diagram file${path && !existsSync(path) ? `, and ${positional[0]} isn't there` : ""}`);
    process.exit(2);
  }
  const link = vscodeLink(path);
  if (link.error || !(await openLink(link.url))) {
    console.error(`better-diagrams: ${link.error ?? `couldn't open ${link.url}`}. Without --vscode it opens in a browser.`);
    process.exit(1);
  }
  console.error(`Opened ${positional[0]} in ${link.editor}. The first time, it asks whether Better Diagrams may open the link.`);
  process.exit(0);
}

const disk = await import(new URL("../dist/disk.js", import.meta.url).href).catch(() => null);
const appDir = fileURLToPath(new URL("../app/", import.meta.url));
if (!disk || !existsSync(join(appDir, "index.html"))) {
  console.error("better-diagrams: the package is not built — run `npm run build && npm run build:app` at the repo root first.");
  process.exit(2);
}

const folders = [];
const files = [];
for (const arg of positional.length ? positional : ["."]) {
  const path = resolve(arg);
  if (existsSync(path) && statSync(path).isDirectory()) {
    folders.push(path);
  } else if (existsSync(path)) {
    if (!path.endsWith(".json")) {
      console.error(`better-diagrams: ${arg} isn't a .json diagram or a folder`);
      process.exit(2);
    }
    files.push(path);
  } else if (flags.new && path.endsWith(".json") && existsSync(dirname(path))) {
    // A new diagram, titled after its file, written the way the repo formats JSON.
    const doc = { version: 1, meta: { title: basename(path, ".json") }, nodes: [], edges: [] };
    disk.writeFileAtomic(path, await disk.formatDiagram(path, doc));
    console.error(`better-diagrams: started ${arg}`);
    files.push(path);
  } else {
    console.error(`better-diagrams: ${arg} isn't there${path.endsWith(".json") ? " — add --new to start it as an empty diagram" : ""}`);
    process.exit(2);
  }
}

const home = resolve(process.env.BD_HOME ?? join(homedir(), ".better-diagrams"));
const quiet = { info: () => {}, warn: (message) => console.error(message.trim()) };
let running;
try {
  running = await disk.startStandalone({ appDir, home, linked: folders, port, logger: quiet });
} catch (error) {
  console.error(`better-diagrams: ${error.message}`);
  process.exit(1);
}

// Each file is linked the way Link a file on disk… links it: one in a linked
// folder opens from there, anything else is symlinked into ~/.better-diagrams.
let open = null;
for (const file of files) {
  const linked = running.store.linkFile(file);
  if (linked.error) {
    console.error(`better-diagrams: ${linked.error}`);
    continue;
  }
  open ??= linked.entry;
}
const url = open ? `${running.url}/?open=${encodeURIComponent(`${open.folder}/${open.file}`)}` : `${running.url}/`;

const shown = (path) => (path.startsWith(homedir()) ? `~${path.slice(homedir().length)}` : path);
// The link the browser is sent to, so --no-open (or a browser that never
// came up) leaves the one that opens the first file, not the front page.
console.error(`Better Diagrams on ${url}`);
for (const folder of folders) console.error(`  linked  ${shown(folder)}`);
for (const file of files) console.error(`  file    ${shown(file)}`);
console.error("  Ctrl+C to stop");

if (!flags["no-open"]) {
  void openLink(url).then((opened) => opened || console.error("  No browser opened — open the link above."));
}

const stop = () => {
  void running.close().then(() => process.exit(0));
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
