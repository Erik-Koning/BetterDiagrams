/**
 * numbers-in.ts — a spreadsheet's numbers onto the boxes of a diagram's file,
 * as the editor's Hotspots → From a CSV… puts them there. Nobody is looking
 * at a preview here, so a table with a row that matches nothing changes
 * nothing until it is said to go ahead without it.
 *
 * Pure: a host's import command wraps it, and writes the file.
 */
import { applyNumbers, numbersAllRead, numbersNotes, readNumbers } from "../contract/import/numbers-csv";
import { resolveRegistry } from "../react/registry";
import { plainJson } from "../disk/format";
import { isDiagram } from "../disk/store";
import { readForBuilding, withUnplaced } from "./build";
import { startWords } from "./check";
import { count, type AgentHost } from "./host";

export interface NumbersRequest {
  /** What the table is called: "services.csv". */
  source?: string;
  /** Bring in what matches, though some of it doesn't. */
  partial?: boolean;
  /** How this host says that: "partial: true", "--partial"; empty where it asks. */
  howPartial?: string;
}

/** The new text of the file when anything changed, and what to tell whoever asked. */
export interface NumbersResult {
  text?: string;
  report: string;
  /** Whether what was asked was done, though the file may have had the numbers already. */
  done: boolean;
  /** How many columns of it went in. */
  columns?: number;
  /** Not done, and `partial` would do the rest of it. */
  some?: boolean;
}

/** Put the numbers in `table` on the boxes of the diagram in `text`, the file `name`. */
export async function fileNumbers(
  host: AgentHost,
  name: string,
  text: string,
  table: string,
  { source = "the table", partial = false, howPartial = "partial: true" }: NumbersRequest = {},
  format: (doc: unknown) => string | Promise<string> = plainJson,
): Promise<NumbersResult> {
  const none = (report: string): NumbersResult => ({ report, done: false });
  try {
    const raw: unknown = JSON.parse(text);
    if (isDiagram(raw) && host.kindOf(raw) === "sequence") return none(`${name} is a sequence diagram: it has no boxes to give numbers to.`);
  } catch {
    // Said below, with how to repair it.
  }
  const read = readForBuilding(host, name, text);
  if ("report" in read) return none(read.report);
  const numbers = readNumbers(table, read.doc, resolveRegistry(host.registry));
  if (!numbers) return none(`Nothing was changed in ${name}: ${source} has no column of numbers beside one of names. It takes a row for each box, by its id or name, under a line of headings.`);
  const notes = numbersNotes(numbers);
  if (!numbers.matched) return none([`Nothing was changed in ${name}: no row of ${source} names a box in it, by id or by name.`, ...notes.map((n) => `- ${n}`)].join("\n"));
  if (!numbersAllRead(numbers) && !partial) {
    const report = [
      `Nothing was changed in ${name}: ${numbers.matched} of the ${count(numbers.rows, "row")} in ${source} ${numbers.matched === 1 ? "names" : "name"} a box in it, and not everything could be placed:`,
      ...notes.map((n) => `- ${n}`),
      ...(howPartial ? [`Correct the table, or bring in the rest without them: ${howPartial}.`] : []),
    ].join("\n");
    return { report, done: false, some: true };
  }
  const { template, ids, left } = applyNumbers(read.doc, numbers);
  const kept = numbers.columns.filter((c) => c.values.size && !left.includes(c.label));
  const doc = host.validateDoc("architecture", template, read.own.options);
  const said = [
    `Numbers from ${source} in ${name}:`,
    ...kept.map((c, i) => `- ${c.label}: ${count(c.values.size, "box", "boxes")}${c.id ? (c.changes ? (c.changes === c.values.size ? ", changed" : `, ${c.changes} of them changed`) : ", as they were") : `, a new number (${ids[i]})`}`),
    ...left.map((label) => `- ${label}: not brought in. The diagram has something else of that name, or no room for another number.`),
    ...(notes.length ? ["Left out:", ...notes.map((n) => `- ${n}`)] : []),
  ];
  const start = startWords(host, doc, ids[0]);
  if (start) said.push(start);
  if (!read.doc.settings?.shade && ids.length) said.push(`settings.shade { "by": "${ids[0]}" } shades the boxes by it, with a key.`);
  const written = await format(withUnplaced(doc, read));
  if (written !== text && host.says.undo) said.push("The person can take it all back with one Undo.");
  return { ...(written === text ? {} : { text: written }), report: said.join("\n"), done: true, columns: kept.length };
}

