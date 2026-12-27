/**
 * prompt.ts — the format to write a diagram in, for an agent: the prompt the
 * editor's Copy Schema & System Prompt button copies, with the app's
 * registry, so its extra kinds are offered.
 */
import { EMPTY_TEMPLATE } from "../contract/schema";
import { buildSequencePrompt } from "../contract/sequence";
import { isDiagram } from "../disk/store";
import { resolveRegistry } from "../react/registry";
import { methodOptionsFor, templatePromptContext } from "../react/template-prompt";
import type { AgentHost } from "./host";

export const DIAGRAM_KINDS = ["architecture", "tasks", "sequence"] as const;
export type DiagramKind = (typeof DIAGRAM_KINDS)[number];

/** The clouds whose component packs a prompt can carry. */
export const CLOUDS = ["aws", "azure", "gcp"] as const;

/** The diagramming methods whose packs a prompt can carry, as a list to choose from. */
export const methodsOf = (host: Pick<AgentHost, "registry">) => methodOptionsFor(resolveRegistry(host.registry)).map(({ id, label }) => ({ id, label }));

/** Prefaces the prompt: it was written for the editor's own model, which answers with JSON. */
const WRITING_A_FILE =
  "This is the prompt Better Diagrams gives its own AI. Where it says to respond with JSON, " +
  "write that JSON to the diagram's .json file instead (any formatting: the editor reformats it " +
  "on save). When editing an existing diagram, keep every id that stays: other elements and " +
  "people's links refer to them. Check the file afterwards with the Better Diagrams validate tool: " +
  "it says whether the layout wants the arrange tool, and how much of it to arrange.";

export interface SchemaRequest {
  /** Default: the existing diagram's kind, else architecture. */
  kind?: DiagramKind;
  /** Default: the clouds the existing diagram already uses, else none. */
  clouds?: readonly string[];
  /** Diagramming methods to teach (idef0, archimate…). Default: the ones the existing diagram already uses, else none. */
  methods?: readonly string[];
  /** `false` asks for the content form: elements only, no positions or sizes, the editor lays them out. */
  geometry?: boolean;
  /** An existing diagram (parsed JSON) to tailor the prompt to. */
  existing?: unknown;
}

const existingKindOf = (host: AgentHost, existing: unknown): DiagramKind | undefined =>
  existing !== undefined && isDiagram(existing) ? host.kindOf(existing) : undefined;

/** The kind of diagram a request's prompt is for: the one asked for, else the existing diagram's, else architecture. */
export const promptKindOf = (host: AgentHost, { kind, existing }: SchemaRequest = {}): DiagramKind =>
  kind ?? existingKindOf(host, existing) ?? "architecture";

/** The system prompt for writing a diagram, exactly as the web app's copy button gives it. */
export function schemaPrompt(host: AgentHost, { kind, clouds, methods, geometry = true, existing }: SchemaRequest = {}): string {
  const existingKind = existingKindOf(host, existing);
  const wanted = promptKindOf(host, { kind, existing });
  if (wanted === "sequence") return buildSequencePrompt();
  const doc = existingKind === "architecture" ? host.validateDoc("architecture", existing) : EMPTY_TEMPLATE;
  const context = templatePromptContext(doc, host.registry);
  const scope = clouds ? clouds.filter((cloud) => (CLOUDS as readonly string[]).includes(cloud)) : context.referencedClouds;
  return context.promptForClouds(scope, {
    ...(geometry ? {} : { geometry: false }),
    ...(methods ? { methods } : {}),
    ...(wanted === "tasks" ? { focus: "tasks" as const } : {}),
  });
}

/** What the schema tool answers: how to use the prompt, then the prompt. */
export const schemaAnswer = (host: AgentHost, request: SchemaRequest = {}) => `${WRITING_A_FILE}\n\n${schemaPrompt(host, request)}`;
