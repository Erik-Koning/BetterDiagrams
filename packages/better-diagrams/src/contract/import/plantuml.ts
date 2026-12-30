/**
 * import/plantuml.ts — the PlantUML this package writes, and what people write
 * of the same: a sequence diagram, and a C4 diagram in its macros.
 *
 * A sequence is put in Mermaid's words, line for line, and read by that
 * reader: the two languages say the same things of it.
 */
import type { C4Level } from "../schema";
import { isC4Call, readC4 } from "./c4-text";
import { Notes, UnreadableDiagram, type ImportedDiagram } from "./imported";
import { readSequence } from "./mermaid-sequence";
import { mermaidWords, type MermaidText } from "./mermaid-text";

const WHO = /^(participant|actor|boundary|control|entity|database|collections|queue)\s+(?:"([^"]*)"\s+as\s+(\S+)|(\S+)\s+as\s+"([^"]*)"|"([^"]*)"|(\S+)(?:\s+as\s+(\S+))?)\s*(<<[^>]*>>)?\s*(?:order\s+\d+)?\s*(#\S+)?$/i;
const SENT = /^("[^"]*"|[^\s"<>\-[\]]+|\[|\?)?\s*((?:<<?|\/|\\|o|x)?-(?:\[[^\]]*\])?(?:left|right|up|down)?-?(?:>>?|\/\/?|\\\\?|x|o)?(?:\]|\?)?)\s*("[^"]*"|[^\s":\]]+|\])?\s*(\+\+|--|\*\*|!!)?\s*(?:#\w+)?\s*(?::\s*([\s\S]*))?$/;

/** Read the first diagram there is in a PlantUML file. */
export function readPlantUml(source: string): ImportedDiagram {
  const notes = new Notes();
  const all = source.replace(/\r\n?/g, "\n").replace(/\/'[\s\S]*?'\//g, (s) => s.replace(/[^\n]/g, " ")).split("\n");
  const start = all.findIndex((l) => /^\s*@start/.test(l));
  const end = all.findIndex((l, i) => i > start && /^\s*@end/.test(l));
  const rows = all.slice(start + 1, end < 0 ? undefined : end).flatMap((l, i) => {
    const text = l.trim();
    return text && !text.startsWith("'") ? [{ text, line: start + 2 + i }] : [];
  });
  if (all.filter((l) => /^\s*@start/.test(l)).length > 1) notes.add("There is more than one diagram in the file: this is the first");
  if (rows.some((r) => isC4Call(r.text))) {
    const include = rows.map((r) => /C4_(Context|Container|Component|Deployment|Dynamic)/i.exec(r.text)?.[1]?.toLowerCase()).find(Boolean);
    const level = (["context", "container", "component"] as const).find((l) => l === include) as C4Level | undefined;
    return readC4({ rows, notes, what: "C4 diagram in PlantUML", ...(level ? { level } : {}) });
  }
  return readUmlSequence(rows, notes);
}

function readUmlSequence(rows: ReadonlyArray<{ text: string; line: number }>, notes: Notes): ImportedDiagram {
  const out: Array<{ text: string; line: number; indent: number }> = [];
  const comments: Array<{ text: string; line: number }> = [];
  const kinds: string[] = [];
  let title: string | undefined;
  let note: { head: string; words: string[]; line: number } | undefined;
  let found = false;
  const last: { from?: string; to?: string } = {};
  const busy: string[] = [];
  const say = (text: string, line: number) => out.push({ text, line, indent: 0 });
  const idOf = (raw: string) => raw.replace(/^"(.*)"$/, "$1").trim();
  const words = (raw: string) => raw.replace(/\\n/g, "<br/>").replace(/;/g, "#59;");
  for (const { text: row, line } of rows) {
    if (note) {
      if (/^end\s*(?:note|rnote|hnote)$/i.test(row)) {
        say(`${note.head}: ${note.words.join("<br/>")}`, note.line);
        note = undefined;
      } else note.words.push(words(row));
      continue;
    }
    let m = WHO.exec(row);
    if (m) {
      const [, kind, l1, id1, id2, l2, both, bare, as, stereotype] = m;
      const id = id1 ?? (l2 !== undefined ? id2! : (as ?? both ?? bare!));
      const label = l1 ?? l2 ?? both ?? bare!;
      say(`${/^actor$/i.test(kind!) ? "actor" : "participant"} ${id} as ${words(label)}`, line);
      if (/external/i.test(stereotype ?? "")) kinds.push(`${id}=external`);
      else if (/^(?:database|queue|collections)$/i.test(kind!)) kinds.push(`${id}=${kind!.toLowerCase()}`);
      found = true;
      continue;
    }
    m = /^title\s+(.+)$/i.exec(row);
    if (m) {
      title = mermaidWords(m[1]!);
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
      if (m[3] === undefined) note = { head, words: [], line };
      else say(`${head}: ${words(m[3])}`, line);
      continue;
    }
    m = /^(activate|deactivate|destroy|create)\s+(?:(?:participant|actor)\s+)?(\S+)/i.exec(row);
    if (m) {
      const word = m[1]!.toLowerCase();
      say(word === "create" ? `create participant ${idOf(m[2]!)}` : `${word} ${idOf(m[2]!)}`, line);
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
    if (/^(?:==|\.\.\.|\|\||skinparam|hide|show|!|header|footer|scale|autoactivate|legend|endlegend|newpage|ref\b)/i.test(row)) {
      if (/^(?:==|\.\.\.|ref\b|newpage)/i.test(row)) notes.add("A divider, a delay or a reference isn't brought in", line);
      continue;
    }
    m = SENT.exec(row);
    if (m && /-/.test(m[2]!)) {
      const [, left = "[", arrow, right = "]", act, said = ""] = m;
      found = true;
      const bare = arrow!.replace(/\[[^\]]*\](?=-|>|$)/, "").replace(/left|right|up|down/, "").replace(/[\]?]$/, "");
      const dashed = /--/.test(bare);
      const back = /^<|^[/\\]/.test(bare) && !/[>]$/.test(bare);
      const open = />>$|^<<|\/\/|\\\\/.test(bare);
      const outside = (name: string) => name === "[" || name === "]" || name === "?";
      const [from, to] = back ? [right, left] : [left, right];
      if (outside(from) || outside(to)) {
        // "[-> A" comes from nowhere drawn; "A ->]" goes there.
        comments.push({ text: `${outside(from) ? "found" : "lost"}: ${outside(from) ? "?" : idOf(from)} -> ${outside(to) ? "?" : idOf(to)} : ${words(said)}`, line });
        continue;
      }
      [last.from, last.to] = [idOf(from), idOf(to)];
      say(`${last.from}${open ? (dashed ? "--)" : "-)") : dashed ? "-->>" : "->>"}${last.to}: ${words(said)}`, line);
      if (act === "++") (say(`activate ${last.to}`, line), busy.push(last.to));
      if (act === "--") (say(`deactivate ${last.from}`, line), busy.pop());
      continue;
    }
    notes.add(`Couldn't read "${row.slice(0, 60)}"`, line);
  }
  if (!found) throw new UnreadableDiagram("of PlantUML's diagrams, only sequence and C4 ones can be read");
  if (kinds.length) comments.push({ text: `kind: ${kinds.join(", ")}`, line: 1 });
  const text: MermaidText = { type: "sequenceDiagram", head: "", line: 1, body: "", rows: out, comments, notes, ...(title ? { title } : {}) };
  return { ...readSequence(text), what: "PlantUML sequence diagram" };
}
