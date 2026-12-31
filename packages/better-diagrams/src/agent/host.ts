/**
 * host.ts — whose tools these are. The agent tools (a check, a repair, an
 * arrangement, a build, a state report) are the same wherever an agent
 * reaches them: in VS Code's chat, or over MCP from `better-diagrams mcp`.
 * What differs is handed in as the host: how it reads a document, with which
 * registry (the web app's own, example/src/documents.js, so an agent's check
 * says what the editor will do), and how a person there is asked, or takes a
 * change back.
 */
import { lintLayout, type LayoutReport } from "../contract/layout-lint";
import type { DiagramTemplate, ValidateOptions } from "../contract/schema";
import type { SequenceTemplate } from "../contract/sequence";
import type { OwnVocabulary } from "../contract/schema";
import { resolveRegistry } from "../react/registry";
import type { RegistryExtensions } from "../react/registry-types";

export type DocumentKind = "architecture" | "sequence";

/** How the app reads a document: the exports of example/src/documents.js these tools use. */
export interface AgentDocuments {
  registry: RegistryExtensions;
  VALIDATE: ValidateOptions;
  kindOf(doc: unknown): DocumentKind;
  validateDoc(kind: "sequence", doc: unknown): SequenceTemplate;
  validateDoc(kind: "architecture", doc: unknown, options?: ValidateOptions): DiagramTemplate;
  validateDoc(kind: DocumentKind, doc: unknown, options?: ValidateOptions): DiagramTemplate | SequenceTemplate;
  lossOf(kind: DocumentKind, raw: unknown, options?: ValidateOptions): string[];
}

export interface AgentHost extends AgentDocuments {
  says: {
    /** How the person is asked before all of their diagram is arranged again: "VS Code asks them to confirm". */
    confirm: string;
    /** Whether the person has an Undo that takes a tool's change back in one step. */
    undo: boolean;
    /** How a table of numbers is given its diagram, in a sentence of its own. Default: as the tools' `into`. */
    into?: string;
  };
}

export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const listed = (ids: readonly string[], most = 8) =>
  ids.length > most ? `${ids.slice(0, most).join(", ")} and ${ids.length - most} more` : ids.join(", ");

/** The registry's frames, and any the document has of its own. */
export const containerKinds = (host: AgentHost, own?: OwnVocabulary) => [
  ...new Set([...resolveRegistry(host.registry).containerKinds, ...(own?.options.containerKinds ?? [])]),
];

/** How the picture measures, every canvas in it. */
export const measure = (host: AgentHost, doc: DiagramTemplate, own?: OwnVocabulary): LayoutReport =>
  lintLayout(doc, { frames: "all", containerKinds: containerKinds(host, own) });

export const errorsIn = (report: LayoutReport) => report.findings.filter((finding) => finding.severity === "error");
