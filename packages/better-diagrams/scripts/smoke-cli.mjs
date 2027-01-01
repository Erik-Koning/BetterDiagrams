/**
 * The `better-diagrams` command as a person gets it: installed from the
 * packed tarball by npx, outside any checkout, run on a diagram with
 * --no-open, and answering at the link it prints — which has to be the link
 * that opens that diagram, not the editor's front page. Its links and scratch
 * go to a throwaway BD_HOME, never ~/.better-diagrams.
 *
 *   npm pack && node scripts/smoke-cli.mjs ./mosphere-better-diagrams-0.2.0.tgz
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

if (!process.argv[2]) {
  console.error("usage: node scripts/smoke-cli.mjs <the packed .tgz>");
  process.exit(2);
}
const tarball = resolve(process.argv[2]);
const root = mkdtempSync(join(tmpdir(), "bd-smoke-"));
const work = join(root, "repo");
mkdirSync(work);
const env = { ...process.env, BD_HOME: join(root, "home") };
const command = ["--yes", "--package", tarball, "better-diagrams"];

let server;
function fail(message, output = "") {
  console.error(`smoke-cli: ${message}${output ? `\n--- its output:\n${output}` : ""}`);
  stop();
  process.exit(1);
}
function stop() {
  // npx runs the command as a child of its own: the group goes together.
  if (server?.exitCode === null) {
    try {
      process.kill(-server.pid, "SIGTERM");
    } catch {}
  }
  rmSync(root, { recursive: true, force: true });
}

// 1. It installs, and it runs.
const help = spawnSync("npx", [...command, "--help"], { cwd: work, env, encoding: "utf8" });
if (help.status !== 0 || !help.stderr.includes("usage: better-diagrams")) {
  fail(`--help exited ${help.status}`, `${help.stdout}${help.stderr}`);
}

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const asked = spawnSync("npx", [...command, "--version"], { cwd: work, env, encoding: "utf8" });
if (asked.status !== 0 || asked.stdout.trim() !== version) fail("--version should say which it is, and open nothing", asked.stdout + asked.stderr);
const slip = spawnSync("npx", [...command, "--prot", "0"], { cwd: work, env, encoding: "utf8", timeout: 60_000 });
if (slip.status !== 2 || !slip.stderr.includes("no flag --prot")) fail("a flag nobody knows should stop it", slip.stdout + slip.stderr);

// 2. On a diagram, it prints the link that opens it.
writeFileSync(
  join(work, "smoke.json"),
  `${JSON.stringify({ version: 1, meta: { title: "Smoke" }, nodes: [{ id: "a", label: "Smoke", kind: "service", x: 0, y: 0 }], edges: [] }, null, 2)}\n`,
);
server = spawn("npx", [...command, "smoke.json", "--no-open", "--port", "0"], { cwd: work, env, detached: true });
let output = "";
const link = await new Promise((done) => {
  const timer = setTimeout(() => done(null), 120_000);
  const read = (chunk) => {
    output += chunk;
    // A whole address: up to the end of its line, never a chunk's half of one.
    const found = output.match(/(http:\/\/127\.0\.0\.1:\d+\S*)\s/);
    if (found) {
      clearTimeout(timer);
      done(found[1]);
    }
  };
  server.stdout.on("data", read);
  server.stderr.on("data", read);
  server.on("exit", () => done(null));
});
if (!link) fail("the command printed no address", output);
const open = new URL(link).searchParams.get("open");
if (!open) fail(`the command printed ${link}, which opens the editor's front page, not smoke.json`, output);

// 3. The link answers with the editor, and names a file the store lists.
const page = await fetch(link);
const html = await page.text();
if (page.status !== 200 || !html.includes('<div id="root">')) fail(`${link} answered ${page.status} without the editor`, output);
const listing = await (await fetch(new URL("/__templates", link))).json();
if (!listing.templates?.some((entry) => `${entry.folder}/${entry.file}` === open)) {
  fail(`?open=${open} names no file the editor lists`, output);
}

// The layout command, from the same tarball: a rough diagram, linted and fixed.
const rough = join(work, "rough.json");
writeFileSync(
  rough,
  JSON.stringify({
    version: 1,
    nodes: [
      { id: "a", label: "Alpha", kind: "service", x: 0, y: 0, w: 170, h: 76 },
      { id: "b", label: "Bravo", kind: "service", x: 30, y: 20, w: 170, h: 76 },
    ],
    edges: [{ id: "e", source: "a", target: "b", label: "" }],
  }),
);
const layout = (...args) =>
  spawnSync("npx", ["--yes", "--package", tarball, "bd-layout", ...args], { cwd: work, env, encoding: "utf8" });
const lint = layout("lint", rough, "--min-score", "100");
if (lint.status !== 1 || !lint.stdout.includes("box-overlap")) fail("bd-layout lint should find the overlap and exit 1", lint.stdout + lint.stderr);
const typo = layout("lint", rough, "--min-scroe", "100");
if (typo.status !== 2) fail("bd-layout should refuse a flag it doesn't know, not pass the gate", typo.stdout + typo.stderr);
const fix = layout("fix", rough, "--write");
if (fix.status !== 0) fail("bd-layout fix failed", fix.stdout + fix.stderr);
const directed = layout("place", rough, "--mode", "directed", "--priority", "balanced", "--out", "directed.json");
if (directed.status !== 0 || !directed.stderr.includes("directed flow")) fail("bd-layout place --mode directed failed", directed.stdout + directed.stderr);
const relint = layout("lint", rough);
if (relint.status !== 0 || relint.stdout.includes("box-overlap")) fail("bd-layout fix left the overlap", relint.stdout + relint.stderr);
// What it chose is in the document, and placing it again with no --mode keeps to it, as Tidy does.
const chosen = JSON.parse(readFileSync(join(work, "directed.json"), "utf8")).settings;
if (chosen?.arrange !== "directed" || chosen?.directed?.priority !== "balanced") fail("bd-layout place should record the mode and priority", JSON.stringify(chosen));
const again = layout("place", join(work, "directed.json"), "--out", "again.json");
if (again.status !== 0 || !again.stderr.includes("directed flow")) fail("bd-layout place should keep the document's own arrangement", again.stdout + again.stderr);
const untangle = layout("place", rough, "--mode", "untangle", "--out", "untangled.json");
if (untangle.status !== 0) fail("bd-layout place should know every arrange mode the editor does", untangle.stdout + untangle.stderr);
const mapped = layout("place", rough, "--mode", "context-map", "--hub", JSON.parse(readFileSync(rough, "utf8")).nodes[0].id, "--out", "mapped.json");
if (mapped.status !== 0 || !mapped.stderr.includes("context map")) fail("bd-layout place --mode context-map failed", mapped.stdout + mapped.stderr);
// A file whose reading drops something is not written over unless asked.
const marked = join(work, "marked.json");
writeFileSync(marked, JSON.stringify({ version: 1, nodes: [{ id: "a", label: "A", kind: "service", icon: "hsm-mark", x: 0, y: 0 }, { id: "b", label: "B", kind: "service", x: 30, y: 20 }], edges: [] }));
const withIcon = layout("fix", marked, "--write");
if (withIcon.status !== 0 || !readFileSync(marked, "utf8").includes("hsm-mark")) fail("bd-layout fix should keep an icon it doesn't know", withIcon.stdout + withIcon.stderr);
const lossy = join(work, "lossy.json");
writeFileSync(lossy, JSON.stringify({ version: 1, mystery: 1, nodes: [{ id: "a", label: "A", kind: "service", x: 0, y: 0, w: 170, h: 76 }], edges: [] }));
const refused = layout("fix", lossy, "--write");
if (refused.status !== 2 || !readFileSync(lossy, "utf8").includes("mystery")) fail("bd-layout fix --write should refuse to drop an unknown key", refused.stdout + refused.stderr);
const forced = layout("fix", lossy, "--write", "--force");
if (forced.status !== 0) fail("bd-layout fix --write --force should write", forced.stdout + forced.stderr);

// The state command repairs a cut-off file, says so, and leaves the box without a position for the
// layout command to place at the end of its row. (Polishing may even out the gaps along the row.)
const state = (...args) =>
  spawnSync("npx", ["--yes", "--package", tarball, "bd-state", ...args], { cwd: work, env, encoding: "utf8" });
const partly = join(work, "partly.json");
writeFileSync(
  partly,
  '{"version":1,"nodes":[{"id":"a","label":"A","kind":"service","x":0,"y":0},{"id":"b","label":"B","kind":"service","x":320,"y":0},' +
    '{"id":"new","label":"New","kind":"service"}],"edges":[{"id":"e","source":"a","target":"b"},{"id":"e2","source":"b","target":"new"},{"id":"e3","sou',
);
const spots = () => Object.fromEntries(JSON.parse(readFileSync(partly, "utf8")).nodes.map((n) => [n.id, [n.x, n.y]]));
const healed = state("fix", partly);
if (healed.status !== 0 || !healed.stdout.includes("ended before the diagram did")) fail("bd-state fix should heal a cut-off file and say it was cut off", healed.stdout + healed.stderr);
if (spots().new[0] !== undefined) fail("bd-state fix should leave a box without a position without one", JSON.stringify(spots()));
const settled = layout("fix", partly, "--write");
const { a, b, new: added } = spots();
if (settled.status !== 0 || `${a}` !== "0,0" || b[1] !== 0 || added[1] !== 0 || added[0] < b[0] + 170) fail("bd-layout fix should place the new box beside the one it is wired to, not move the others out of its way", `${JSON.stringify(spots())}\n${settled.stderr}`);

// `add` places the new box and moves nothing: not even two boxes that overlap, which `fix` would part.
const theirsStill = [{ id: "a", label: "A", kind: "service", x: 0, y: 0 }, { id: "b", label: "B", kind: "service", x: 30, y: 20 }];
writeFileSync(partly, JSON.stringify({ version: 1, nodes: [...theirsStill, { id: "new", label: "New", kind: "service" }], edges: [{ id: "e", source: "b", target: "new" }] }));
const joined = layout("add", partly, "--write");
if (joined.status !== 0 || `${spots().a}|${spots().b}` !== "0,0|30,20" || !(spots().new[0] >= 200)) fail("bd-layout add should place the new box and leave the others", `${JSON.stringify(spots())}\n${joined.stderr}`);
writeFileSync(partly, JSON.stringify({ version: 1, nodes: [{ id: "a", label: "A", kind: "service" }], edges: [] }));
if (layout("add", partly, "--write").status !== 2) fail("bd-layout add should say there's no arrangement to add to");

// A sound file with a kind and an icon of its own keeps both, and hears about them; the rest is still repaired.
const theirs = join(work, "theirs.json");
const sound = { version: 1, nodes: [{ id: "a", label: "A", kind: "hsm", icon: "hsm-mark", description: "", parentId: null, zoneId: null, x: 0, y: 0, w: 170, h: 76, fontSize: 13 }], edges: [] };
writeFileSync(theirs, JSON.stringify({ ...sound, edges: [{ id: "e", source: "a", target: "gone" }] }));
const kept = state("fix", theirs, "--json");
const answer = kept.status === 0 ? JSON.parse(kept.stdout) : {};
const [own] = JSON.parse(readFileSync(theirs, "utf8")).nodes;
if (own.kind !== "hsm" || own.icon !== "hsm-mark") fail("bd-state fix should keep a kind and an icon it doesn't know", JSON.stringify(own));
if (`${answer.kept?.kinds}|${answer.kept?.icons}` !== "hsm|hsm-mark" || answer.issues?.length !== 1 || answer.issues[0].code !== "missing-reference") fail("bd-state fix should list what it kept apart from what it lost", kept.stdout + kept.stderr);
const once = readFileSync(theirs, "utf8");
const twice = state("fix", theirs);
if (readFileSync(theirs, "utf8") !== once || !twice.stdout.includes('The kind "hsm" isn\'t known here: it is kept')) fail("bd-state fix should leave a sound file as it is, and still say what it kept", twice.stdout + twice.stderr);

// For an agent with no editor: the prompt alone on stdout, and a check that changes nothing.
const agent = (...args) => spawnSync("npx", [...command, ...args], { cwd: work, env, encoding: "utf8" });
const prompt = agent("prompt", "--clouds", "aws");
if (prompt.status !== 0 || !prompt.stdout.startsWith("You convert") || !prompt.stdout.includes("aws-lambda")) fail("better-diagrams prompt should print the prompt", prompt.stdout.slice(0, 400) + prompt.stderr);
const saved = agent("prompt", "--out", "format.md");
if (saved.status !== 0 || !readFileSync(join(work, "format.md"), "utf8").startsWith("You convert") || !saved.stdout.trim().endsWith("format.md")) fail("better-diagrams prompt --out should write the prompt to a file", saved.stdout.slice(0, 400) + saved.stderr);
if (agent("prompt", "--out", "smoke.json").status !== 2 || !readFileSync(join(work, "smoke.json"), "utf8").includes("nodes")) fail("better-diagrams prompt --out should not write over a diagram");
if (agent("prompt", "--cloud", "aws").status !== 2) fail("better-diagrams prompt should refuse a flag it doesn't know");
const fine = agent("check", "smoke.json");
if (fine.status !== 0) fail("better-diagrams check should pass a sound diagram", fine.stdout + fine.stderr);
const stray = join(work, "stray.json");
writeFileSync(stray, JSON.stringify({ version: 1, nodes: [{ id: "a", label: "A", kind: "service" }], edges: [{ id: "e", source: "a", target: "gone" }] }));
const untouched = readFileSync(stray, "utf8");
const found = agent("check", "smoke.json", stray);
if (found.status !== 1 || !found.stdout.includes("/edges/0") || readFileSync(stray, "utf8") !== untouched) fail("better-diagrams check should find the stray line, and leave the file alone", found.stdout + found.stderr);
writeFileSync(stray, JSON.stringify({ version: 1, nodes: [{ id: "a", label: "A", kind: "enclave", collapsed: true }], edges: [] }));
const named = [agent("check", stray), agent("check", stray, "--kinds", "enclave")];
if (`${named.map((run) => run.status)}` !== "1,0" || !named[0].stderr.includes("--kinds enclave")) fail("better-diagrams check should pass a frame of your own once it is named", named.map((run) => run.stdout + run.stderr).join("\n"));

// It says what the editor's Checks would, which fails nothing: the file is sound.
writeFileSync(stray, JSON.stringify({ version: 1, nodes: [{ id: "a", label: "A", kind: "service" }, { id: "b", label: "B", kind: "service" }], edges: [{ id: "x", source: "a", target: "b" }, { id: "y", source: "b", target: "a" }] }));
const checked = [agent("check", stray), agent("check", stray, "--json")];
if (`${checked.map((run) => run.status)}` !== "0,0" || !checked[0].stdout.includes("no-cycles") || !checked[1].stdout.includes('"no-cycles"')) fail("better-diagrams check should say what the Checks find, and pass the file", checked.map((run) => run.stdout + run.stderr).join("\n"));

// And puts right what they have one answer for, when it is told to.
const count = (label) => JSON.stringify({ version: 1, nodes: [{ id: "a", label: "A", kind: "uml-class" }, { id: "b", label: "B", kind: "uml-class" }], edges: [{ id: "x", source: "a", target: "b", endLabel: label }] });
writeFileSync(stray, count("5..2"));
const mended = [agent("check", stray), agent("check", stray, "--fix"), agent("check", stray)];
if (`${mended.map((run) => run.status)}` !== "0,0,0" || !mended[0].stdout.includes("Fix: make it 2..5") || !mended[1].stdout.includes("Fixed one thing") || mended[2].stdout.includes("uml-count") || JSON.parse(readFileSync(stray, "utf8")).edges[0].endLabel !== "2..5") fail("better-diagrams check --fix should make the change its checks offer", mended.map((run) => run.stdout + run.stderr).join("\n"));

// A kind that is one letter off is put right too, and the file passes then.
writeFileSync(stray, JSON.stringify({ version: 1, nodes: [{ id: "a", label: "A", kind: "databse" }], edges: [] }));
const spelt = [agent("check", stray), agent("check", stray, "--fix"), agent("check", stray)];
if (`${spelt.map((run) => run.status)}` !== "1,0,0" || JSON.parse(readFileSync(stray, "utf8")).nodes[0].kind !== "database") fail("better-diagrams check --fix should spell a kind right", spelt.map((run) => run.stdout + run.stderr).join("\n"));

// Each command says how it is used itself, every way of it.
for (const name of ["prompt", "check", "render", "compare", "build", "import", "export", "mcp"]) {
  // The lines that say a way to run it. Under them, build's tells of its steps.
  const usage = agent(name, "--help").stderr.split("\n").filter((line) => /^(usage:|      ) better-diagrams /.test(line));
  if (!usage.length || !usage.every((line) => line.includes(`better-diagrams ${name} `))) fail(`better-diagrams ${name} --help should say how ${name} is used`, usage.join("\n"));
}

// A diagram built up by steps: the box goes into the line, or nothing is written and it says why.
writeFileSync(stray, JSON.stringify({ version: 1, nodes: [{ id: "a", label: "A", kind: "service", x: 0, y: 0 }, { id: "b", label: "B", kind: "service", x: 300, y: 0 }], edges: [{ id: "x", source: "a", target: "b" }] }));
const steps = (list) => writeFileSync(join(work, "steps.json"), JSON.stringify(list));
steps([{ op: "insert_on_line", from: "a", to: "b", label: "Cache", newId: "c" }]);
const built = agent("build", stray, "steps.json");
const through = JSON.parse(readFileSync(stray, "utf8"));
if (built.status !== 0 || `${through.nodes.map((n) => n.id).sort()}` !== "a,b,c" || through.edges.length !== 2 || !through.nodes.every((n) => typeof n.x === "number")) fail("better-diagrams build should set a box into a line", built.stdout + built.stderr);
steps([{ op: "add_below", id: "a", label: "New" }, { op: "add_below", id: "nobody", label: "New" }]);
const before = readFileSync(stray, "utf8");
const unbuilt = agent("build", stray, "steps.json");
if (unbuilt.status !== 1 || readFileSync(stray, "utf8") !== before || !unbuilt.stderr.includes('no box has the id "nobody"')) fail("better-diagrams build should write nothing when a step can't be done, and say which", unbuilt.stdout + unbuilt.stderr);

const over = agent("export", "smoke.json", "--as", "mermaid", "--out", "smoke.json", "--force");
if (over.status !== 2 || !readFileSync(join(work, "smoke.json"), "utf8").includes('"nodes"')) fail("better-diagrams export should never write over a diagram", over.stdout + over.stderr);

// A picture: an SVG needs nothing, a PNG a browser. A machine with none is told what to install.
const svg = agent("render", "smoke.json", "--out", "smoke.svg");
if (svg.status !== 0 || !readFileSync(join(work, "smoke.svg"), "utf8").includes("Smoke")) fail("better-diagrams render should draw an SVG", svg.stdout + svg.stderr);
const png = agent("render", "smoke.json");
const noBrowser = png.status === 1 && png.stderr.includes("Making a PNG needs") && !png.stderr.includes("No browser here could draw it");
if (noBrowser) console.log("smoke-cli: no browser on this machine, so no PNG was tried");
else if (png.status !== 0 || readFileSync(join(work, "smoke.png")).subarray(1, 4).toString() !== "PNG") fail("better-diagrams render should draw a PNG", png.stdout + png.stderr);

// Its arrangements side by side, one of them the rows it is given, and the file written as the one picked.
writeFileSync(join(work, "rows.txt"), "b a\n");
const sheet = agent("compare", "rough.json", "--rows", "rows.txt", "--out", "sheet.svg");
if (sheet.status !== 0 || !readFileSync(join(work, "sheet.svg"), "utf8").includes("Your rows") || !sheet.stderr.includes("A. Your rows")) fail("better-diagrams compare should draw the arrangements", sheet.stdout + sheet.stderr);
const picked = agent("compare", "rough.json", "--rows", "rows.txt", "--pick", "a");
const [first, second] = JSON.parse(readFileSync(rough, "utf8")).nodes;
if (picked.status !== 0 || !(second.x + 170 <= first.x) || second.y !== first.y) fail("better-diagrams compare --pick should write the rows", `${JSON.stringify([first, second])}\n${picked.stderr}`);
const untangled = layout("place", rough, "--rows", "rows.txt", "--untangle", "--out", join(work, "untangled.json"));
if (untangled.status !== 0 || !untangled.stderr.includes("untangled")) fail("bd-layout place --rows --untangle failed", untangled.stdout + untangled.stderr);
writeFileSync(join(work, "rows.txt"), "a\nb nobody\n");
const misfit = layout("place", rough, "--rows", "rows.txt", "--write");
if (misfit.status !== 2 || !misfit.stderr.includes("There's no box nobody")) fail("bd-layout place --rows should say what doesn't fit", misfit.stdout + misfit.stderr);

// The MCP server, from the same tarball, in both of the protocol's ways of opening.
const lines = (messages) => messages.map((message) => `${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`).join("");
const mcp = spawnSync("npx", [...command, "mcp", "."], {
  cwd: work,
  env,
  encoding: "utf8",
  input: lines([
    { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "1" } } },
    { method: "notifications/initialized" },
    { id: 2, method: "tools/list" },
    { id: 3, method: "tools/call", params: { name: "read_better_diagram", arguments: {} } },
    { id: 4, method: "server/discover", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } },
  ]),
});
const answers = Object.fromEntries(mcp.stdout.split("\n").filter(Boolean).map((line) => JSON.parse(line)).map((message) => [message.id, message.result]));
if (mcp.status !== 0 || answers[1]?.serverInfo?.name !== "better-diagrams" || !answers[2]?.tools?.some((tool) => tool.name === "arrange_better_diagram") || !answers[3]?.content?.[0]?.text.includes("smoke.json") || !answers[4]?.supportedVersions?.length) {
  fail("better-diagrams mcp should answer initialize, tools/list, a call and server/discover", mcp.stdout.slice(0, 2000) + mcp.stderr);
}

// The same to a client that shows pages: the page is in the package, Edit serves the editor, and both end with the client.
const chat = spawnSync("npx", [...command, "mcp", "."], {
  cwd: work,
  env,
  encoding: "utf8",
  maxBuffer: 2 ** 26,
  timeout: 60_000,
  input: lines([
    { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: { extensions: { "io.modelcontextprotocol/ui": { mimeTypes: ["text/html;profile=mcp-app"] } } } } },
    { id: 2, method: "resources/read", params: { uri: "ui://better-diagrams/diagram.html" } },
    { id: 3, method: "tools/call", params: { name: "show_better_diagram", arguments: { file: "smoke.json" } } },
    { id: 4, method: "tools/call", params: { name: "open_better_diagram_editor", arguments: { file: "smoke.json" } } },
  ]),
});
const paged = Object.fromEntries(chat.stdout.split("\n").filter(Boolean).map((line) => JSON.parse(line)).map((message) => [message.id, message.result]));
if (chat.status !== 0 || !paged[2]?.contents?.[0]?.text.startsWith("<!DOCTYPE html>") || !paged[3]?._meta?.["better-diagrams/diagram"]?.diagram || !/^http:\/\/127\.0\.0\.1:\d+\/\?open=/.test(paged[4]?.structuredContent?.url)) {
  fail("better-diagrams mcp should show a diagram where a chat shows pages, and serve the editor on it", chat.stdout.slice(-2000) + chat.stderr);
}

console.log(`smoke-cli: ok — ${link}`);
stop();
