/**
 * text-formats.ts — the formats a diagram is written in as text, for a file, a
 * README or another tool: one list, so that the editors' Export menu, `better-
 * diagrams export`, the agent tools and VS Code all offer the same.
 *
 * What each is called and when there is something to write. The writers
 * themselves are in text-exports.ts, which an editor loads when one is asked for.
 */
import { GATEWAYS } from "../contract/bpmn-elements";
import { storesFields } from "../contract/coverage";
import { hasTables } from "../contract/export/tables";
import { hasPeople } from "../contract/import/people-csv";
import type { DiagramTemplate } from "../contract/schema";
import type { SequenceTemplate } from "../contract/sequence";
import { isWorkItem } from "../contract/tasks";
import { hasThreats } from "../contract/threats";
import { hasNumbers } from "../contract/numbers";

export interface TextFormat {
  label: string;
  hint: string;
  /** What the file's name ends with, after the diagram's own: ".mmd", "-tasks.csv". */
  ending: string;
  type: string;
  /** Takes the whole document, whatever is on screen. */
  whole?: boolean;
  /** Whether this diagram has anything to write, and what is missing when it hasn't. */
  needs?: { has(template: DiagramTemplate): boolean; what: string };
}

const GATEWAY_KINDS: ReadonlySet<string> = new Set([...Object.values(GATEWAYS), "decision"]);
const stores = { has: (t: DiagramTemplate) => t.nodes.some(storesFields), what: "boxes with fields" };
const tables = { has: hasTables, what: "tables with columns" };
const tasks = { has: (t: DiagramTemplate) => t.nodes.some(isWorkItem), what: "tasks" };

/** By the key of their exporter, for an architecture document. */
export const TEXT_FORMATS = {
  mermaid: { label: "Mermaid (.mmd)", hint: "Paste into Markdown or a wiki", ending: ".mmd", type: "text/plain" },
  markdown: { label: "Markdown with Mermaid (.md)", hint: "A page with a diagram for each level, for a README or a wiki", ending: ".md", type: "text/markdown", whole: true },
  c4puml: { label: "PlantUML (.puml)", hint: "Classes, tables, states, use cases, a mind map or an organisation chart as what they are; a system as C4", ending: ".puml", type: "text/plain" },
  bpmn: {
    label: "BPMN 2.0 (.bpmn)",
    hint: "A process, for the tools that model them and the engines that run them",
    ending: ".bpmn",
    type: "application/xml",
    whole: true,
    needs: { has: (t) => t.nodes.some((n) => n.kind === "lane" || GATEWAY_KINDS.has(n.kind as string) || (n.kind as string).startsWith("bpmn-")), what: "steps of a process: BPMN's, a decision or a lane" },
  },
  archimate: {
    label: "ArchiMate model (.xml)",
    hint: "The Open Group's exchange file, for Archi and the other tools that keep a model",
    ending: ".xml",
    type: "application/xml",
    whole: true,
    needs: { has: (t) => t.nodes.some((n) => (n.kind as string).startsWith("archimate-")), what: "ArchiMate elements" },
  },
  sql: { label: "SQL (.sql)", hint: "The tables and their keys as a script that makes them, for PostgreSQL", ending: ".sql", type: "text/plain", whole: true, needs: tables },
  dbml: { label: "DBML (.dbml)", hint: "The tables and their keys, for dbdiagram.io and dbdocs", ending: ".dbml", type: "text/plain", whole: true, needs: tables },
  "tasks-md": { label: "Task report (.md)", hint: "Status report — progress, what's late or blocked, what's ready, who holds what", ending: "-report.md", type: "text/markdown", whole: true, needs: tasks },
  "tasks-csv": { label: "Tasks (.csv)", hint: "Every task as a row — status, points, people, due date, what blocks it", ending: "-tasks.csv", type: "text/csv", whole: true, needs: tasks },
  "people-csv": { label: "People (.csv)", hint: "Everybody as a row — job, team, and who they report to", ending: "-people.csv", type: "text/csv", whole: true, needs: { has: hasPeople, what: "people in an organisation chart" } },
  "threats-csv": { label: "Threats (.csv)", hint: "Every threat as a row: where it is, how bad, and what was done about it", ending: "-threats.csv", type: "text/csv", whole: true, needs: { has: hasThreats, what: "a threat on a box or a line" } },
  "hotspots-csv": { label: "Hotspots (.csv)", hint: "Every element as a row, worst first: its number, how many rely on it, and what they are", ending: "-hotspots.csv", type: "text/csv", whole: true, needs: { has: hasNumbers, what: "a number on a box" } },
  "dictionary-md": { label: "Data dictionary (.md)", hint: "Every table and field, documented — for a wiki or a review", ending: "-dictionary.md", type: "text/markdown", whole: true, needs: stores },
  "dictionary-csv": { label: "Data dictionary (.csv)", hint: "A row per field — for a spreadsheet or a catalogue", ending: "-dictionary.csv", type: "text/csv", whole: true, needs: stores },
} as const satisfies Readonly<Record<string, TextFormat>>;
export type TextFormatId = keyof typeof TEXT_FORMATS;

/** For a sequence diagram. */
export const SEQUENCE_TEXT_FORMATS = {
  mermaid: { label: "Mermaid (.mmd)", hint: "sequenceDiagram for READMEs and wikis", ending: ".mmd", type: "text/plain" },
  markdown: { label: "Markdown with Mermaid (.md)", hint: "A page with the diagram in it, for a README or a wiki", ending: ".md", type: "text/markdown" },
  plantuml: { label: "PlantUML (.puml)", hint: "Full fidelity, incl. lost/found messages", ending: ".puml", type: "text/plain" },
} as const satisfies Readonly<Record<string, TextFormat>>;
export type SequenceTextFormatId = keyof typeof SEQUENCE_TEXT_FORMATS;

export type AnyDiagram = DiagramTemplate | SequenceTemplate;
