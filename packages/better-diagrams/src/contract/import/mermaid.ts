/**
 * import/mermaid.ts — Mermaid text as a diagram.
 *
 * One reader for each type of Mermaid's that this package has the like of, and
 * a word about the ones it hasn't.
 */
import type { C4Level } from "../schema";
import { readC4 } from "./c4-text";
import { MERMAID_OTHERS } from "./format-of";
import { UnreadableDiagram, type ImportedDiagram } from "./imported";
import { readArchitecture } from "./mermaid-architecture";
import { readJourney, readQuadrant, readWardley } from "./mermaid-charts";
import { readFlow } from "./mermaid-flow";
import { readGantt } from "./mermaid-plan";
import { readClasses, readEntities } from "./mermaid-records";
import { readSequence } from "./mermaid-sequence";
import { readStates } from "./mermaid-state";
import { openMermaid, type MermaidText } from "./mermaid-text";
import { readTree } from "./mermaid-tree";
import { lookup } from "../lookup";

const c4 = (level?: C4Level) => (text: MermaidText) =>
  readC4({ rows: text.rows, notes: text.notes, comments: text.comments, what: "Mermaid C4 diagram", ...(level ? { level } : {}), ...(text.title ? { title: text.title } : {}), ...(text.description ? { description: text.description } : {}) });

const READERS: Readonly<Record<string, (text: MermaidText) => ImportedDiagram>> = {
  flowchart: readFlow,
  "flowchart-elk": readFlow,
  graph: readFlow,
  sequencediagram: readSequence,
  classdiagram: readClasses,
  "classdiagram-v2": readClasses,
  erdiagram: readEntities,
  statediagram: readStates,
  "statediagram-v2": readStates,
  gantt: readGantt,
  mindmap: readTree,
  "ishikawa-beta": readTree,
  ishikawa: readTree,
  quadrantchart: readQuadrant,
  journey: readJourney,
  "wardley-beta": readWardley,
  wardley: readWardley,
  "architecture-beta": readArchitecture,
  architecture: readArchitecture,
  c4context: c4("context"),
  c4container: c4("container"),
  c4component: c4("component"),
  c4dynamic: c4(),
  c4deployment: c4(),
};

/** Read one Mermaid diagram. Throws `UnreadableDiagram` for a type there is nothing like here, or text that is no diagram. */
export function importMermaid(source: string): ImportedDiagram {
  const text = openMermaid(source);
  const type = text.type.toLowerCase();
  const read = lookup(READERS, type);
  if (!read) {
    const other = lookup(MERMAID_OTHERS, type.replace(/-beta$/, ""));
    throw new UnreadableDiagram(other ? `a Mermaid ${other} isn't a diagram this editor draws` : `"${text.type}" isn't a kind of Mermaid diagram`, text.line);
  }
  return read(text);
}
