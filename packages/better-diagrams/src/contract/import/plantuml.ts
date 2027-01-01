/**
 * import/plantuml.ts — the PlantUML this package writes, and what people write
 * of the same: a sequence diagram, a C4 diagram in its macros, and the diagrams
 * of boxes (`plantuml-boxes.ts`).
 *
 * A sequence is put in Mermaid's words, line for line, and read by that
 * reader: the two languages say the same things of it.
 */
import type { C4Level } from "../schema";
import { readC4 } from "./c4-text";
import { plantUmlTypeOf } from "./format-of";
import { Notes, UnreadableDiagram, type ImportedDiagram } from "./imported";
import { readSequence } from "./mermaid-sequence";
import { mermaidWords, shortGaps, type MermaidText } from "./mermaid-text";
import { readUmlBoxes, readUmlClasses, readUmlStates, readUmlTables, readUmlTree, type UmlText } from "./plantuml-boxes";
import { lookup } from "../lookup";

const WHO = /^(participant|actor|boundary|control|entity|database|collections|queue)\s+(?:"([^"]*)"\s+as\s+(\S+)|(\S+)\s+as\s+"([^"]*)"|"([^"]*)"|(\S+)(?:\s+as\s+(\S+))?)\s*(<<[^>]*>>)?\s*(?:order\s+\d+)?\s*(#\S+)?$/i;
const SENT = /^("[^"]*"|[^\s"<>\-[\]]+|\[|\?)?\s*((?:<<?|\/|\\|o|x)?-(?:\[[^\]]*\])?(?:left|right|up|down)?-?(?:>>?|\/\/?|\\\\?|x|o)?(?:\]|\?)?)\s*("[^"]*"|[^\s":\]]+|\])?\s*(\+\+|--|\*\*|!!)?\s*(?:#\w+)?\s*(?::\s*([\s\S]*))?$/;

/** PlantUML's others, by what follows "@start": nothing here is the like of them, or nothing reads them yet. */
const OTHERS: Readonly<Record<string, string>> = {
  gantt: "Gantt chart", json: "JSON tree", yaml: "YAML tree", salt: "wireframe", ditaa: "ditaa drawing", dot: "Graphviz drawing", chen: "Chen diagram", nwdiag: "network diagram", ebnf: "grammar", regex: "regular expression", latex: "formula", math: "formula", board: "board", files: "file list", chronology: "timeline", timing: "timing diagram",
};
/** Steps in the activity diagram's own words, which are a program and not boxes joined by lines. */
const ACTIVITY = /^(?::[^:]*;|start$|stop$|if\s*\(.*\)\s*(?:then|is|equals)\b|repeat$|fork$|while\s*\()/i;

/** Read the first diagram there is in a PlantUML file. */
export function readPlantUml(source: string): ImportedDiagram {
  const notes = new Notes();
  const lines = source.replace(/\r\n?/g, "\n").replace(/\/'[\s\S]*?'\//g, (s) => s.replace(/[^\n]/g, " ")).split("\n");
  const start = lines.findIndex((l) => /^\s*@start/.test(l));
  const end = lines.findIndex((l, i) => i > start && /^\s*@end/.test(l));
  const all = lines.slice(start + 1, end < 0 ? undefined : end).flatMap((l, i) => (l.trim() ? [{ text: l.trim(), line: start + 2 + i, indent: /^\s*/.exec(l)![0].length }] : []));
  const rows = all.flatMap((r) => (r.text.startsWith("'") ? [] : [{ ...r, text: shortGaps(r.text) }]));
  const comments = all.filter((r) => r.text.startsWith("'")).map((r) => ({ text: r.text.slice(1).trim(), line: r.line }));
  const uml: UmlText = { rows, comments, notes };
  if (lines.filter((l) => /^\s*@start/.test(l)).length > 1) notes.add("There is more than one diagram in the file: this is the first");
  const other = lookup(OTHERS, /^\s*@start(\w+)/.exec(lines[start] ?? "")?.[1]?.toLowerCase());
  if (other) throw new UnreadableDiagram(`a PlantUML ${other} can't be read here`, start + 1);
  const type = plantUmlTypeOf(lines.slice(Math.max(start, 0)).join("\n"));
  if (type === "classes") return readUmlClasses(uml);
  if (type === "tables") return readUmlTables(uml);
  if (type === "states") return readUmlStates(uml);
  if (type === "boxes") return readUmlBoxes(uml);
  if (type === "mindmap" || type === "wbs") return readUmlTree(uml, type === "wbs");
  if (type === "c4") {
    const include = rows.map((r) => /C4_(Context|Container|Component|Deployment|Dynamic)/i.exec(r.text)?.[1]?.toLowerCase()).find(Boolean);
    const level = (["context", "container", "component"] as const).find((l) => l === include) as C4Level | undefined;
    return readC4({ rows, comments, notes, what: "C4 diagram in PlantUML", ...(level ? { level } : {}) });
  }
  if (rows.some((r) => ACTIVITY.test(r.text))) throw new UnreadableDiagram("a PlantUML activity diagram can't be read here: it is written as steps, and not as boxes and lines");
  return readUmlSequence(rows, comments, notes);
}

/** A participant's line: its id, its name, and what it is where that isn't a plain one. */
function declared(m: RegExpExecArray): { id: string; label: string; kind?: string } {
  const [, kind, l1, id1, id2, l2, both, bare, as, stereotype] = m;
  const id = id1 ?? (l2 !== undefined ? id2! : (as ?? both ?? bare!));
  const what = /external/i.test(stereotype ?? "") ? "external" : /^(?:database|queue|collections)$/i.test(kind!) ? kind!.toLowerCase() : undefined;
  return { id, label: l1 ?? l2 ?? both ?? bare!, ...(what ? { kind: what } : {}) };
}

function readUmlSequence(rows: ReadonlyArray<{ text: string; line: number }>, said: ReadonlyArray<{ text: string; line: number }>, notes: Notes): ImportedDiagram {
  const out: Array<{ text: string; line: number; indent: number }> = [];
  const comments: Array<{ text: string; line: number }> = [...said];
  const kinds: string[] = [];
  let title: string | undefined;
  let note: { head: string; words: string[]; line: number; ends: RegExp } | undefined;
  let found = false;
  const last: { from?: string; to?: string } = {};
  const busy: string[] = [];
  const say = (text: string, line: number) => out.push({ text, line, indent: 0 });
  const idOf = (raw: string) => raw.replace(/^"(.*)"$/, "$1").trim();
  // A backslash is written as two of them, where one would begin a new line.
  const words = (raw: string) => raw.replace(/;/g, "#59;").replace(/\\([\\n])/g, (_, c: string) => (c === "n" ? "<br/>" : "#92;"));
  for (const { text: row, line } of rows) {
    if (note) {
      if (note.ends.test(row)) {
        say(`${note.head}: ${note.words.join("<br/>")}`, note.line);
        note = undefined;
      } else note.words.push(words(row));
      continue;
    }
    let m = WHO.exec(row);
    if (m) {
      const { id, label, kind } = declared(m);
      say(`${/^actor$/i.test(m[1]!) ? "actor" : "participant"} ${id} as ${words(label)}`, line);
      if (kind) kinds.push(`${id}=${kind}`);
      found = true;
      continue;
    }
    m = /^title\s+(.+)$/i.exec(row);
    if (m) {
      title = mermaidWords(words(m[1]!));
      continue;
    }
    m = /^(alt|else|opt|loop|par|break|critical|group|end)\b\s*(.*)$/i.exec(row);
    if (m && !SENT.test(row)) {
      const word = m[1]!.toLowerCase();
      if (word === "group") notes.add("A group round messages is an \"opt\" frame here", line);
      if (word === "end" && /^box/i.test(m[2]!)) say("end", line);
      else say(`${word === "group" ? "opt" : word} ${words(m[2]!)}`.trim(), line);
      continue;
    }
    if (/^box\b/i.test(row)) {
      say("box x", line);
      continue;
    }
    m = /^[rh]?note\s+(left|right|over)\s*(?:of\s+)?([^:#]*?)\s*(?:#\w+)?\s*(?::\s*(.*))?$/i.exec(row);
    if (m) {
      const about = m[2]!.split(",").map(idOf).filter(Boolean).join(",") || (m[1]!.toLowerCase() === "left" ? last.from : last.to) || "";
      const head = `Note ${m[1]!.toLowerCase()}${/^over$/i.test(m[1]!) ? "" : " of"} ${about}`;
      if (m[3] === undefined) note = { head, words: [], line, ends: /^end\s*(?:note|rnote|hnote)$/i };
      else say(`${head}: ${words(m[3])}`, line);
      continue;
    }
    m = /^ref\s+over\s+([^:]+?)\s*(?::\s*(.*))?$/i.exec(row);
    if (m) {
      const over = m[1]!.replace(/\s*#\w+$/, "").split(",").map(idOf).filter(Boolean);
      // Over three it names each: the first and the last say as much.
      const head = `Note over ${over.length > 1 ? `${over[0]},${over[over.length - 1]}` : over[0]}: ref`;
      if (m[2] === undefined) note = { head, words: [], line, ends: /^end\s*ref$/i };
      else say(`${head}: ${words(m[2])}`, line);
      continue;
    }
    // Made with its type and its name, as it would be declared.
    m = /^create\s+(.+)$/i.exec(row);
    if (m) {
      const as = WHO.exec(m[1]!);
      if (!as) say(`create participant ${idOf(m[1]!.split(/\s/)[0]!)}`, line);
      else {
        const { id, label, kind } = declared(as);
        say(`create ${/^actor$/i.test(as[1]!) ? "actor" : "participant"} ${id} as ${words(label)}`, line);
        if (kind) kinds.push(`${id}=${kind}`);
      }
      continue;
    }
    m = /^(activate|deactivate|destroy)\s+(\S+)/i.exec(row);
    if (m) {
      // Mermaid ends one before the message that does it, and PlantUML after: said as what has just happened.
      if (/^destroy$/i.test(m[1]!)) comments.push({ text: `ends: ${idOf(m[2]!)}`, line });
      else say(`${m[1]!.toLowerCase()} ${idOf(m[2]!)}`, line);
      continue;
    }
    if (/^autonumber\b/i.test(row)) {
      say("autonumber", line);
      continue;
    }
    m = /^return\b\s*(.*)$/i.exec(row);
    if (m && last.from && last.to) {
      say(`${last.to}-->>${last.from}: ${words(m[1]!)}`, line);
      if (busy.length) say(`deactivate ${busy.pop()}`, line);
      continue;
    }
    if (/^(?:==|\.\.\.|\|\||skinparam|hide|show|!|header|footer|scale|autoactivate|legend|endlegend|newpage)/i.test(row)) {
      if (/^(?:==|\.\.\.|newpage)/i.test(row)) notes.add("A divider or a delay isn't brought in", line);
      continue;
    }
    m = SENT.exec(row);
    if (m && /-/.test(m[2]!)) {
      const [, left = "[", arrow, right = "]", act, what = ""] = m;
      found = true;
      const bare = arrow!.replace(/\[[^\]]*\](?=-|>|$)/, "").replace(/left|right|up|down/, "").replace(/[\]?]$/, "");
      const dashed = /--/.test(bare);
      const back = /^<|^[/\\]/.test(bare) && !/[>]$/.test(bare);
      const open = />>$|^<<|\/\/|\\\\/.test(bare);
      const outside = (name: string) => name === "[" || name === "]" || name === "?";
      const [from, to] = back ? [right, left] : [left, right];
      if (outside(from) || outside(to)) {
        // "[-> A" comes from nowhere drawn; "A ->]" goes there.
        const style = open && dashed ? " (async)" : dashed ? " (reply)" : "";
        comments.push({ text: `${outside(from) ? "found" : "lost"}${style}: ${outside(from) ? "?" : idOf(from)} -> ${outside(to) ? "?" : idOf(to)} : ${words(what)}`, line });
        continue;
      }
      [last.from, last.to] = [idOf(from), idOf(to)];
      if (act === "**") say(`create participant ${last.to}`, line);
      say(`${last.from}${open ? (dashed ? "--)" : "-)") : dashed ? "-->>" : "->>"}${last.to}: ${words(what)}`, line);
      if (act === "++") (say(`activate ${last.to}`, line), busy.push(last.to));
      if (act === "!!") comments.push({ text: `ends: ${last.to}`, line });
      if (act === "--") (say(`deactivate ${last.from}`, line), busy.pop());
      continue;
    }
    notes.add(`Couldn't read "${row.slice(0, 60)}"`, line);
  }
  if (!found) throw new UnreadableDiagram("nothing in it could be read: of PlantUML's diagrams, sequences, classes, use cases, components, states, tables, mind maps, work breakdowns and C4 can be");
  if (kinds.length) comments.push({ text: `kind: ${kinds.join(", ")}`, line: 1 });
  const text: MermaidText = { type: "sequenceDiagram", head: "", line: 1, body: "", rows: out, comments, notes, ...(title ? { title } : {}) };
  return { ...readSequence(text), what: "PlantUML sequence diagram" };
}
