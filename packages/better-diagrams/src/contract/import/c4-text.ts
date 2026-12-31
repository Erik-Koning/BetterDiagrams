/**
 * import/c4-text.ts — a C4 diagram written as macros, which PlantUML and
 * Mermaid both read: `Person(ada, "Ada")`, `Rel(ada, app, "Uses", "HTTPS")`.
 */
import type { C4Level } from "../schema";
import { NODE_STATUSES } from "../schema";
import { cssColor } from "./css-colors";
import { counted, type ImportedDiagram, type Notes } from "./imported";
import { madeOf, mermaidWords, unslashed } from "./mermaid-text";

const CALL = /^(\w+)\s*\(([\s\S]*)\)\s*(\{)?\s*$/;

/** A macro's arguments: in their order, and by name (`$tags="v2"`). */
function argumentsOf(text: string): { list: string[]; named: Record<string, string> } {
  const list: string[] = [];
  const named: Record<string, string> = {};
  for (const part of text.match(/(?:"(?:[^"\\]|\\.)*"|\((?:[^()]*)\)|[^,"(])+/g) ?? []) {
    const m = /^\s*(?:\$?(\w+)\s*=\s*)?([\s\S]*?)\s*$/.exec(part)!;
    const said = mermaidWords(unslashed(m[2]!).replace(/\\"/g, "'")).replace(/\n/g, " ");
    if (m[1] && (part.trim().startsWith("$") || /^\s*\w+\s*=\s*"/.test(part))) named[m[1]!.toLowerCase()] = said;
    else list.push(m[1] ? mermaidWords(part) : said);
  }
  return { list, named };
}

const BOUNDARIES: ReadonlySet<string> = new Set(["enterprise_boundary", "system_boundary", "container_boundary", "boundary"]);
const RUNS: ReadonlySet<string> = new Set(["deployment_node", "node", "node_l", "node_r", "deployment_node_l", "deployment_node_r"]);

export interface C4Source {
  rows: ReadonlyArray<{ text: string; line: number }>;
  /** What is said beside the macros: this package's own remarks are taken back. */
  comments?: ReadonlyArray<{ text: string; line: number }>;
  notes: Notes;
  level?: C4Level;
  title?: string;
  description?: string;
  what: string;
}

/** Whether a line is one of C4's macros. */
export const isC4Call = (row: string): boolean => /^(?:Person|System|Container|Component|Enterprise_Boundary|Boundary|Deployment_Node|Node|Rel|BiRel|RelIndex)\w*\s*\(/.test(row);

/** Read C4 macros, a row each. */
export function readC4({ rows, comments = [], notes, level, title, description, what }: C4Source): ImportedDiagram {
  interface Element {
    id: string;
    label: string;
    kind: string;
    parentId: string | null;
    description?: string;
    status?: string;
    tags?: string[];
    url?: string;
    fillColor?: string;
    color?: string;
  }
  const elements = new Map<string, Element>();
  const edges: Array<Record<string, unknown>> = [];
  const open: string[] = [];
  for (const { text: row, line } of rows) {
    if (row === "}") {
      open.pop();
      continue;
    }
    let m = /^title\s+(.+)$/.exec(row);
    if (m) {
      title ??= mermaidWords(unslashed(m[1]!));
      continue;
    }
    m = /^(?:rectangle|node|component|cloud|artifact)\s+"([^"]*)"\s+as\s+(\w+)/.exec(row);
    if (m) {
      elements.set(m[2]!, { id: m[2]!, label: m[1]!, kind: "icon", parentId: open[open.length - 1] ?? null });
      continue;
    }
    m = CALL.exec(row);
    const macro = m?.[1]?.toLowerCase() ?? "";
    if (!m || (!isC4Call(row) && !/^update/i.test(macro))) {
      // How it is laid out, dressed and explained is this editor's to do.
      if (!/^(?:!|skinparam|scale|hide|show|left to right|top to bottom|layout_|lay_|show_|add\w*tag|set\w*|legend|\{|'|@)/i.test(row)) notes.add(`Couldn't read "${row.slice(0, 60)}"`, line);
      continue;
    }
    const { list, named } = argumentsOf(m[2]!);
    const parentId = open[open.length - 1] ?? null;
    if (/^(?:bi)?rel/.test(macro)) {
      const args = macro === "relindex" ? list.slice(1) : list;
      const [from, to] = [args[0] ?? named.from ?? "", args[1] ?? named.to ?? ""];
      const numbered = /^(\d+)\.\s*([\s\S]*)$/.exec(args[2] ?? named.label ?? "");
      const seq = macro === "relindex" ? Number(list[0]) : numbered ? Number(numbered[1]) : undefined;
      const back = /^rel_back/.test(macro);
      if (args[4] ?? named.descr) notes.add("What a relationship says beside its label and its technology isn't brought in", line);
      if (named.link) notes.add("A relationship's link isn't brought in", line);
      const tech = args[3] ?? named.techn;
      edges.push({
        id: `r${edges.length + 1}`,
        source: back ? to : from,
        target: back ? from : to,
        label: numbered ? numbered[2]! : (args[2] ?? named.label ?? ""),
        ...(tech ? { tech } : {}),
        ...(seq ? { seq } : {}),
        ...(macro.startsWith("birel") ? { direction: "both" } : {}),
      });
      continue;
    }
    if (/^update/.test(macro)) {
      const el = elements.get(list[0] ?? "");
      if (macro === "updateelementstyle" && el) {
        const [fill, stroke] = [cssColor(named.bgcolor), cssColor(named.bordercolor)];
        if (fill) el.fillColor = fill;
        if (stroke) el.color = stroke;
      }
      continue;
    }
    const [id = "", label = "", ...rest] = list;
    if (named.sprite) notes.add("A picture on a box isn't brought in", line);
    const worn = (named.tags ?? "").split("+").map((tag) => tag.trim()).filter(Boolean);
    const status = worn.find((tag) => (NODE_STATUSES as readonly string[]).includes(tag));
    const tags = worn.filter((tag) => tag !== status);
    const marks = { ...(status ? { status } : {}), ...(tags.length ? { tags } : {}), ...(named.link ? { url: named.link } : {}) };
    if (BOUNDARIES.has(macro) || RUNS.has(macro)) {
      const runs = RUNS.has(macro);
      const about = [rest[0] ?? named.type, rest[1] ?? named.descr].filter((s) => s && !/^(?:system|container|enterprise|boundary)$/i.test(s)).join(", ");
      elements.set(id, { id, label: label || id, kind: runs ? "uml-node-frame" : "group", parentId, ...(about ? { description: about } : {}), ...marks });
      if (m[3]) open.push(id);
      continue;
    }
    const outside = /_ext$/.test(macro);
    const base = macro.replace(/_ext$/, "");
    const kind = base === "person" ? "actor" : base.endsWith("db") ? "database" : base.endsWith("queue") ? "queue" : outside ? "external" : base === "system" ? "system" : "service";
    // A container says what it is built with, then what it does; a person and a system only the second.
    const about = (base.startsWith("container") || base.startsWith("component") ? [rest[0] ?? named.techn, rest[1] ?? named.descr] : [rest[0] ?? named.descr]).filter(Boolean).join(". ");
    elements.set(id, { id, label: label || id, kind, parentId, ...(about ? { description: about } : {}), ...marks });
  }
  for (const e of edges) for (const id of [e.source, e.target] as string[]) if (!elements.has(id)) elements.set(id, { id, label: id, kind: "service", parentId: null });
  const made = madeOf({ comments: [...comments], notes, ...(title ? { title } : {}), ...(description ? { description } : {}) }, { nodes: [...elements.values()], edges });
  const doc = { ...made, meta: { ...made.meta, ...(level ? { level } : {}) } };
  const frames = [...elements.values()].filter((e) => e.kind === "group" || e.kind === "uml-node-frame").length;
  return { kind: "architecture", doc, what, said: counted(["box", elements.size - frames], ["group", frames], ["line", edges.length]), notes: notes.list };
}
