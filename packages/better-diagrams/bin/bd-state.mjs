#!/usr/bin/env node
/**
 * bd-state — report progress on a diagram's elements without rewriting it,
 * from any agent or script that can run a command.
 *
 *   bd-state set <file> <patch.json | ->   Apply a state patch: only the nodes it
 *                                           names change, each change joins the
 *                                           diagram's history (see state-patch.ts).
 *   bd-state heartbeat <file> <id>…         Stamp running elements as alive.
 *   bd-state fix <file>                     Heal damaged JSON and repair what the
 *                                           editor would, and write it back. A box
 *                                           without a position is left without one,
 *                                           and a kind or an icon this package
 *                                           doesn't know is kept, and listed.
 *   bd-state history <file> [id]            Print the run history, newest first.
 *
 *   --by agent:<name>   Who is reporting (set, heartbeat). Default: agent:cli.
 *   --json              Answer as JSON.
 *
 * A patch an agent may not apply — a person's approval, a person-only gate, a
 * node someone moved on since (`expect`) — is refused node by node, with why;
 * the exit code is 1 when anything was refused. The file is replaced whole,
 * atomically, so a reader never sees half of it.
 */
import { readFile, rename, writeFile } from "node:fs/promises";

// A reader that has seen enough, as `head` has, closes the pipe: that is no failure.
process.stdout.on("error", (error) => {
  if (error.code !== "EPIPE") throw error;
  process.exit();
});

const contract = await import(new URL("../dist/contract.js", import.meta.url).href).catch((error) => {
  console.error(
    error?.code === "ERR_MODULE_NOT_FOUND"
      ? "bd-state: the package is not built — run `npm run build` in packages/better-diagrams first."
      : `bd-state: couldn't load the package: ${error?.message ?? error}`,
  );
  process.exit(2);
});
const { applyStatePatchToText, keepUnplaced, ownVocabulary, parseLlmJsonReport, validateTemplate, validateTemplateReport } = contract;

const USAGE = `Usage:
  bd-state set <file> <patch.json | ->  [--by agent:<name>] [--json]
  bd-state heartbeat <file> <id>…       [--by agent:<name>] [--json]
  bd-state fix <file>                   [--json]
  bd-state history <file> [id]          [--json]`;

const args = process.argv.slice(2);
const flags = {};
const positional = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--json") flags.json = true;
  else if (a === "--help" || a === "-h") flags.help = true;
  else if (a === "--by") flags.by = args[++i];
  else if (a.startsWith("--by=")) flags.by = a.slice(5);
  else if (a.startsWith("-") && a !== "-") {
    console.error(`bd-state: no flag ${a}\n${USAGE}`);
    process.exit(2);
  } else positional.push(a);
}
const [command, file, ...rest] = positional;
if (flags.help || !command || !file) {
  console.log(USAGE);
  process.exit(flags.help ? 0 : 2);
}

const say = (value, text) => console.log(flags.json ? JSON.stringify(value, null, 2) : text);

async function stdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function writeAtomically(path, text) {
  const temp = `${path}.bd-state-${process.pid}.tmp`;
  await writeFile(temp, text);
  await rename(temp, path);
}

const text = await readFile(file, "utf8").catch((error) => {
  console.error(`bd-state: can't read ${file}: ${error.message}`);
  process.exit(2);
});

if (command === "set" || command === "heartbeat") {
  let patch;
  if (command === "heartbeat") {
    if (!rest.length) {
      console.error("bd-state heartbeat: name the elements still running.");
      process.exit(2);
    }
    patch = { heartbeat: rest };
  } else {
    const source = rest[0];
    if (!source) {
      console.error("bd-state set: give the patch as a file, or - to read it from stdin.");
      process.exit(2);
    }
    const raw = source === "-" ? await stdin() : await readFile(source, "utf8");
    try {
      patch = JSON.parse(raw);
    } catch (error) {
      console.error(`bd-state set: the patch isn't valid JSON: ${error.message}`);
      process.exit(2);
    }
  }
  if (flags.by && patch && typeof patch === "object" && !patch.by) patch.by = flags.by;
  if (patch && typeof patch === "object" && !patch.by && command === "set") patch.by = "agent:cli";
  let result;
  try {
    result = applyStatePatchToText(text, patch);
  } catch (error) {
    console.error(`bd-state: ${error.message}`);
    process.exit(2);
  }
  if (result.doc !== text) await writeAtomically(file, result.doc);
  const lines = [];
  if (result.applied.length) lines.push(`Updated ${result.applied.join(", ")}; ${result.events.length} change(s) joined the history.`);
  const stamped = command === "heartbeat" ? rest.filter((id) => !result.refused.some((r) => r.node === id)) : [];
  if (stamped.length) lines.push(`Stamped ${stamped.join(", ")} as alive.`);
  for (const r of result.refused) lines.push(`Refused ${r.node}: ${r.reason}`);
  if (!lines.length) lines.push("Nothing to change: each value was already as given.");
  say({ applied: result.applied, refused: result.refused, events: result.events }, lines.join("\n"));
  process.exitCode = result.refused.length ? 1 : 0;
} else if (command === "fix") {
  let raw;
  let healed = false;
  let cutOff = false;
  try {
    raw = JSON.parse(text);
  } catch {
    try {
      ({ value: raw, truncated: cutOff } = parseLlmJsonReport(text));
      healed = true;
    } catch (error) {
      console.error(`bd-state fix: ${file} isn't valid JSON and couldn't be repaired: ${error.message}`);
      process.exit(2);
    }
  }
  let report;
  let own;
  try {
    own = ownVocabulary(raw);
    report = validateTemplateReport(raw, own.options);
  } catch (error) {
    console.error(`bd-state fix: ${file} isn't an architecture diagram or a task flow: ${error.message}`);
    process.exit(2);
  }
  const fixed = `${JSON.stringify(keepUnplaced(report.template, raw), null, 2)}\n`;
  if (fixed !== text) await writeAtomically(file, fixed);
  const lines = [fixed === text ? `${file} needed no repair.` : `Repaired ${file}${healed ? " (its JSON was damaged and was healed first)" : ""}.`];
  if (cutOff) lines.push("- The file ended before the diagram did: whatever came after that is missing, so check nothing is lost.");
  for (const issue of report.issues) lines.push(`- ${issue.path || "/"}: ${issue.message}`);
  for (const note of own.notes) lines.push(`- ${note}`);
  say({ changed: fixed !== text, healed, truncated: cutOff, issues: report.issues, kept: { kinds: own.kinds, icons: own.icons } }, lines.join("\n"));
} else if (command === "history") {
  let events = [];
  try {
    events = validateTemplate(JSON.parse(text)).events ?? [];
  } catch (error) {
    console.error(`bd-state history: ${error.message}`);
    process.exit(2);
  }
  const shown = (rest[0] ? events.filter((e) => e.node === rest[0]) : events).slice().reverse();
  say(
    shown,
    shown.length
      ? shown
          .map((e) => `${e.at}  ${e.node}  ${e.by ?? ""}  ${Object.entries(e.set).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(" ")}`)
          .join("\n")
      : "No history yet.",
  );
} else {
  console.log(USAGE);
  process.exit(2);
}
