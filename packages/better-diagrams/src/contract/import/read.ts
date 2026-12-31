/**
 * import/read.ts — one way in for everything written in another format.
 *
 * A file dropped on the editor, a block pasted into it, `better-diagrams
 * import` and an agent's tool all come here, so a format one of them reads,
 * they all read. A Markdown file may hold several diagrams: each comes back,
 * named by the heading it is under.
 */
import type { SchemaImport } from "./table-model";
import { importArchimateXml } from "./archimate-xml";
import { importBpmnXml } from "./bpmn-xml";
import { importDbml } from "./dbml";
import { importDbt } from "./dbt";
import { DIAGRAM_FORMATS, beginsAsJson, blocksOf, diagramFormatOf, diagramIn, extensionOf, oneLineEnd, type DiagramFormat } from "./format-of";
import { counted, DEEPEST, TOO_DEEP, UnreadableDiagram, type ImportedDiagram, type ImportNote } from "./imported";
import { importMermaid } from "./mermaid";
import { importPeopleCsv } from "./people-csv";
import { readPlantUml } from "./plantuml";
import { importPrisma } from "./prisma";
import { importSqlDdl } from "./sql-ddl";
import { importTaskCsv } from "./task-csv";

export { DIAGRAM_FORMATS, diagramFormatOf, type DiagramFormat };

export interface DiagramsRead {
  format: DiagramFormat;
  /** What was read, in the file's order: several from Markdown, or from a model with several views. */
  diagrams: ImportedDiagram[];
  /** Blocks of a Markdown file that couldn't be. */
  unread: ImportNote[];
}

function tables(what: string, { template, warnings, stats }: SchemaImport): ImportedDiagram {
  if (!template.nodes.some((n) => n.kind === "table")) throw new UnreadableDiagram("no tables could be read from it");
  const skipped = stats.skipped ? [{ message: `${stats.skipped} other statement${stats.skipped === 1 ? "" : "s"} (settings, grants, indexes, functions…) skipped` }] : [];
  const defaults = stats.defaults ? [{ message: `The default value of ${stats.defaults === 1 ? "one column" : `${stats.defaults} columns`} isn't brought in` }] : [];
  return { kind: "architecture", doc: template, what, said: counted(["table", stats.tables], ["key", stats.foreignKeys]), notes: [...warnings, ...defaults, ...skipped] };
}

function readOne(format: DiagramFormat, text: string, title: string | undefined): ImportedDiagram {
  const read = readIt(format, text, title);
  // A heading alone, or one with nothing under it that could be read, isn't a diagram to open.
  if (!("nodes" in read.doc ? read.doc.nodes.length : read.doc.participants.length)) throw new UnreadableDiagram(read.notes[0]?.message ?? `there is nothing in this ${read.what}`, read.notes[0]?.line);
  return read;
}

function readIt(format: DiagramFormat, text: string, title: string | undefined): ImportedDiagram {
  const named = title ? { title } : {};
  switch (format) {
    case "mermaid":
      return importMermaid(text);
    case "plantuml":
      return readPlantUml(/^[ \t]*@start/m.test(text) ? text : `@startuml\n${text}\n@enduml`);
    case "bpmn":
      return importBpmnXml(text, named);
    case "archimate":
      return importArchimateXml(text, named)[0]!;
    case "dbml":
      return tables("DBML schema", importDbml(text, named));
    case "prisma":
      return tables("Prisma schema", importPrisma(text, named));
    case "sql":
      return tables("SQL schema", importSqlDdl(text, named));
    case "dbt":
      // Every one of them is called manifest.json: the project in it has the name.
      return tables("dbt manifest", importDbt({ manifest: JSON.parse(text) }));
    case "people":
      return importPeopleCsv(text, named);
    default: {
      const { template, warnings, stats } = importTaskCsv(text, named);
      if (!stats.tasks) throw new UnreadableDiagram("no tasks could be read from it");
      return { kind: "architecture", doc: template, what: "task list", said: counted(["task", stats.tasks], ["link", stats.links], ["group", stats.groups]), notes: warnings };
    }
  }
}

/** "order-process_v2.mmd" as a title: "Order process v2". */
export function titleFrom(name: string): string | undefined {
  const stem = name
    .replace(/^.*[\\/]/, "")
    .replace(/\.[^.]*$/, "")
    .replace(/[-_\s]+/g, " ")
    .trim();
  return stem ? stem.replace(/^./u, (c) => c.toUpperCase()) : undefined;
}

/**
 * Everything a text has to draw. Throws `UnreadableDiagram` when it is in none
 * of the formats, or names one and doesn't hold together as it. `name` is the
 * file it came from: its extension helps, and it names what has no title.
 */
export function readDiagrams(text: string, { name = "" }: { name?: string } = {}): DiagramsRead {
  const read = readAll(text, name);
  for (const d of read.diagrams) if (d.kind !== "sequence" && deepest(d.doc.nodes) > DEEPEST) throw new UnreadableDiagram(TOO_DEEP);
  return read;
}

function deepest(nodes: readonly { id: string; parentId?: string | null }[]): number {
  const parent = new Map(nodes.map((n) => [n.id, n.parentId ?? undefined]));
  const depth = new Map<string, number>();
  let most = 0;
  for (const { id } of nodes) {
    const path: string[] = [];
    let at: string | undefined = id;
    // Each is counted once; one that is its own ancestor ends where it began.
    while (at !== undefined && parent.has(at) && !depth.has(at)) {
      depth.set(at, 0);
      path.push(at);
      at = parent.get(at);
    }
    let d = at === undefined ? 0 : (depth.get(at) ?? 0);
    while (path.length) depth.set(path.pop()!, (d += 1));
    most = Math.max(most, d);
  }
  return most;
}

function readAll(source: string, name: string): DiagramsRead {
  const format = diagramFormatOf(source, name);
  // In JSON a line of its own kind may stand in a name.
  const text = format === "dbt" ? source : oneLineEnd(source);
  if (!format) {
    if (beginsAsJson(text)) throw new UnreadableDiagram("it is JSON, and not a whole diagram: one that was cut short, or something else");
    if (extensionOf(name).startsWith("m")) throw new UnreadableDiagram("there is no diagram in it: a block that starts with ```mermaid, for one");
    throw new UnreadableDiagram(`it isn't in a format this reads: ${DIAGRAM_FORMATS.map((f) => f.label).join(", ")}`);
  }
  const title = titleFrom(name);
  if (format === "archimate") return { format, diagrams: importArchimateXml(text, title ? { title } : {}), unread: [] };
  if (format !== "markdown") return { format, diagrams: [{ ...(title ? { name: title } : {}), ...readOne(format, text, title) }], unread: [] };
  const diagrams: ImportedDiagram[] = [];
  const unread: ImportNote[] = [];
  const blocks = blocksOf(text).flatMap((b) => {
    const is = diagramIn(b);
    return is ? [{ ...b, is }] : [];
  });
  for (const [i, { is, text: said, line, heading }] of blocks.entries()) {
    const under = heading ?? (blocks.length > 1 && title ? `${title} ${i + 1}` : title);
    try {
      const read = readOne(is, said, under);
      const notes = read.notes.map((n) => (n.line ? { ...n, line: n.line + line - 1 } : n));
      diagrams.push({ ...read, notes, ...(under ? { name: under } : {}) });
    } catch (err) {
      if (!(err instanceof Error)) throw err;
      const at = err instanceof UnreadableDiagram && err.line ? err.line : 1;
      unread.push({ line: line + at - 1, message: err.message.replace(/^line \d+: /, "") });
    }
  }
  if (!diagrams.length) throw new UnreadableDiagram(unread[0]?.message ?? "there is no diagram in it", unread[0]?.line);
  // Two blocks under one heading need two names.
  const seen = new Map<string, number>();
  for (const d of diagrams) {
    if (!d.name) continue;
    const n = (seen.get(d.name) ?? 0) + 1;
    seen.set(d.name, n);
    if (n > 1) d.name = `${d.name} ${n}`;
  }
  return { format, diagrams, unread };
}

/** A note as one line of words. */
export const noteText = (note: ImportNote): string => (note.line ? `line ${note.line}: ${note.message}` : note.message);
