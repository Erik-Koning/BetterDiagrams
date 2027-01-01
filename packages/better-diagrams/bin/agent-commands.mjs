/**
 * `better-diagrams prompt`, `check`, `render`, `compare`, `build`, `import`, `export`
 * and `mcp` — for an agent, or a CI job, that writes diagrams without the editor:
 * the format to write, what the editor would make of a file once it is written,
 * the picture it shows, and the way in from other formats and out to them.
 * None of them changes a diagram but `build`, `compare --pick`, `check --fix` and
 * `import --into`, and `import` makes new ones. `mcp` offers the same to an agent that
 * has no shell to run these in.
 *
 *   better-diagrams prompt [architecture | tasks | sequence]
 *       The system prompt the editor gives its own AI, on stdout.
 *         --clouds aws,azure,gcp   teach those clouds' components too
 *         --methods idef0,dfd      and those methods' (README, Diagramming methods)
 *         --kinds a,b              and node kinds of your own
 *         --no-geometry            elements only: the editor lays them out
 *         --out <format.md>        into a file, for an agent whose shell cuts long output short
 *
 *   better-diagrams check <file.json>...
 *       What the editor would drop or change in each file as it opens and saves
 *       it: a line to a box that isn't there, a misspelt key, a kind that isn't
 *       built in. Exits 1 when there is any, 2 for a file that isn't a diagram.
 *         --kinds a,b, --icons a,b   your own, so not a mistake
 *         --json                     as JSON
 *         --fix                      make the change each check offers, where it has one, and
 *                                    write the file. Not one the editor would drop something from
 *
 *   better-diagrams render <file.json>
 *       The picture the editor shows, beside the file as a .png.
 *         --out <picture.png | .svg>   somewhere else, or as an SVG
 *         --level <id>                 the inside of that box, not the top level
 *         --theme light|dark           default light
 *         --look marketing|technical   default marketing, as the editor opens
 *         --scale <n>                  pixels to a CSS pixel in a .png, default 2
 *       A .png takes a Chromium browser or @resvg/resvg-js; an .svg takes neither.
 *
 *   better-diagrams compare <file.json>
 *       Its arrangements side by side in one picture, lettered, beside the file as
 *       -layouts.png: as it stands, and the best of the editor's own.
 *         --rows <rows.txt>            and one of yours: who stands beside whom, a row a
 *                                      line (README, Rows). First on the sheet
 *         --pick <letter>              write the file as that one, and draw nothing
 *         --out <picture.png | .svg>   somewhere else, or as an SVG
 *         --theme light|dark           default light
 *
 *   better-diagrams build <file.json> <steps.json | ->
 *       Adds to a diagram that is there, or reshapes it, by box id: a box under another or
 *       set into a line, a group, a box drawn open, a chart's or a map's parts, a plan's
 *       dates moved along. What is new or moved is placed, and the rest stays as the person
 *       arranged it. All the steps go in or none do, and it says which couldn't and why.
 *       `--help` lists the steps: they are the build tool's.
 *
 *   better-diagrams import <file>
 *       A new diagram from a file in another format, beside it as a .json: Mermaid,
 *       PlantUML, BPMN, an ArchiMate model (its exchange file, .xml), DBML, a Prisma
 *       schema, SQL, a dbt manifest, a task list or a staff list (CSV), or an indented
 *       list. Of a Markdown file every diagram in it, and of a model every view, a file
 *       each. A file that is there already is left alone. What couldn't be brought
 *       is said, by line.
 *         --pick <n>                   only the nth diagram of the page, or view of the model
 *         --as mind-map|fishbone|org-chart|boxes
 *                                      read it as an indented list, or Markdown's headings
 *                                      and bullets, drawn so. What a list is without it:
 *                                      a mind-map; boxes is a hierarchy
 *         --label <words>              what is in the middle, or the problem. Default:
 *                                      the list's one top line, or the file's name
 *         --out <file.json>            somewhere else
 *
 *   better-diagrams import <numbers.csv> --into <file.json>
 *       A table's numbers onto the boxes of a diagram that is there: a row for each
 *       box, by its id or name, and a column for each number (incidents, cost,
 *       coverage). When a row matches nothing it says which, and changes nothing.
 *         --partial                    bring in the rows that match
 *
 *   better-diagrams export <file.json> --as <format>
 *       The diagram in another format, beside the file: mermaid, markdown (a page
 *       with a Mermaid diagram for each level), plantuml, bpmn, archimate, sql, dbml,
 *       tasks-csv, people-csv, threats-csv, hotspots-csv, tasks-md, dictionary-md,
 *       dictionary-csv, boundary-xlsx (an Excel sheet of what each box and group is
 *       connected to outside it), pptx or html.
 *         --out <file>                 somewhere else; its ending says the format too.
 *                                      - is stdout
 *         --level <id>                 the inside of that box (mermaid, plantuml, hotspots-csv)
 *         --theme light|dark, --look marketing|technical   for pptx and html
 *         --force                      write over a file that is there
 *
 *   better-diagrams mcp [folder]
 *       A Model Context Protocol server on stdin and stdout, whose tools read,
 *       write, check, arrange and draw the diagrams in that folder (this one).
 *       In a chat that shows a tool's page, it shows a diagram there too, and
 *       the page's Edit opens the editor on the file.
 */
import { existsSync, statSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openLink, vscodeLink } from "./open-in-vscode.mjs";

export const COMMANDS = ["prompt", "check", "render", "compare", "build", "import", "export", "mcp"];

export const COMMAND_USAGE = [
  "better-diagrams prompt [architecture | tasks | sequence] [--clouds aws,azure,gcp] [--methods <a,b>] [--kinds <a,b>] [--no-geometry] [--out <format.md>]",
  "better-diagrams check <file.json>... [--kinds <a,b>] [--icons <a,b>] [--fix] [--json]",
  "better-diagrams render <file.json> [--out <picture.png | picture.svg>] [--level <id>] [--theme light|dark] [--look marketing|technical] [--scale <n>]",
  "better-diagrams compare <file.json> [--rows <rows.txt>] [--pick <letter>] [--out <picture.png | picture.svg>] [--theme light|dark]",
  "better-diagrams build <file.json> <steps.json | ->",
  "better-diagrams import <file> [--pick <n>] [--as mind-map|fishbone|org-chart|boxes] [--label <words>] [--out <file.json>]",
  "better-diagrams import <numbers.csv> --into <file.json> [--partial]",
  "better-diagrams export <file.json> --as <format> [--out <file>] [--level <id>] [--theme light|dark] [--look marketing|technical] [--force]",
  "better-diagrams mcp [folder]",
];

/** How a command is used: a line for each way. */
const usageOf = (command) => `usage: ${COMMAND_USAGE.filter((line) => line.startsWith(`better-diagrams ${command} `)).join("\n       ")}`;

/** How many of a file's findings are printed: past this a file wants rewriting, not a list. `--json` has them all. */
const MOST = 40;

const FLAGS = {
  prompt: { lists: ["clouds", "methods", "kinds"], values: ["out"], switches: ["no-geometry", "help"] },
  check: { lists: ["kinds", "icons"], values: [], switches: ["fix", "json", "help"] },
  render: { lists: [], values: ["out", "level", "theme", "look", "scale"], switches: ["help"] },
  compare: { lists: [], values: ["rows", "pick", "out", "theme"], switches: ["help"] },
  build: { lists: [], values: [], switches: ["help"] },
  import: { lists: [], values: ["as", "label", "out", "pick", "into"], switches: ["partial", "help"] },
  export: { lists: [], values: ["as", "out", "level", "theme", "look"], switches: ["force", "help"] },
  mcp: { lists: [], values: [], switches: ["help"] },
};

/** A bad command line: said on stderr, exit 2. */
class Misuse extends Error {}

function parse(command, argv) {
  const { lists, values, switches } = FLAGS[command];
  const words = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h") flags.help = true;
    else if (!arg.startsWith("--")) words.push(arg);
    else {
      const [, key, given] = /^--([^=]*)(?:=(.*))?$/s.exec(arg);
      if (switches.includes(key) && given === undefined) flags[key] = true;
      else if (lists.includes(key) || values.includes(key)) {
        const value = given ?? argv[(i += 1)];
        if (!value || value.startsWith("--")) throw new Misuse(`--${key} wants a value`);
        flags[key] = values.includes(key) ? value : value.split(",").map((word) => word.trim()).filter(Boolean);
      }
      // A misspelt flag must not pass for one that was never given.
      else throw new Misuse(switches.includes(key) ? `--${key} takes no value` : `no flag --${key}`);
    }
  }
  return { words, flags };
}

/** All that `prompt` and `check` need of the package. */
const theContract = () =>
  import(new URL("../dist/contract.js", import.meta.url).href).catch((error) => {
    throw new Misuse(error?.code === "ERR_MODULE_NOT_FOUND" ? "the package is not built: run `npm run build` at the repo root first" : `couldn't load the package: ${error?.message ?? error}`);
  });

function save(out, content) {
  try {
    writeFileSync(out, content);
  } catch (error) {
    throw new Misuse(`${out} can't be written: ${error.message}`);
  }
}

/** A diagram that is there, changed: as its folder formats JSON, and in one step, for an editor may be reading it. */
async function rewrite(file, doc) {
  const { tools } = await agentTools();
  try {
    tools.writeFileAtomic(file, typeof doc === "string" ? doc : await tools.formatDiagram(resolve(file), doc));
  } catch (error) {
    throw new Misuse(`${file} can't be written: ${error.message}`);
  }
}

const quoted = (words) => words.map((word) => `"${word}"`).join(", ");

async function prompt(words, flags) {
  const contract = await theContract();
  const [type = "architecture", ...more] = words;
  if (more.length || !contract.DIAGRAM_PROMPT_TYPES.includes(type)) {
    throw new Misuse(`prompt is for one of ${contract.DIAGRAM_PROMPT_TYPES.join(", ")}, not ${words.join(" ")}`);
  }
  for (const [flag, known] of [
    ["clouds", contract.CLOUD_PROVIDER_IDS],
    ["methods", contract.METHOD_PACK_IDS],
  ]) {
    const unknown = (flags[flag] ?? []).filter((word) => !known.includes(word));
    if (unknown.length) throw new Misuse(`--${flag} takes ${known.join(", ")}, not ${unknown.join(", ")}`);
  }
  const { clouds, methods, kinds } = flags;
  if (type === "sequence" && (clouds || methods || kinds || flags["no-geometry"])) throw new Misuse("a sequence has one prompt: it takes no flag but --out");
  const text = `${contract.buildDiagramPrompt({ type, clouds, methods, kinds, geometry: flags["no-geometry"] ? false : undefined })}\n`;
  if (flags.out !== undefined) {
    // Not a .json: that is a diagram, and this would be written over it.
    if (![".md", ".txt"].includes(extname(flags.out).toLowerCase())) throw new Misuse(`--out is a .md or a .txt, not ${flags.out}`);
    save(flags.out, text);
  }
  return {
    code: 0,
    out: flags.out === undefined ? text : `${resolve(flags.out)}\n`,
    // Beside the prompt, not in it, so `> prompt.txt` holds the prompt alone.
    note: "Where this says to respond with JSON, write that JSON to the diagram's .json file. Then: better-diagrams check <file.json>",
  };
}

/** The checks to tell of: all but the one for words nobody registered, as `unknown` lists those, and they fail the file. */
const saidAlready = ({ BUILTIN_LINT_RULES: { "unknown-word": _, ...rules } }) => rules;

/** One file: what the editor would drop or change in it, or why it can't say. */
async function look(contract, file, known, fix) {
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    const folder = existsSync(file) && statSync(file).isDirectory();
    return { file, error: folder ? "is a folder: name the diagram files in it" : `can't be read: ${error.message}` };
  }
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { file, error: `isn't valid JSON: ${error.message}. \`npx -p @mosphere/better-diagrams bd-state fix ${file}\` repairs an architecture diagram's` };
  }
  try {
    if (Array.isArray(raw?.participants)) {
      const { sequence: read, issues } = contract.validateSequenceReport(raw);
      const { doc: sequence, made } = fix && !issues.length ? contract.applySequenceFixes(read) : { doc: read, made: [] };
      if (made.length) await rewrite(file, sequence);
      return { file, type: "sequence", issues, unknown: { kinds: [], icons: [] }, checks: contract.lintSequence(sequence), ...(fix ? { fixed: made } : {}) };
    }
    if (!Array.isArray(raw?.nodes)) return { file, error: 'isn\'t a diagram: one has a "nodes" list, or a "participants" list for a sequence' };
    const { kinds, icons, notes, options } = contract.ownVocabulary(raw, known);
    const { template: read, issues } = contract.validateTemplateReport(raw, options);
    const rules = saidAlready(contract);
    const frames = [...contract.CONTAINER_KINDS, ...(options.containerKinds ?? [])];
    const { doc, made } = fix && !issues.length ? contract.applyLintFixes(read, (now) => contract.lintTemplate(now, { ...rules, "unknown-word": contract.unknownWordRule(known) })) : { doc: read, made: [] };
    const template = made.length ? contract.settleRoadmap(doc) : read;
    if (made.length) await rewrite(file, contract.keepUnplaced(template, raw));
    // A word that was put right isn't one nobody knows any more.
    const still = made.length ? contract.ownVocabulary(template, known) : { kinds, icons, notes };
    return { file, type: "architecture", issues, unknown: { kinds: still.kinds, icons: still.icons, notes: still.notes }, checks: contract.lintTemplate(template, rules), plan: contract.planLine(template), start: startOf(contract, template, frames), leftOut: contract.leftOutByLevel(template, frames), ...(fix ? { fixed: made } : {}) };
  } catch (error) {
    if (error instanceof Misuse) throw error;
    return { file, error: `can't be read as a diagram: ${error.message}` };
  }
}

const low = (words) => `${words.charAt(0).toLowerCase()}${words.slice(1)}`;

/** What `--fix` did, or why it did nothing. */
function fixLines({ fixed, issues }) {
  if (!fixed) return [];
  if (issues.length) return ["  Nothing was fixed: writing the file would make those changes permanent. See to them first."];
  if (!fixed.length) return ["  No check here has a fix of its own to make."];
  return [`  Fixed ${fixed.length === 1 ? "one thing" : `${fixed.length} things`}:`, ...fixed.slice(0, MOST).map(({ rule, message, fix }) => `  ${rule}: ${message}: ${low(fix.label)}`), ...(fixed.length > MOST ? [`  …and ${fixed.length - MOST} more`] : [])];
}

/** Where a diagram whose boxes have been given numbers says to start. */
function startOf(contract, template, containerKinds) {
  const view = contract.hotspotView(template, { containerKinds });
  // A plan's points say how much there is to do, not what is wrong.
  return view.number.counted || view.number.id === "storyPoints" ? undefined : (contract.hotspotHeadline(view) ?? undefined);
}

const startLines = (start) => (start ? [`  Hotspots: ${start}`] : []);
/** When a plan with dates ends, and what makes it late. */
const planLines = (plan) => (plan ? [`  Plan: ${plan}`] : []);

/** The lines a level doesn't draw because another stands for them: nothing is wrong, and nothing is lost. */
const leftOutLines = (leftOut = []) => leftOut.map((line) => `  ${line}`);

/** What the editor's Checks menu lists: how the diagram reads, not what a save would lose, so it fails nothing. */
function checkLines(checks = [], fixed) {
  if (!checks.length) return [];
  return [
    `  Checks found ${checks.length === 1 ? "one thing" : `${checks.length} things`} to look at (fix an error; a warning may be meant):`,
    ...checks.slice(0, MOST).map(({ severity, rule, message, nodeIds = [], edgeIds = [], fix }) => {
      const ids = [...nodeIds, ...edgeIds];
      return `  ${severity} ${rule}: ${message}${ids.length ? ` (${ids.slice(0, 8).join(", ")}${ids.length > 8 ? ", …" : ""})` : ""}${fix ? (fix.choice ? ` The editor offers to ${low(fix.label)}.` : ` Fix: ${low(fix.label)}.`) : ""}`;
    }),
    ...(!fixed && checks.some((c) => c.fix && !c.fix.choice) ? ['  `check --fix` makes each change that follows "Fix:".'] : []),
    ...(checks.length > MOST ? [`  …and ${checks.length - MOST} more (--json lists them all)`] : []),
  ];
}

function lines({ file, error, issues, unknown, checks, plan, start, leftOut, fixed }) {
  if (error) return [`${file} ${error.replace(/\.$/, "")}.`];
  const words = unknown.notes ?? [];
  if (!issues.length && !words.length) return [`${file}: ${checks?.length ? "the" : "fine. The"} editor keeps all of it.`, ...fixLines({ fixed, issues }), ...planLines(plan), ...startLines(start), ...leftOutLines(leftOut), ...checkLines(checks, fixed)];
  const some = (found) => [...found.slice(0, MOST).map((line) => `  ${line}`), ...(found.length > MOST ? [`  …and ${found.length - MOST} more (--json lists them all)`] : [])];
  return [
    ...(issues.length
      ? [`${file}: the editor would drop or change ${issues.length === 1 ? "one thing" : `${issues.length} things`}:`, ...some(issues.map(({ path, message }) => `${path || "/"}: ${message}`))]
      : []),
    ...(words.length ? [`${file}: it uses ${words.length === 1 ? "a word" : `${words.length} words`} Better Diagrams doesn't have:`, ...some(words)] : []),
    ...fixLines({ fixed, issues }),
    ...planLines(plan),
    ...startLines(start),
    ...leftOutLines(leftOut),
    ...checkLines(checks, fixed),
  ];
}

async function check(words, flags) {
  if (!words.length) throw new Misuse("check wants a diagram file");
  const contract = await theContract();
  const reports = await Promise.all(words.map((file) => look(contract, file, { knownKinds: flags.kinds ?? [], knownIcons: flags.icons ?? [] }, flags.fix)));
  const bad = (r) => !r.error && r.issues.length + r.unknown.kinds.length + r.unknown.icons.length > 0;
  const own = { kinds: [...new Set(reports.flatMap((r) => r.unknown?.kinds ?? []))], icons: [...new Set(reports.flatMap((r) => r.unknown?.icons ?? []))] };
  const hints = Object.entries(own).flatMap(([what, found]) => (found.length ? [`If ${quoted(found)} ${found.length === 1 ? "is" : "are"} your own, pass --${what} ${found.join(",")}`] : []));
  return {
    code: reports.some((r) => r.error) ? 2 : reports.some(bad) ? 1 : 0,
    out: flags.json ? `${JSON.stringify(reports.map((r) => ({ ...r, ok: !r.error && !bad(r) })), null, 2)}\n` : `${reports.flatMap(lines).join("\n")}\n`,
    note: hints.join("\n"),
  };
}

const oneOf = (flags, name, allowed) => {
  if (flags[name] !== undefined && !allowed.includes(flags[name])) throw new Misuse(`--${name} is ${allowed.join(" or ")}, not ${flags[name]}`);
  return flags[name];
};

/** The most pixels a .png is made on its longer side: past it, nothing that is handed one will open it. */
const MOST_PIXELS = 8000;

/** The agent tools, and the app's own reading of a document, so that what they say is what the editor does. */
async function agentTools() {
  const load = (path) =>
    import(new URL(path, import.meta.url).href).catch((error) => {
      throw new Misuse(
        error?.code === "ERR_MODULE_NOT_FOUND" ? `the package is not built, or something it needs isn't installed (${error.message}). In a checkout, run \`npm run build && npm run build:app\` at the repo root` : `couldn't load the package: ${error?.message ?? error}`,
      );
    });
  const [tools, documents] = await Promise.all([load("../dist/agent.js"), load("../app/host/documents.js")]);
  return { tools, documents };
}

const pictureKind = (out) => {
  const kind = extname(out).toLowerCase();
  if (kind !== ".png" && kind !== ".svg") throw new Misuse(`--out is a .png or an .svg, not ${out}`);
  return kind;
};

const textOf = async (file) => {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    throw new Misuse(`${file} can't be read: ${error.message}`);
  }
};

async function render(words, flags) {
  if (words.length !== 1) throw new Misuse("render wants one diagram file");
  const { tools, documents } = await agentTools();
  const [file] = words;
  const theme = oneOf(flags, "theme", tools.PICTURE_THEMES);
  const look = oneOf(flags, "look", tools.PICTURE_LOOKS);
  const scale = flags.scale === undefined ? 2 : Number(flags.scale);
  if (!(scale > 0 && scale <= 8)) throw new Misuse(`--scale is a number up to 8, not ${flags.scale}`);
  const out = flags.out ?? `${file.replace(/\.json$/i, "")}${flags.level ? `-${flags.level.replace(/[^\w.-]+/g, "-")}` : ""}.png`;
  const kind = pictureKind(out);
  const text = await textOf(file);
  const host = { ...documents, says: { confirm: "", undo: false } };
  const picture = tools.drawDiagram(host, file, text, { theme, look, level: flags.level });
  if (picture.report) return { code: 2, out: "", note: picture.report };
  const notes = [...picture.notes];
  let drawn = picture.svg;
  if (kind === ".png") {
    const fitted = tools.fittedScale(picture, scale, MOST_PIXELS);
    if (fitted < scale) notes.push(`Drawn at ${fitted.toFixed(2)} pixels to a CSS pixel, not ${scale}: it would be over ${MOST_PIXELS} pixels long.`);
    try {
      drawn = await tools.svgToPng(picture.svg, { width: picture.width, height: picture.height, scale: fitted });
    } catch (error) {
      if (!(error instanceof tools.NoRaster)) throw error;
      return { code: 1, out: "", note: `better-diagrams: ${error.message}` };
    }
  }
  save(out, drawn);
  return { code: 0, out: `${resolve(out)}\n`, note: notes.join("\n") };
}

async function compare(words, flags) {
  if (words.length !== 1) throw new Misuse("compare wants one diagram file");
  const { tools, documents } = await agentTools();
  const [file] = words;
  const theme = oneOf(flags, "theme", tools.PICTURE_THEMES);
  const out = flags.out ?? `${file.replace(/\.json$/i, "")}-layouts.png`;
  const kind = pictureKind(out);
  if (flags.pick !== undefined && flags.out !== undefined) throw new Misuse("--pick writes the diagram and draws nothing, so it takes no --out");
  const text = await textOf(file);
  const rows = flags.rows === undefined ? undefined : await textOf(flags.rows);
  if (rows !== undefined && !rows.trim()) throw new Misuse(`${flags.rows} has no rows in it`);
  const host = { ...documents, says: { confirm: "", undo: false } };
  const sheet = await tools.compareLayouts(host, file, text, { rows, theme, format: (doc) => tools.formatDiagram(resolve(file), doc) });
  if (sheet.report) return { code: 2, out: "", note: sheet.report };
  const given = flags.rows === undefined ? "" : ` --rows ${flags.rows}`;
  const lines = tools.optionLines(sheet.options, (option) => (option.pick ? `--pick ${option.letter} writes it.` : "Nothing to write."));
  if (flags.pick !== undefined) {
    const option = sheet.options.find((o) => o.letter === flags.pick.toUpperCase());
    if (!option) throw new Misuse(`--pick is ${sheet.options.map((o) => o.letter).join(", ")}, not ${flags.pick}`);
    if (option.text !== text) await rewrite(file, option.text);
    return { code: 0, out: `${resolve(file)}\n`, note: `${option.text === text ? "Left as it is" : "Written as"}: ${option.name}, ${option.width} × ${option.height}, score ${option.score}` };
  }
  let drawn = sheet.svg;
  if (kind === ".png") {
    try {
      drawn = await tools.svgToPng(sheet.svg, { width: sheet.width, height: sheet.height, scale: 1 });
    } catch (error) {
      if (!(error instanceof tools.NoRaster)) throw error;
      return { code: 1, out: "", note: [`better-diagrams: ${error.message}`, ...lines].join("\n") };
    }
  }
  save(out, drawn);
  return { code: 0, out: `${resolve(out)}\n`, note: [...lines, `To keep one: better-diagrams compare ${file}${given} --pick <letter>`].join("\n") };
}

async function stdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function build(words) {
  if (words.length !== 2) throw new Misuse("build wants a diagram file, and a file of steps (- for stdin): `better-diagrams build --help` lists them");
  const { tools, documents } = await agentTools();
  const [file, steps] = words;
  const text = await textOf(file);
  const ops = steps === "-" ? await stdin() : await textOf(steps);
  const host = { ...documents, says: { confirm: "", undo: false } };
  const result = await tools.buildDiagram(host, file, text, { ops, presentation: "marketing" }, (doc) => tools.formatDiagram(resolve(file), doc));
  if (result.text !== undefined) {
    // Somebody has it open, perhaps, and has just moved something.
    if ((await textOf(file)) !== text) throw new Misuse(`${file} changed while this was being worked out, so it wasn't written. Run it again`);
    await rewrite(file, result.text);
  }
  return { code: result.done ? 0 : 1, out: result.done ? `${resolve(file)}\n` : "", note: tools.inShell(result.report, file) };
}

/** What an import or an export had to say, a line each, and no more of them than anyone reads. */
const some = (found) => [...found.slice(0, MOST).map((line) => `  ${line}`), ...(found.length > MOST ? [`  …and ${found.length - MOST} more`] : [])];

/** `import` is a word of the language, so the function has another. */
async function bringIn(words, flags) {
  if (words.length !== 1) throw new Misuse("import wants one file");
  const { tools, documents } = await agentTools();
  const [file] = words;
  // "mindmap" is how half the world writes it.
  const as = oneOf(flags.as === "mindmap" ? { as: "mind-map" } : flags, "as", tools.OUTLINE_STYLES);
  if (as === "boxes" && flags.label !== undefined) throw new Misuse("--label names the middle of a map: boxes have none");
  if (flags.out !== undefined && extname(flags.out).toLowerCase() !== ".json") throw new Misuse(`--out is a .json, not ${flags.out}`);
  const text = await textOf(file);
  const host = { ...documents, says: { confirm: "", undo: false, into: `Say which diagram they are for: better-diagrams import ${file} --into <file.json>` } };
  if (flags.into !== undefined) {
    if ([flags.out, flags.pick, flags.as, flags.label].some((given) => given !== undefined)) throw new Misuse("--into puts numbers on the boxes of a diagram that is there: it takes no --out, --pick, --as or --label");
    const { into } = flags;
    const said = await textOf(into);
    const result = await tools.fileNumbers(host, into, said, text, { source: file, partial: !!flags.partial, howPartial: "--partial" }, (doc) => tools.formatDiagram(resolve(into), doc));
    if (result.text !== undefined) await rewrite(into, result.text);
    return { code: result.done ? 0 : result.some ? 1 : 2, out: result.done ? `${resolve(into)}\n` : "", note: result.report };
  }
  if (flags.partial) throw new Misuse("--partial goes with --into");
  const read = tools.importDiagrams(host, file, text, { as, label: flags.label });
  if (read.report) return { code: 2, out: "", note: read.report };
  let { diagrams } = read;
  const found = diagrams.map((d, i) => `${i + 1}. ${d.name} (${d.said})`);
  if (flags.pick !== undefined) {
    const nth = Number(flags.pick);
    if (!Number.isInteger(nth) || !diagrams[nth - 1]) throw new Misuse(`--pick is a number up to ${diagrams.length}, not ${flags.pick}:\n${found.join("\n")}`);
    diagrams = [diagrams[nth - 1]];
  }
  const several = diagrams.length > 1;
  if (several && flags.out !== undefined) throw new Misuse(`${file} has ${diagrams.length} diagrams, and --out is one file. Choose one with --pick:\n${found.join("\n")}`);
  // A manifest.json's own name is taken, by itself.
  const stem = file.replace(/\.[^./\\]*$/, "") + (/\.json$/i.test(file) ? "-diagram" : "");
  const outs = flags.out !== undefined ? [flags.out] : tools.fileNamesFor(stem, diagrams.map((d) => d.name), several || flags.pick !== undefined);
  const there = outs.filter((out) => existsSync(out));
  // All of them or none: half of a file brought in is no use to anyone.
  if (there.length) throw new Misuse(`${there.join(", ")} ${there.length === 1 ? "is" : "are"} there already${flags.out === undefined && !several ? ": name another with --out" : ""}`);
  for (const [i, d] of diagrams.entries()) save(outs[i], await tools.formatDiagram(resolve(outs[i]), d.doc));
  return {
    code: 0,
    out: `${outs.map((out) => resolve(out)).join("\n")}\n`,
    note: [
      ...diagrams.flatMap((d, i) => [`${several ? `${outs[i]}: ` : ""}${d.said}`, ...some(d.notes)]),
      ...(read.notes.length ? ["Not read:", ...some(read.notes)] : []),
      `To see ${several ? "one" : "it"}: better-diagrams ${outs[0]}`,
    ].join("\n"),
  };
}

/** `export` is one too. */
async function sendOut(words, flags) {
  if (words.length !== 1) throw new Misuse("export wants one diagram file");
  const { tools, documents } = await agentTools();
  const [file] = words;
  const theme = oneOf(flags, "theme", tools.PICTURE_THEMES);
  const look = oneOf(flags, "look", tools.PICTURE_LOOKS);
  if (/\.(png|svg)$/i.test(flags.out ?? "") || ["png", "svg"].includes(flags.as)) throw new Misuse(`a picture is render's to make: better-diagrams render ${file}${flags.out ? ` --out ${flags.out}` : ""}`);
  // Not a .json: that is a diagram, and this would be written over it.
  if (/\.json$/i.test(flags.out ?? "")) throw new Misuse(`${flags.out} is a .json: no format here is one`);
  const asked = { mmd: "mermaid", md: "markdown", puml: "plantuml", c4puml: "plantuml", csv: "tasks-csv", xlsx: "boundary-xlsx", excel: "boundary-xlsx", powerpoint: "pptx" }[flags.as] ?? flags.as;
  if (asked !== undefined && !tools.EXPORT_FORMATS.includes(asked)) throw new Misuse(`--as is one of ${tools.EXPORT_FORMATS.join(", ")}, not ${flags.as}`);
  const as = asked ?? (flags.out && flags.out !== "-" ? tools.formatFor(flags.out) : undefined);
  if (!as) throw new Misuse(`say the format with --as: ${tools.EXPORT_FORMATS.join(", ")}`);
  const text = await textOf(file);
  const host = { ...documents, says: { confirm: "", undo: false } };
  const made = await tools.exportDiagram(host, file, text, { as, theme, look, level: flags.level });
  if (made.report) return { code: 2, out: "", note: made.report };
  const note = made.notes.join("\n");
  if (flags.out === "-") {
    if (typeof made.data !== "string") throw new Misuse(`${made.label} isn't text: name a file with --out`);
    return { code: 0, out: made.data.endsWith("\n") ? made.data : `${made.data}\n`, note };
  }
  const out = flags.out ?? `${file.replace(/\.json$/i, "")}${flags.level ? `-${flags.level.replace(/[^\w.-]+/g, "-")}` : ""}${made.ending}`;
  // The file a schema came from may well have the name its export would.
  if (existsSync(out) && !flags.force) throw new Misuse(`${out} is there already: name another with --out, or write over it with --force`);
  save(out, made.data);
  return { code: 0, out: `${resolve(out)}\n`, note };
}

async function mcp(words) {
  if (words.length > 1) throw new Misuse("mcp works in one folder");
  const root = resolve(words[0] ?? ".");
  const { tools, documents } = await agentTools();
  if (!tools.servable(root)) throw new Misuse(words.length ? `${words[0]} isn't a folder` : `name the folder the diagrams are in (this was started in ${root})`);
  // stdout carries the protocol and nothing else: whatever a library has to say goes beside it.
  console.log = console.info = console.debug = console.error;
  if (process.stdin.isTTY) console.error(`better-diagrams mcp is a server for an agent to start, on the diagrams in ${root}. In Claude Code:\n  claude mcp add better-diagrams -- npx -y @mosphere/better-diagrams mcp ${words[0] ?? "."}`);
  const { version } = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  const home = resolve(process.env.BD_HOME ?? join(homedir(), ".better-diagrams"));
  const server = tools.folderServer({ root, home, documents, version, appDir: fileURLToPath(new URL("../app/", import.meta.url)), browse: openLink, tab: (app, path) => vscodeLink(path, { app }).url });
  await tools.serveStdio(server, process.stdin, process.stdout);
  return { code: 0, out: "" };
}

/** Resolves once the text has gone, or its reader has: `… | head` closes the pipe early, which is no error here. */
const write = (stream, text) =>
  new Promise((done, failed) => {
    const settle = (error) => (!error || error.code === "EPIPE" ? done() : failed(error));
    stream.once("error", settle);
    stream.write(text, settle);
  });

/** Run `better-diagrams <command> …argv`; answers the exit code, everything written. */
export async function runCommand(command, argv) {
  try {
    const { words, flags } = parse(command, argv);
    if (flags.help) {
      // What a step may be is the build tool's to say, so it is said from there.
      const more = command === "build" ? `\n${(await agentTools()).tools.buildHelp()}\n` : "";
      await write(process.stderr, `${usageOf(command)}\n${more}`);
      return 0;
    }
    const { code, out, note } = await { prompt, check, render, compare, build, import: bringIn, export: sendOut, mcp }[command](words, flags);
    await write(process.stdout, out);
    if (note) await write(process.stderr, `${note}\n`);
    return code;
  } catch (error) {
    if (!(error instanceof Misuse)) throw error;
    // The command's name is a folder's too, perhaps: say how to open that.
    const folder = !argv.length && existsSync(command) ? `\nTo open the ${command} here in the editor: better-diagrams ./${command}` : "";
    await write(process.stderr, `better-diagrams: ${error.message}${folder}\n${usageOf(command)}\n`);
    return 2;
  }
}
