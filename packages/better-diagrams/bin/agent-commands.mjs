/**
 * `better-diagrams prompt` and `better-diagrams check` — for an agent, or a CI
 * job, that writes diagrams without the editor: the format to write, and what
 * the editor would make of a file once it is written. Neither changes anything,
 * and neither needs the built editor, only the contract.
 *
 *   better-diagrams prompt [architecture | tasks | sequence]
 *       The system prompt the editor gives its own AI, on stdout.
 *         --clouds aws,azure,gcp   teach those clouds' components too
 *         --methods idef0,dfd      and those methods' (README, Diagramming methods)
 *         --kinds a,b              and node kinds of your own
 *         --no-geometry            elements only: the editor lays them out
 *
 *   better-diagrams check <file.json>...
 *       What the editor would drop or change in each file as it opens and saves
 *       it: a line to a box that isn't there, a misspelt key, a kind that isn't
 *       built in. Exits 1 when there is any, 2 for a file that isn't a diagram.
 *         --kinds a,b, --icons a,b   your own, so not a mistake
 *         --json                     as JSON
 */
import { existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";

export const COMMANDS = ["prompt", "check"];

export const COMMAND_USAGE = [
  "better-diagrams prompt [architecture | tasks | sequence] [--clouds aws,azure,gcp] [--methods <a,b>] [--kinds <a,b>] [--no-geometry]",
  "better-diagrams check <file.json>... [--kinds <a,b>] [--icons <a,b>] [--json]",
];

/** How many of a file's findings are printed: past this a file wants rewriting, not a list. `--json` has them all. */
const MOST = 40;

const FLAGS = {
  prompt: { lists: ["clouds", "methods", "kinds"], switches: ["no-geometry", "help"] },
  check: { lists: ["kinds", "icons"], switches: ["json", "help"] },
};

/** A bad command line: said on stderr, exit 2. */
class Misuse extends Error {}

function parse(command, argv) {
  const { lists, switches } = FLAGS[command];
  const words = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "-h") flags.help = true;
    else if (!arg.startsWith("--")) words.push(arg);
    else {
      const [, key, given] = /^--([^=]*)(?:=(.*))?$/s.exec(arg);
      if (switches.includes(key) && given === undefined) flags[key] = true;
      else if (lists.includes(key)) {
        const value = given ?? argv[(i += 1)];
        if (!value || value.startsWith("--")) throw new Misuse(`--${key} wants a value`);
        flags[key] = value.split(",").map((word) => word.trim()).filter(Boolean);
      }
      // A misspelt flag must not pass for one that was never given.
      else throw new Misuse(switches.includes(key) ? `--${key} takes no value` : `no flag --${key}`);
    }
  }
  return { words, flags };
}

const quoted = (words) => words.map((word) => `"${word}"`).join(", ");

function prompt(contract, words, flags) {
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
  if (type === "sequence" && (clouds || methods || kinds || flags["no-geometry"])) throw new Misuse("a sequence has one prompt: it takes no flags");
  return {
    code: 0,
    out: `${contract.buildDiagramPrompt({ type, clouds, methods, kinds, geometry: flags["no-geometry"] ? false : undefined })}\n`,
    // Beside the prompt, not in it, so `> prompt.txt` holds the prompt alone.
    note: "Where this says to respond with JSON, write that JSON to the diagram's .json file. Then: better-diagrams check <file.json>",
  };
}

/** One file: what the editor would drop or change in it, or why it can't say. */
async function look(contract, file, known) {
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
    if (Array.isArray(raw?.participants)) return { file, type: "sequence", issues: contract.validateSequenceReport(raw).issues, unknown: { kinds: [], icons: [] } };
    if (!Array.isArray(raw?.nodes)) return { file, error: 'isn\'t a diagram: one has a "nodes" list, or a "participants" list for a sequence' };
    const { kinds, icons, options } = contract.ownVocabulary(raw, known);
    return { file, type: "architecture", issues: contract.validateTemplateReport(raw, options).issues, unknown: { kinds, icons } };
  } catch (error) {
    return { file, error: `can't be read as a diagram: ${error.message}` };
  }
}

function lines({ file, error, issues, unknown }) {
  if (error) return [`${file} ${error.replace(/\.$/, "")}.`];
  const found = [
    ...issues.map(({ path, message }) => `${path || "/"}: ${message}`),
    ...unknown.kinds.map((kind) => `Kind "${kind}" isn't one of Better Diagrams' own: an editor that wasn't given it saves a plain service in its place.`),
    ...unknown.icons.map((icon) => `Icon "${icon}" isn't one of Better Diagrams' own: an editor that wasn't given it drops it.`),
  ];
  if (!found.length) return [`${file}: fine. The editor keeps all of it.`];
  return [
    `${file}: the editor would drop or change ${found.length === 1 ? "one thing" : `${found.length} things`}:`,
    ...found.slice(0, MOST).map((line) => `  ${line}`),
    ...(found.length > MOST ? [`  …and ${found.length - MOST} more (--json lists them all)`] : []),
  ];
}

async function check(contract, words, flags) {
  if (!words.length) throw new Misuse("check wants a diagram file");
  const reports = await Promise.all(words.map((file) => look(contract, file, { knownKinds: flags.kinds ?? [], knownIcons: flags.icons ?? [] })));
  const bad = (r) => !r.error && r.issues.length + r.unknown.kinds.length + r.unknown.icons.length > 0;
  const own = { kinds: [...new Set(reports.flatMap((r) => r.unknown?.kinds ?? []))], icons: [...new Set(reports.flatMap((r) => r.unknown?.icons ?? []))] };
  const hints = Object.entries(own).flatMap(([what, found]) => (found.length ? [`If ${quoted(found)} ${found.length === 1 ? "is" : "are"} your own, pass --${what} ${found.join(",")}`] : []));
  return {
    code: reports.some((r) => r.error) ? 2 : reports.some(bad) ? 1 : 0,
    out: flags.json ? `${JSON.stringify(reports.map((r) => ({ ...r, ok: !r.error && !bad(r) })), null, 2)}\n` : `${reports.flatMap(lines).join("\n")}\n`,
    note: hints.join("\n"),
  };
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
      await write(process.stderr, `usage: ${COMMAND_USAGE[COMMANDS.indexOf(command)]}\n`);
      return 0;
    }
    const contract = await import(new URL("../dist/contract.js", import.meta.url).href).catch((error) => {
      throw new Misuse(error?.code === "ERR_MODULE_NOT_FOUND" ? "the package is not built: run `npm run build` at the repo root first" : `couldn't load the package: ${error?.message ?? error}`);
    });
    const { code, out, note } = await (command === "prompt" ? prompt : check)(contract, words, flags);
    await write(process.stdout, out);
    if (note) await write(process.stderr, `${note}\n`);
    return code;
  } catch (error) {
    if (!(error instanceof Misuse)) throw error;
    // The command's name is a folder's too, perhaps: say how to open that.
    const folder = !argv.length && existsSync(command) ? `\nTo open the ${command} here in the editor: better-diagrams ./${command}` : "";
    await write(process.stderr, `better-diagrams: ${error.message}${folder}\nusage: ${COMMAND_USAGE[COMMANDS.indexOf(command)]}\n`);
    return 2;
  }
}
