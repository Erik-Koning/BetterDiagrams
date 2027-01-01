#!/usr/bin/env node
/**
 * bd-layout — check and improve where a diagram's boxes and lines go, from the
 * command line. For a script, a CI job, or a model checking its own work.
 *
 *   bd-layout lint <file.json> [--json] [--min-score <n>] [--all-canvases]
 *       What's wrong with the picture, and a score out of 100. Exits 1 when the
 *       score is under --min-score. Changes nothing.
 *
 *   bd-layout fix <file.json> [--write | --out <file>]
 *       Keep the arrangement, fix what lint finds: line up what's nearly in line,
 *       clear overlaps, route lines and labels around what's in the way. A box
 *       without a position is placed first, beside what it's wired to.
 *
 *   bd-layout add <file.json> [--write | --out <file>]
 *       Place the boxes without a position, each beside what it's wired to, and
 *       move nothing else but to make room in a frame that grew. The one to run
 *       after adding to a diagram a person has arranged.
 *
 *   bd-layout place <file.json> [--mode <m>] [--algorithm <a>] [--direction <d>]
 *                               [--shape <s>] [--spacing <s>] [--write | --out <file>]
 *       Place everything from the graph, ignoring where things are now, the way
 *       the editor's Arrange menu does: --mode auto (Best fit), flow (left to
 *       right), untangle, directed, roadmap or context-map (one box in the
 *       middle, its sources left of it, its interfaces right and its technology
 *       below; --hub <id> says which box). Without --mode, the document's own
 *       arrangement (settings.arrange), as Tidy does. --mode directed places it
 *       as a flow (lines kept from crossing first, running one way second), with
 *       --priority <p> for what to give up for what and --method <m> for how to
 *       look. What was chosen is written into the document's settings, as the
 *       editor does, so the next Tidy arranges it the same way.
 *
 *   bd-layout place <file.json> --rows <rows.txt> [--untangle] [--write | --out <file>]
 *       Place everything where a text file says: a row a line, a box id for each
 *       cell, as in CSS's grid-template-areas, and [group id] before the rows of
 *       what is inside one. The sizes, gaps and lines are worked out. --untangle
 *       keeps what stands over what, and puts the boxes side by side in the order
 *       that crosses fewest lines; a row that starts with > keeps its order.
 *
 *   bd-layout best <file.json> [--write | --out <file>]
 *       Keep the author's arrangement if it's any good (polished), otherwise
 *       place from the graph. The one to run after a model writes a diagram.
 *       A swimlane is always set out by its lanes, whatever placement it has.
 *
 * Every command also takes --kinds <a,b> for kinds of your own (a registry's),
 * and --container-kinds <a,b> for those of them that hold other boxes. Without
 * them a kind this package doesn't know is read as a plain service, so fix,
 * place and best refuse to write a document that has one. They also refuse to
 * write a file when reading it dropped or changed anything (an unknown key, a
 * line to a box that isn't there), listing what, unless --force is given.
 *
 * Without --write or --out the result goes to stdout, so it pipes. What was done
 * goes to stderr. Exits 2 for a bad command line or a file that isn't a diagram.
 * Runs against the built package (`npm run build` first when developing).
 */
import { readFile, rename, rm, writeFile } from "node:fs/promises";

// A reader that has seen enough, as `head` has, closes the pipe: that is no failure.
process.stdout.on("error", (error) => {
  if (error.code !== "EPIPE") throw error;
  process.exit();
});

const contract = await import(new URL("../dist/contract.js", import.meta.url).href).catch((error) => {
  console.error(
    error?.code === "ERR_MODULE_NOT_FOUND"
      ? "bd-layout: the package is not built — run `npm run build` in packages/better-diagrams first."
      : `bd-layout: couldn't load the package: ${error?.message ?? error}`,
  );
  process.exit(2);
});
const {
  ARRANGE_MODES,
  CONTAINER_KINDS,
  DIRECTED_METHODS,
  DIRECTED_PRIORITIES,
  LAYOUT_ALGORITHMS,
  LAYOUT_DIRECTIONS,
  LAYOUT_SHAPES,
  LAYOUT_SPACINGS,
  arrangeBest,
  autoLayout,
  keepUnplaced,
  lintLayout,
  ownVocabulary,
  placeAdded,
  SketchError,
  arrangeAsSaid,
  parseArrangement,
  polishLayout,
  sketchLayout,
  validateTemplate,
  validateTemplateReport,
} = contract;

const VALUE_FLAGS = new Set(["min-score", "out", "algorithm", "direction", "shape", "spacing", "kinds", "container-kinds", "mode", "priority", "method", "hub", "rows"]);
const SWITCHES = new Set(["json", "write", "all-canvases", "help", "force", "untangle"]);

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      positional.push(a);
      continue;
    }
    const equals = a.indexOf("=");
    const key = a.slice(2, equals < 0 ? undefined : equals);
    if (SWITCHES.has(key)) {
      if (equals >= 0) fail(`--${key} takes no value`);
      flags[key] = true;
      continue;
    }
    // A misspelt flag must not pass for one that was never given.
    if (!VALUE_FLAGS.has(key)) fail(`no flag --${key}. ${USAGE}`);
    if (equals >= 0) {
      flags[key] = a.slice(equals + 1);
      continue;
    }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) fail(`--${key} wants a value`);
    flags[key] = next;
    i += 1;
  }
  return { positional, flags };
}

function fail(message) {
  console.error(`bd-layout: ${message}`);
  process.exit(2);
}

const USAGE = [
  "usage: bd-layout lint <file.json> [--json] [--min-score <n>] [--all-canvases]",
  "       bd-layout fix <file.json> [--write | --out <file>] [--all-canvases]",
  "       bd-layout add <file.json> [--write | --out <file>]",
  "       bd-layout place <file.json> [--mode auto|flow|untangle|directed|roadmap|context-map] [--algorithm <a>] [--direction <d>] [--shape <s>] [--spacing <s>] [--write | --out <file>]",
  "       bd-layout place <file.json> --mode directed [--priority <p>] [--method <m>] [--direction <d>] [--write | --out <file>]",
  "       bd-layout place <file.json> --mode context-map [--hub <id>] [--spacing <s>] [--write | --out <file>]",
  "       bd-layout place <file.json> --rows <rows.txt> [--untangle] [--write | --out <file>]",
  "       bd-layout best <file.json> [--write | --out <file>]",
  "       each also takes --kinds <a,b> and --container-kinds <a,b> for kinds of your own,",
  "       and fix, add, place and best take --force to write a file that reading changed",
].join("\n");

function oneOf(value, allowed, name) {
  if (value === undefined) return undefined;
  if (!allowed.includes(value)) fail(`--${name} wants one of ${allowed.join(", ")}, not "${value}"`);
  return value;
}

const { positional, flags } = parseArgs(process.argv.slice(2));
const [command, file] = positional;
if (flags.rows !== undefined && command !== "place") fail("--rows goes with place");
if (flags.untangle && flags.rows === undefined) fail("--untangle goes with --rows");
if (flags.help || !command) {
  console.error(USAGE);
  process.exit(flags.help ? 0 : 2);
}
if (!["lint", "fix", "add", "place", "best"].includes(command)) fail(`no command "${command}". ${USAGE}`);
if (!file) fail(`${command} wants a diagram file. ${USAGE}`);

let raw;
try {
  raw = JSON.parse(await readFile(file, "utf8"));
} catch (error) {
  fail(`couldn't read ${file}: ${error.message}`);
}
const list = (value) => (value ? String(value).split(",").map((k) => k.trim()).filter(Boolean) : []);
const ownContainers = list(flags["container-kinds"]);
const knownKinds = [...list(flags.kinds), ...ownContainers];
const containerKinds = ownContainers.length ? [...CONTAINER_KINDS, ...ownContainers] : undefined;
let doc;
let reading;
try {
  // An icon it doesn't know has no bearing on the layout, so it needs no flag: it is kept as written.
  reading = { knownKinds, knownIcons: ownVocabulary(raw).icons, ...(containerKinds ? { containerKinds } : {}) };
  doc = validateTemplate(raw, reading);
} catch (error) {
  fail(`${file} isn't a diagram: ${error.message}`);
}
// Validation reads a kind it doesn't know as a service. Writing that back would lose the kind.
const kept = new Map(doc.nodes.map((n) => [n.id, n.kind]));
const lost = [...new Set((Array.isArray(raw?.nodes) ? raw.nodes : []).filter((n) => n && typeof n.kind === "string" && kept.has(n.id) && kept.get(n.id) !== n.kind).map((n) => n.kind))];
if (lost.length) {
  const message = `${file} uses ${lost.length === 1 ? "a kind" : "kinds"} this package doesn't know (${lost.join(", ")}); pass --kinds ${lost.join(",")}`;
  if (command !== "lint") fail(`${message}, or the result would turn ${lost.length === 1 ? "it" : "them"} into services`);
  console.error(`bd-layout: ${message} to measure ${lost.length === 1 ? "it" : "them"} as drawn`);
}
if (flags.write && flags.out) fail("--write and --out are two places to put one result; give one");
// What reading the file dropped or changed would be lost from it for good once the result is written.
const issues = command === "lint" ? [] : validateTemplateReport(raw, reading).issues;
if (issues.length && (flags.write || flags.out) && !flags.force) {
  const shown = issues.slice(0, 12).map((i) => `  ${i.path || "/"}: ${i.message}`);
  if (issues.length > shown.length) shown.push(`  …and ${issues.length - shown.length} more`);
  fail(`reading ${file} changed ${issues.length === 1 ? "one thing" : `${issues.length} things`}, which writing would lose:\n${shown.join("\n")}\nFix the file, or pass --force to write it anyway.`);
}
if (issues.length && !flags.write && !flags.out) console.error(`bd-layout: reading ${file} changed ${issues.length === 1 ? "one thing" : `${issues.length} things`} (an unknown key, a line to nothing…); the result leaves ${issues.length === 1 ? "it" : "them"} out`);
const frames = flags["all-canvases"] ? "all" : "root";
const kindOptions = containerKinds ? { containerKinds } : {};

function printReport(report, stream) {
  stream.write(`score ${report.score}/100  ${report.metrics.boxes} boxes, ${report.metrics.lines} lines, ${Math.round(report.metrics.width)}×${Math.round(report.metrics.height)}\n`);
  for (const f of report.findings) stream.write(`  ${f.severity.padEnd(7)} ${f.rule.padEnd(18)} ${f.message}\n`);
}

if (command === "lint") {
  const floor = flags["min-score"] === undefined ? null : Number(flags["min-score"]);
  if (floor !== null && (flags["min-score"] === "" || !Number.isFinite(floor))) fail(`--min-score wants a number, not "${flags["min-score"]}"`);
  const report = lintLayout(doc, { frames, ...kindOptions });
  if (flags.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else printReport(report, process.stdout);
  // Not process.exit(): a long report into a pipe would be cut off where the pipe's buffer ends.
  process.exitCode = floor !== null && report.score < floor ? 1 : 0;
} else {
  await arrange();
}

async function arrange() {

const options = {
  ...kindOptions,
  frames: flags["all-canvases"] || command !== "fix" ? "all" : "root",
  algorithm: oneOf(flags.algorithm, LAYOUT_ALGORITHMS, "algorithm"),
  direction: oneOf(flags.direction, LAYOUT_DIRECTIONS, "direction"),
  shape: oneOf(flags.shape, LAYOUT_SHAPES, "shape"),
  spacing: oneOf(flags.spacing, LAYOUT_SPACINGS, "spacing"),
};
for (const key of Object.keys(options)) if (options[key] === undefined) delete options[key];

let result;
let note;
if (command === "fix" || command === "add") {
  // A box without a position isn't part of the arrangement: it is placed first, beside what
  // it's wired to. With none placed at all there is no arrangement to place it in. One standing
  // outside its parent never has a position: its parent's level works out where it goes.
  const boxes = keepUnplaced(doc, raw).nodes.filter((n) => !n.outside);
  const unplaced = boxes.filter((n) => n.x === undefined || n.y === undefined).map((n) => n.id);
  const first = unplaced.length && unplaced.length < boxes.length ? placeAdded(doc, unplaced, kindOptions) : { template: doc, beside: [], stacked: [] };
  const added = [...first.beside, ...first.stacked];
  if (command === "add") {
    if (unplaced.length && unplaced.length === boxes.length) fail(`nothing in ${file} has a position yet, so there is nothing to add to: \`bd-layout best\` lays it all out`);
    result = added.length ? first.template : doc;
    note = added.length ? `placed ${added.join(", ")}` : "every box has a position already";
  } else {
    result = polishLayout(first.template, options);
    const polished = result === first.template ? "nothing a polish could improve" : "polished";
    note = added.length ? `placed ${added.join(", ")}, which had no position; ${polished}` : polished;
  }
} else if (command === "place" && flags.rows !== undefined) {
  if (flags.mode || flags.algorithm || flags.direction || flags.shape || flags.priority || flags.method || flags.hub) fail("--rows says where everything goes, so it takes no --mode, --algorithm, --direction or --shape");
  let rows;
  try {
    rows = await readFile(flags.rows, "utf8");
  } catch (error) {
    fail(`couldn't read ${flags.rows}: ${error.message}`);
  }
  try {
    const said = parseArrangement(rows);
    const laid = flags.untangle ? arrangeAsSaid(doc, said, containerKinds ? { containerKinds } : {}, options) : sketchLayout(doc, said.sketch, options);
    result = laid.template;
    note = [`placed in the rows of ${flags.rows}${flags.untangle ? ", untangled" : ""}`, laid.left.length ? `${laid.left.join(", ")}, which they leave out, beside what ${laid.left.length === 1 ? "it's" : "they're"} wired to` : ""].filter(Boolean).join("; ");
  } catch (error) {
    if (!(error instanceof SketchError)) throw error;
    fail(`${flags.rows} doesn't fit ${file}:\n${error.problems.map((problem) => `  ${problem}`).join("\n")}`);
  }
} else if (command === "place") {
  const mode = oneOf(flags.mode, ARRANGE_MODES, "mode") ?? doc.settings?.arrange ?? "auto";
  const priority = oneOf(flags.priority, DIRECTED_PRIORITIES, "priority");
  const method = oneOf(flags.method, DIRECTED_METHODS, "method");
  if (mode !== "directed" && (priority || method)) fail("--priority and --method go with --mode directed");
  if (flags.hub && mode !== "context-map") fail("--hub goes with --mode context-map");
  if (flags.hub && !doc.nodes.some((n) => n.id === flags.hub)) fail(`--hub: ${file} has no box "${flags.hub}"`);
  if (mode !== "auto" && options.algorithm) {
    fail(mode === "directed" ? "--algorithm picks a family for Best fit; a directed flow has --method" : `--algorithm picks a family for Best fit, not for --mode ${mode}`);
  }
  // Recorded the way the editor records a choice: a value equal to the default
  // is left out, so a document only says what someone has said.
  const { frames: _frames, containerKinds: _kinds, ...chosen } = options;
  const layout = { ...doc.settings?.layout, ...chosen };
  for (const [key, fallback] of [["algorithm", "auto"], ["direction", "auto"], ["shape", "any"], ["spacing", "normal"]]) if (layout[key] === fallback) delete layout[key];
  const directed = { ...doc.settings?.directed, ...(priority ? { priority } : {}), ...(method ? { method } : {}) };
  if (directed.priority === "mostly-crossings") delete directed.priority;
  if (directed.method === "best") delete directed.method;
  const { layout: _layout, directed: _directed, arrange: _arrange, ...settings } = doc.settings ?? {};
  const recorded = {
    ...doc,
    settings: {
      ...settings,
      ...(mode !== "auto" || doc.settings?.arrange ? { arrange: mode } : {}),
      ...(Object.keys(layout).length ? { layout } : {}),
      ...(Object.keys(directed).length ? { directed } : {}),
      ...(flags.hub ? { contextMap: { hub: flags.hub } } : {}),
    },
  };
  if (!Object.keys(recorded.settings).length) delete recorded.settings;
  result = autoLayout(recorded, { ...kindOptions, frames: options.frames, mode });
  note = { auto: "placed from the graph", flow: "placed left to right", untangle: "placed to untangle the lines", directed: "placed as a directed flow", roadmap: "placed by date", "context-map": "placed as a context map" }[mode];
} else {
  const best = arrangeBest(doc, options);
  result = best.template;
  note = { kept: "kept the author's arrangement", polished: "kept the author's arrangement, polished", placed: "placed from the graph" }[best.source];
}

// The score is of the canvases that were arranged.
const after = lintLayout(result, { frames: options.frames, ...kindOptions });
const before = lintLayout(doc, { frames: options.frames, ...kindOptions });
process.stderr.write(`bd-layout: ${note}: score ${before.score} → ${after.score}\n`);

// Nothing to do is nothing to write: the file stays as its author left it.
if (flags.write && result === doc) return;
const json = `${JSON.stringify(result, null, 2)}\n`;
const target = flags.write ? file : flags.out;
if (!target) {
  process.stdout.write(json);
  return;
}
// Beside it first, then into place: a run cut short leaves the file as it was, not half written.
const temporary = `${target}.bd-layout-${process.pid}.tmp`;
try {
  await writeFile(temporary, json);
  await rename(temporary, target);
} catch (error) {
  await rm(temporary, { force: true });
  fail(`couldn't write ${target}: ${error.message}`);
}
}
