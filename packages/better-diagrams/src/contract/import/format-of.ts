/**
 * import/format-of.ts — which format a text is in, told by looking at it.
 *
 * Apart from the readers (`read.ts`), which an editor only fetches once there
 * is something for them to read: this much it needs to know of whatever is
 * pasted or dropped on it.
 */
import { isDbtManifest } from "./dbt";
import { looksLikePeopleCsv } from "./people-csv";
import { isNumberTable } from "./numbers-csv";
import { hasTaskColumns, looksLikeTaskCsv } from "./task-csv";
import { lookup } from "../lookup";

/** Every format there is a reader for, with what its files are called. */
export const DIAGRAM_FORMATS = [
  { id: "mermaid", label: "Mermaid", extensions: ["mmd", "mermaid"] },
  { id: "plantuml", label: "PlantUML", extensions: ["puml", "plantuml", "iuml", "pu"] },
  { id: "bpmn", label: "BPMN 2.0", extensions: ["bpmn", "bpmn2"] },
  { id: "archimate", label: "ArchiMate exchange file", extensions: ["xml", "archimate"] },
  { id: "dbml", label: "DBML", extensions: ["dbml"] },
  { id: "prisma", label: "Prisma schema", extensions: ["prisma"] },
  { id: "sql", label: "SQL schema", extensions: ["sql", "ddl"] },
  { id: "dbt", label: "dbt manifest", extensions: [] },
  { id: "tasks", label: "Task list (CSV)", extensions: ["csv", "tsv"] },
  { id: "people", label: "People list (CSV)", extensions: [] },
  { id: "markdown", label: "Markdown with diagrams in it", extensions: ["md", "markdown", "mdx"] },
] as const;
export type DiagramFormat = (typeof DIAGRAM_FORMATS)[number]["id"];

/** Mermaid's types there is a reader for (`mermaid.ts`), as each is written, in small letters. */
const MERMAID_READ: ReadonlySet<string> = new Set(["flowchart", "flowchart-elk", "graph", "sequencediagram", "classdiagram", "classdiagram-v2", "erdiagram", "statediagram", "statediagram-v2", "gantt", "mindmap", "ishikawa-beta", "ishikawa", "quadrantchart", "journey", "wardley-beta", "wardley", "architecture-beta", "architecture", "c4context", "c4container", "c4component", "c4dynamic", "c4deployment"]);

/** Mermaid's other types, by what each is called: nothing here is the like of them. */
export const MERMAID_OTHERS: Readonly<Record<string, string>> = {
  pie: "pie chart", gitgraph: "git graph", timeline: "timeline", sankey: "Sankey diagram", xychart: "XY chart", block: "block diagram", packet: "packet diagram", kanban: "kanban board", requirementdiagram: "requirement diagram", zenuml: "ZenUML diagram", radar: "radar chart", treemap: "treemap", venn: "Venn diagram", treeview: "tree view",
};

/** Past the front matter, then a line at a time past remarks and empty ones: each line is read in one way only, or a long gap takes for ever. */
const TYPE = /^(?:---[ \t]*\n[\s\S]*?\n[ \t]*---[ \t]*\n)?(?:[^\S\n]*(?:%%[^\n]*)?\n)*[^\S\n]*([A-Za-z][\w-]*)/;
export const mermaidTypeOf = (text: string) => TYPE.exec(text.replace(/^\uFEFF?\s*/, "").replace(/\r\n?/g, "\n").replace(/%%\{[\s\S]*?\}%%/g, "%%"))?.[1]?.toLowerCase() ?? "";

// Here and below, `[^\S\n]*` for a line's indent and not `\s*`: that would also take the empty lines
// before it, over again from each of them, and a text with a long gap in it would take minutes.

/** Whether a text starts as a Mermaid diagram does. "graph" alone is a word: it has to say which way. */
export function looksLikeMermaid(text: string): boolean {
  const type = mermaidTypeOf(text);
  if (type === "graph") return /^[^\S\n]*graph\s*(?:(?:TB|TD|BT|RL|LR)\b|;|$)/m.test(text);
  // "journey", "block", "pie" may open a sentence; a diagram has a line of its own for it.
  if (/^(?:journey|architecture|wardley|ishikawa|pie|timeline|block|packet|kanban|radar|venn|treemap|sankey|gantt|mindmap)$/.test(type)) return new RegExp(`^[^\\S\\n]*${type}\\s*(?:$|;|title\\b|showData\\b)`, "im").test(text);
  return MERMAID_READ.has(type) || lookup(MERMAID_OTHERS, type.replace(/-beta$/, "")) !== undefined;
}

export const looksLikePlantUml = (text: string): boolean => /^[^\S\n]*@start(?:uml|c4|mindmap|wbs)\b/m.test(text);

/** What PlantUML draws a text as: it goes by what is in it, and has no word for it at the top but for a few. */
export type PlantUmlType = "sequence" | "c4" | "classes" | "tables" | "states" | "boxes" | "mindmap" | "wbs";
export function plantUmlTypeOf(text: string): PlantUmlType {
  const start = /^[^\S\n]*@start(\w+)/m.exec(text);
  if (start?.[1] === "mindmap" || start?.[1] === "wbs") return start[1];
  const said = text.slice(start?.index ?? 0).replace(/\n[^\S\n]*@end[\s\S]*$/, "").replace(/\/'[\s\S]*?'\//g, "").replace(/^[^\S\n]*'.*$/gm, "");
  if (/^[^\S\n]*(?:!include\s.*C4|(?:Person|System|Container|Component|Rel|Boundary|Deployment)\w*\s*\()/im.test(said)) return "c4";
  // What is said in a line isn't what the line is.
  const bare = said.replace(/"[^"\n]*"/g, '""').replace(/^([^:\n]*):.*$/gm, (line, before: string) => (/[-.]/.test(before) ? before : line));
  // Words that only a sequence has: they settle it, whatever its participants are called.
  if (/^[^\S\n]*(?:participant\s|activate\s|deactivate\b|autonumber\b|ref\s+over\s)/im.test(bare)) return "sequence";
  // A line that starts with who it is from isn't a box, though somebody be called "file" or "state".
  const has = (re: RegExp) => re.test(bare.replace(/^[ \t]*[\w.]+[ \t]*[<o*x|\\/]*[-.]+[^\n]*$/gm, (line) => line.replace(/^[ \t]*[\w.]+/, "_")));
  if (has(/^[^\S\n]*(?:entity|table)\b[^\n]*\{\s*$/im) || has(/[}|][o|](?:--|\.\.)|(?:--|\.\.)[o|][{|]/)) return "tables";
  if (has(/^[^\S\n]*state\s+\S/im) || has(/\[\*\]\s*-|->\s*\[\*\]/)) return "states";
  if (has(/^[^\S\n]*(?:abstract\s+class|abstract|class|enum|annotation|object)\s+\S/im) || has(/^[^\S\n]*interface\s[^\n]*\{\s*$/im)) return "classes";
  if (has(/^[^\S\n]*(?:usecase|component|node|artifact|package|folder|cloud|storage|rectangle|frame|card|agent|file|interface)\b[^\n]*/im) || has(/^[^\S\n]*(?:\([^()\n]+\)|\[[^\]\n]+\]\s*(?:as\b|[-.<*o]|$)|\(\)\s*\S)/m) || has(/[-.]>?[^\S\n]*(?:\([^()\n]+\)|\[[^\]\n]+\])[^\S\n]*$/m)) return "boxes";
  if (has(/<\|[-.]|[-.]\|>|\*--|--\*|\so--|--o\s/)) return "classes";
  return "sequence";
}

export const looksLikeBpmnXml = (text: string): boolean => /<(?:\w+:)?definitions\b[^>]*omg\.org\/spec\/BPMN/i.test(text.slice(0, 20_000));

/** An ArchiMate model, in the exchange file or in Archi's own: that one is known to say what to do about it. */
export const looksLikeArchimateXml = (text: string): boolean => /<(?:[\w-]+:)?model\b[^>]*(?:opengroup\.org\/xsd\/archimate|archimatetool\.com\/archimate)/i.test(text.slice(0, 20_000));

/** Whether a text is DBML: a table or a reference as only it writes one. */
export const looksLikeDbml = (text: string): boolean =>
  /^[^\S\n]*Table\s+(?:"[^"\n]+"|[\p{L}\p{N}_]+)(?:\.(?:"[^"\n]+"|[\p{L}\p{N}_]+))?(?:\s+as\s+\S+)?\s*(?:\[[^\]]*\])?\s*\{/imu.test(text) && !/\bCREATE\s+TABLE\b/i.test(text);

export const looksLikePrisma = (text: string): boolean => /^[^\S\n]*(?:model|view)\s+\w+\s*\{\s*$/m.test(text) && /^[^\S\n]*\w+\s+(?:String|Int|BigInt|Float|Decimal|Boolean|DateTime|Json|Bytes)\b/m.test(text);

/** Whether text reads as a DDL script: it creates or alters a table somewhere. */
export function looksLikeSqlDdl(text: string): boolean {
  const head = text.trimStart();
  if (head.startsWith("{") || head.startsWith("[")) return false;
  // A table name followed by its column list, or a key added to a table —
  // not prose that happens to say "create a table for users".
  return (
    /\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:[A-Za-z_]+\s+){0,3}TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[^\s(]+\s*\(/i.test(text) ||
    /\bALTER\s+TABLE\s+(?:ONLY\s+)?[^\s(]+\s+(?:WITH\s+\w+\s+)?ADD\b/i.test(text)
  );
}

export interface Block {
  language: string;
  text: string;
  /** The line of the file its first line is on. */
  line: number;
  heading?: string;
}

/** What a fenced block is, by the word after its fence. */
const LANGUAGES: Readonly<Record<string, DiagramFormat>> = { mermaid: "mermaid", mmd: "mermaid", plantuml: "plantuml", puml: "plantuml", uml: "plantuml", dbml: "dbml", prisma: "prisma", sql: "sql", ddl: "sql", postgresql: "sql", mysql: "sql", bpmn: "bpmn", archimate: "archimate" };

/** The fenced blocks of a Markdown text, ``` or ~~~, and Azure DevOps' own `::: mermaid`. */
export function blocksOf(markdown: string): Block[] {
  const out: Block[] = [];
  let heading: string | undefined;
  let open: { fence: string; indent: number; block: Block; rows: string[] } | undefined;
  markdown.replace(/\r\n?/g, "\n").split("\n").forEach((row, i) => {
    if (open) {
      const said = row.trim();
      const closes = open.fence === ":::" ? said === ":::" : said.startsWith(open.fence) && !said.replace(/^[`~]+/, "").trim();
      if (!closes) {
        // A block in a list is indented with it.
        open.rows.push(row.slice(0, open.indent).trim() ? row : row.slice(open.indent));
        return;
      }
      open.block.text = open.rows.join("\n");
      out.push(open.block);
      open = undefined;
      return;
    }
    const fence = /^(\s*(?:(?:[-*+]|\d+[.)])\s+|>\s?)*)(`{3,}|~{3,}|:::)\s*\{?\.?([\w+-]*)/.exec(row);
    if (fence) {
      open = { fence: fence[2]!, indent: fence[1]!.length, rows: [], block: { language: fence[3]!.toLowerCase(), text: "", line: i + 2, ...(heading ? { heading } : {}) } };
      return;
    }
    const said = /^#{1,6}\s+(\S.*)$/.exec(row)?.[1]!.trimEnd();
    // A heading may be closed as it is opened, a space after its words.
    const words = said?.replace(/#+$/, "") ?? "";
    if (said) heading = (/\s$/.test(words) ? words : said).trim().replace(/!?\[([^\][]*)\]\([^()]*\)/g, "$1").replace(/[*_`]+/g, "").trim();
  });
  return out;
}

export const diagramIn = (block: Block): DiagramFormat | null => lookup(LANGUAGES, block.language) ?? (block.language ? null : formatOf(block.text));

/** What a text is, by what it says and not by its name. */
function formatOf(text: string): DiagramFormat | null {
  if (looksLikeMermaid(text)) return "mermaid";
  if (looksLikePlantUml(text)) return "plantuml";
  if (looksLikeBpmnXml(text)) return "bpmn";
  if (looksLikeArchimateXml(text)) return "archimate";
  if (looksLikeDbml(text)) return "dbml";
  if (looksLikePrisma(text)) return "prisma";
  if (looksLikeSqlDdl(text)) return "sql";
  if (looksLikePeopleCsv(text)) return "people";
  if (looksLikeTaskCsv(text)) return "tasks";
  return null;
}

export const extensionOf = (name: string) => /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? "";

/** Whether a text is JSON, or begins as it: `{"…`, `[{`, `["…`. A list of [links](…) or of [x] boxes isn't. */
export const beginsAsJson = (text: string) => /^\uFEFF?\s*(?:\{\s*(?:["}]|$)|\[\s*(?:\{|"))/.test(text);

/** A text with one way to end a line: a pattern that starts at each would run on over the ends it doesn't know. */
export const oneLineEnd = (text: string) => text.replace(/\r\n?|[\u2028\u2029]/g, "\n");

/**
 * Which format a text is in, or null for one that is none of them: a diagram
 * of this editor's own, a list, prose. The file's extension decides where it
 * says something; otherwise what the text looks like.
 */
export function diagramFormatOf(source: string, name = ""): DiagramFormat | null {
  const text = oneLineEnd(source);
  const by = DIAGRAM_FORMATS.find((f) => (f.extensions as readonly string[]).includes(extensionOf(name)))?.id;
  // Every other kind of XML is called .xml too.
  if (by === "archimate" && !looksLikeArchimateXml(text)) return formatOf(text);
  // A table is of tasks, unless it is one of people: a name, and who they report to.
  if (by === "tasks" && looksLikePeopleCsv(text)) return "people";
  // Or of numbers about something else, which are for a diagram that is there already.
  if (by === "tasks" && !hasTaskColumns(text) && isNumberTable(text)) return null;
  if (by && by !== "markdown") return by;
  if (/^\s*\{/.test(text)) {
    // Only a manifest says this, and parsing a big one twice is a second lost.
    if (!/"dbt_schema_version"/.test(text)) return null;
    try {
      return isDbtManifest(JSON.parse(text)) ? "dbt" : null;
    } catch {
      return null;
    }
  }
  const blocks = blocksOf(text);
  if (blocks.some((b) => diagramIn(b))) return "markdown";
  return by === "markdown" ? null : formatOf(text);
}

/**
 * Which of the two documents a text would become, or null when a page holds
 * some of each, or it is in none of the formats.
 */
export function kindOfText(text: string, format: DiagramFormat | null = diagramFormatOf(text)): "architecture" | "sequence" | null {
  if (!format) return null;
  if (format === "mermaid") return mermaidTypeOf(text) === "sequencediagram" ? "sequence" : "architecture";
  if (format === "plantuml") return plantUmlTypeOf(text) === "sequence" ? "sequence" : "architecture";
  if (format !== "markdown") return "architecture";
  const kinds = new Set(blocksOf(text).flatMap((b) => (diagramIn(b) ? [kindOfText(b.text, diagramIn(b))] : [])));
  return kinds.size === 1 ? [...kinds][0]! : null;
}
