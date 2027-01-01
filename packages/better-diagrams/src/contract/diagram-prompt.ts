/**
 * diagram-prompt.ts — the system prompt for writing a diagram, in one call:
 * the kind of diagram, and the clouds and methods whose components it should
 * know.
 *
 * The same prompt the editor's Copy schema gives with its default registry
 * (react/template-prompt.ts, which reads the choice off a registry), built
 * without React, for a server or a command. A test holds the two together.
 */
import { CLOUD_PROVIDER_IDS, buildCloudPromptSections, cloudKindIds } from "./cloud";
import { cardKindOf } from "./open-frames";
import { METHOD_PACK_IDS, METHOD_PACKS, buildMethodPromptSections } from "./methods";
import { buildSystemPrompt } from "./schema";
import { buildSequencePrompt } from "./sequence";

/** What `buildDiagramPrompt` can be asked for. "tasks" is a task flow: an architecture document of tasks. */
export const DIAGRAM_PROMPT_TYPES = ["architecture", "tasks", "sequence"] as const;
export type DiagramPromptType = (typeof DIAGRAM_PROMPT_TYPES)[number];

export interface DiagramPromptOptions {
  /** Default "architecture". A sequence has one prompt: the options below don't apply to it. */
  type?: DiagramPromptType;
  /** Clouds whose components to teach: "aws", "azure", "gcp". Default none. */
  clouds?: readonly string[];
  /** Diagramming methods to teach, by pack id: "idef0", "archimate"… (`METHOD_PACK_IDS`). Default none. */
  methods?: readonly string[];
  /** Node kinds of your own, from your registry. Pass the same to validation, as `knownKinds`. */
  kinds?: readonly string[];
  /** `false` asks for elements only, no positions or sizes: the editor lays them out. */
  geometry?: boolean;
}

/** The system prompt for writing or editing a diagram of `type`. Clouds and methods it doesn't know are ignored. */
export function buildDiagramPrompt({ type = "architecture", clouds = [], methods = [], kinds = [], geometry }: DiagramPromptOptions = {}): string {
  if (type === "sequence") return buildSequencePrompt();
  const inClouds = CLOUD_PROVIDER_IDS.filter((id) => clouds.includes(id));
  const packs = METHOD_PACK_IDS.filter((id) => methods.includes(id)).map((id) => METHOD_PACKS[id]);
  return buildSystemPrompt({
    kinds: [...cloudKindIds(inClouds).filter((id) => !cardKindOf(id)), ...packs.flatMap((pack) => pack.kinds.map((kind) => kind.id)), ...kinds],
    relations: packs.flatMap((pack) => pack.relations.map((relation) => relation.id)),
    exampleProviders: inClouds,
    extraRules: [buildCloudPromptSections(inClouds), buildMethodPromptSections(packs.map((pack) => pack.id))].filter(Boolean).join("\n"),
    ...(geometry === false ? { geometry: false } : {}),
    ...(type === "tasks" ? { focus: "tasks" as const } : {}),
  });
}
