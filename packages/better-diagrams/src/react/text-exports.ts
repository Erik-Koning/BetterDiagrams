/**
 * text-exports.ts — a diagram in each of the formats of text-formats.ts.
 */
import { dataDictionary, dictionaryCsv, dictionaryMarkdown } from "../contract/dictionary";
import { renderTemplateToArchimate } from "../contract/export/archimate-xml";
import { renderTemplateToBpmn } from "../contract/export/bpmn-xml";
import { renderTemplateToDbml } from "../contract/export/dbml";
import { renderTemplateToSql } from "../contract/export/sql-ddl";
import { hotspotCsv, hotspotView } from "../contract/hotspots";
import type { DiagramTemplate } from "../contract/schema";
import { levelView } from "../contract/scope";
import type { SequenceTemplate } from "../contract/sequence";
import { taskReportMarkdown, tasksCsv } from "../contract/task-report";
import { peopleCsv } from "../contract/import/people-csv";
import { threatsCsv, threatsMarkdown } from "../contract/threats";
import { renderTemplateToMermaid } from "./mermaid";
import { renderTemplateToPlantUml } from "./plantuml";
import { renderSequenceToMermaid, renderSequenceToPlantUml } from "./sequence-text";
import type { SequenceTextFormatId, TextFormatId } from "./text-formats";
import { isFrameKind, oneLine } from "./text-level";

/** A heading, with nothing in it that Markdown would read as more. */
const heading = (depth: number, words: string) => `${"#".repeat(Math.min(depth, 6))} ${oneLine(words).replace(/([\\`*_[\]<>#])/g, "\\$1")}`;
const fenced = (mermaid: string) => ["```mermaid", mermaid.trimEnd(), "```"];
const titleOf = (doc: { meta?: { title?: unknown } }, name: string) => (typeof doc.meta?.title === "string" && doc.meta.title.trim()) || name;
/** What a person wrote, as a paragraph: a `#` or a `-` of theirs at the start of a line isn't a heading or a list of the page's. */
const prose = (words: unknown): string[] => (typeof words === "string" && words.trim() ? ["", words.trim().replace(/^(\s*)([#>+-]|\d+[.)])(?=\s)/gm, "$1\\$2")] : []);

/**
 * A page: the diagram as it opens, then the inside of every box that has one,
 * under a heading as deep as it is, and what threatens it, as a table.
 */
export function renderTemplateToMarkdown(template: DiagramTemplate, name = "Diagram", containerKinds?: readonly string[]): string {
  const frame = (kind: string) => isFrameKind(kind) || !!containerKinds?.includes(kind);
  const lines = [heading(1, titleOf(template, name)), ...prose(template.meta?.description), "", ...fenced(renderTemplateToMermaid(template))];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const n of template.nodes) {
      if ((n.parentId ?? null) !== parent || seen.has(n.id)) continue;
      seen.add(n.id);
      if (!template.nodes.some((c) => c.parentId === n.id)) continue;
      // What is in a frame is on the picture the frame is on.
      if (frame(n.kind as string)) walk(n.id, depth);
      else {
        lines.push("", heading(depth, n.label || n.id), ...prose(n.description), "", ...fenced(renderTemplateToMermaid(levelView(template, n.id, containerKinds))));
        walk(n.id, depth + 1);
      }
    }
  };
  walk(null, 2);
  const threats = template.settings?.threats === "hide" ? "" : threatsMarkdown(template);
  if (threats) lines.push("", heading(2, "Threats"), "", threats);
  return `${lines.join("\n")}\n`;
}

/** A sequence diagram as a page. */
export const renderSequenceToMarkdown = (template: SequenceTemplate, name = "Diagram"): string =>
  `${[heading(1, titleOf(template, name)), ...prose(template.meta?.description), "", ...fenced(renderSequenceToMermaid(template))].join("\n")}\n`;

/** `template` as text. `name` is what to call one that has no title; `level`, for a ranking, the box to rank the inside of. */
export function writeText(format: TextFormatId, template: DiagramTemplate, name: string, containerKinds?: readonly string[], level?: string): string {
  switch (format) {
    case "mermaid":
      return renderTemplateToMermaid(template);
    case "markdown":
      return renderTemplateToMarkdown(template, name, containerKinds);
    case "c4puml":
      return renderTemplateToPlantUml(template);
    case "bpmn":
      return renderTemplateToBpmn(template);
    case "archimate":
      return renderTemplateToArchimate(template, containerKinds);
    case "sql":
      return renderTemplateToSql(template);
    case "dbml":
      return renderTemplateToDbml(template);
    case "tasks-md":
      return taskReportMarkdown(template);
    case "tasks-csv":
      return tasksCsv(template);
    case "people-csv":
      return peopleCsv(template);
    case "threats-csv":
      return threatsCsv(template);
    case "hotspots-csv":
      return hotspotCsv(hotspotView(template, { ...(containerKinds ? { containerKinds } : {}), ...(level ? { focusId: level } : {}) }));
    case "dictionary-md":
      return dictionaryMarkdown(dataDictionary(template), `${titleOf(template, name)} — data dictionary`);
    case "dictionary-csv":
      return dictionaryCsv(dataDictionary(template));
  }
}

export function writeSequenceText(format: SequenceTextFormatId, template: SequenceTemplate, name: string): string {
  return format === "mermaid" ? renderSequenceToMermaid(template) : format === "markdown" ? renderSequenceToMarkdown(template, name) : renderSequenceToPlantUml(template);
}
