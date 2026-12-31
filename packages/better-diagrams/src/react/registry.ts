/**
 * registry.ts — opt-in extensibility.
 *
 * Everything the editor knows about the world is a plain record: node kinds,
 * icons, and exporters. A host app extends any of them by passing a partial
 * record, which is shallow-merged over the built-ins:
 *
 *   <ArchitectureStudio
 *     registry={{
 *       nodeKinds: { lambda: { label: "Lambda", accent: "#f59e0b", icon: "bolt" } },
 *       icons:     { lambda: ["M13 2L4 14h6l-1 8 9-12h-6z"] },
 *       exporters: { terraform: myTerraformExporter, pdf: null },
 *     }}
 *   />
 *
 * The three rules that make this lightweight:
 *   - Omit a key and you get the built-in. Nothing to re-declare.
 *   - Provide a key that exists and you override it (partially — a kind that
 *     only sets `accent` keeps the built-in label, fill, and icon).
 *   - Provide `null` and the built-in is removed.
 *
 * Registered kinds automatically appear in the inspector's kind dropdown AND in
 * the generated LLM system prompt, so an extension is understood end-to-end
 * without touching library source.
 */
import { BUILTIN_ICON_PATHS } from "./icons";
import { CLOUD_KIND_ORDER, CLOUD_NODE_KINDS } from "./cloud-kinds";
import { METHOD_KIND_ORDER, METHOD_NODE_KINDS } from "./method-kinds";
import { BUILTIN_LINT_RULES, c4LevelRule, crowdedLevelRule, unknownWordRule } from "../contract/lint";
import type { LintRuleDef } from "../contract/lint";
import { resolveRelationKinds } from "../contract/relations";
import {
  FALLBACK_KIND,
  FALLBACK_PROVIDER,
  type NodeKindDef,
  type ProviderDef,
  type RegistryExtensions,
  type ResolvedRegistry,
  type ExporterDef,
} from "./registry-types";
import type { IconPaths } from "./icons";
import { svgIconDataUrl } from "./svg-icon";

export type {
  NodeKindDef,
  NodeShape,
  ProviderDef,
  RegistryExtensions,
  ResolvedRegistry,
  ExportContext,
  ExportResult,
  ExporterDef,
} from "./registry-types";
export {
  kindDef,
  knowsKind,
  learnKinds,
  iconPaths,
  iconArt,
  providerDef,
  relationDef,
  zoneInk,
  zoneFill,
  registryValidateOptions,
  FALLBACK_KIND,
  FALLBACK_PROVIDER,
} from "./registry-types";

/**
 * Infra providers a zone can be switched between.
 *
 * Colours are the recognisable brand hues — the zone fill is this at ~14%
 * opacity, so it reads as a tint behind the nodes rather than a slab of colour
 * competing with them.
 */
export const BUILTIN_PROVIDERS: Record<string, ProviderDef> = {
  azure: { label: "Azure", color: "#0078d4", icon: "cloud" },
  aws: { label: "AWS", color: "#ff9900", icon: "cloud" },
  gcp: { label: "GCP", color: "#4285f4", icon: "cloud" },
  onprem: { label: "On-prem", color: "#94a3b8", icon: "server" },
  k8s: { label: "Kubernetes", color: "#326ce5", icon: "box" },
  saas: { label: "SaaS", color: "#a78bfa", icon: "globe" },
};

const BUILTIN_PROVIDER_ORDER = ["azure", "aws", "gcp", "onprem", "k8s", "saas"];

/*
 * The built-in vocabulary. Every `accent` here is a dark-canvas colour and is
 * the fallback a theme overrides per kind (see `NodeKindDef.accent` and
 * `Theme.nodeAccents`) — nothing in this file changes with the theme, so a
 * host that swaps only the palette still gets these hues for anything it has
 * not renamed.
 */
export const BUILTIN_NODE_KINDS: Record<string, NodeKindDef> = {
  service: { label: "Service", fill: "#082f49", accent: "#38bdf8", text: "#bae6fd", icon: "box" },
  database: { label: "Database", fill: "#451a03", accent: "#f59e0b", text: "#fde68a", icon: "database", shape: "cylinder" },
  queue: { label: "Queue", fill: "#2e1065", accent: "#a78bfa", text: "#ddd6fe", icon: "layers", shape: "pipe" },
  gateway: { label: "Gateway", fill: "#022c22", accent: "#34d399", text: "#a7f3d0", icon: "shield" },
  // Plain card, not the actor silhouette: the head circle read as a glyph
  // stuck to the box rather than as a person, and every other kind in this
  // list says what it is with its icon. `person` stays available for a
  // registry that wants it.
  client: { label: "Client", fill: "#1e293b", accent: "#94a3b8", text: "#e2e8f0", icon: "user" },
  external: { label: "External", fill: "#0f172a", accent: "#64748b", text: "#cbd5e1", icon: "globe" },
  // What is on a diagram without being a box of software: its icon alone,
  // as large as the node's box, with the name beside it. An actor is one
  // with a figure for its icon, so who uses the system reads at a glance,
  // apart from every box; `icon` is the same for anything else — a device,
  // a building, a vehicle — and wears whichever icon the node names. The
  // `person` SHAPE (a head on a card, as C4 draws one) stays for a registry
  // that prefers it.
  actor: { label: "Actor", fill: "transparent", accent: "#fb923c", text: "#fed7aa", icon: "user", shape: "icon" },
  icon: { label: "Icon", fill: "transparent", accent: "#94a3b8", text: "#e2e8f0", icon: "image", shape: "icon" },
  // A whole software system: a card like a service, in a deeper blue, so the
  // thing a context diagram is ABOUT stands out from the grey externals.
  system: { label: "System", fill: "#172554", accent: "#60a5fa", text: "#bfdbfe", icon: "window" },
  table: { label: "Table", fill: "#042f2e", accent: "#2dd4bf", text: "#99f6e4", icon: "none", record: true },
  // UML's «enumeration»: a record whose rows are the allowed values. Lime,
  // so a picklist never reads as one more table.
  enum: { label: "Enumeration", fill: "#1a2e05", accent: "#a3e635", text: "#d9f99d", icon: "none", record: true },
  group: { label: "Group", fill: "transparent", accent: "#475569", text: "#94a3b8", icon: "none", container: true },
  text: { label: "Text", fill: "transparent", accent: "#38bdf8", text: "#e2e8f0", icon: "none", annotation: true },
  decision: { label: "Decision", fill: "#431407", accent: "#fb923c", text: "#fed7aa", icon: "none", shape: "diamond" },
  terminator: { label: "Start / End", fill: "#052e16", accent: "#4ade80", text: "#bbf7d0", icon: "none", shape: "pipe" },
  io: { label: "Input / Output", fill: "#172554", accent: "#60a5fa", text: "#bfdbfe", icon: "none", shape: "parallelogram" },
  // The rest of a process's vocabulary. A step and a step that is a process
  // of its own share a hue, since both are work being done; a document is
  // paper-grey; a state has a hue of its own, since a state machine is a
  // different picture from a flow.
  process: { label: "Process", fill: "#083344", accent: "#22d3ee", text: "#a5f3fc", icon: "none" },
  subprocess: { label: "Subprocess", fill: "#083344", accent: "#22d3ee", text: "#a5f3fc", icon: "none", shape: "subroutine" },
  document: { label: "Document", fill: "#1e293b", accent: "#94a3b8", text: "#e2e8f0", icon: "none", shape: "document" },
  state: { label: "State", fill: "#3b0764", accent: "#c084fc", text: "#e9d5ff", icon: "none", shape: "rounded" },
  "state-frame": { label: "State, open", fill: "#3b0764", accent: "#c084fc", text: "#e9d5ff", icon: "none", shape: "rounded", container: true, frameOf: "state" },
  // Glyphs: a mark with its name under it. Green starts, rose ends, amber
  // happens on the way, and a gateway wears a decision's orange.
  start: { label: "Start event", fill: "#052e16", accent: "#4ade80", text: "#bbf7d0", icon: "none", shape: "circle" },
  end: { label: "End event", fill: "#4c0519", accent: "#fb7185", text: "#fecdd3", icon: "none", shape: "circle-bold" },
  event: { label: "Event", fill: "#451a03", accent: "#fbbf24", text: "#fde68a", icon: "clock", shape: "circle-double" },
  exclusive: { label: "Exclusive gateway", fill: "#431407", accent: "#fb923c", text: "#fed7aa", icon: "none", shape: "diamond-cross" },
  parallel: { label: "Parallel gateway", fill: "#431407", accent: "#fb923c", text: "#fed7aa", icon: "none", shape: "diamond-plus" },
  inclusive: { label: "Inclusive gateway", fill: "#431407", accent: "#fb923c", text: "#fed7aa", icon: "none", shape: "diamond-ring" },
  // A swimlane: a frame like a group, drawn as a band with its name along one end.
  lane: { label: "Swimlane", fill: "transparent", accent: "#475569", text: "#94a3b8", icon: "none", container: true },
  // A frame whose boxes stand on their values: a quadrant, a Wardley map, a journey map.
  chart: { label: "Chart", fill: "transparent", accent: "#38bdf8", text: "#94a3b8", icon: "none", container: true },
  // A work item. Indigo, the one hue no other built-in wears; no icon — the
  // corner check and the assignee tabs already say what it is.
  task: { label: "Task", fill: "#1e1b4b", accent: "#818cf8", text: "#c7d2fe", icon: "none" },
  // A checkpoint in a plan, drawn as a diamond like a decision but in rose:
  // reached when everything feeding it is done (contract/tasks.ts).
  milestone: { label: "Milestone", fill: "#4c0519", accent: "#fb7185", text: "#fecdd3", icon: "none", shape: "diamond" },
  // One measured value — cost, tokens, coverage — set in large type under its
  // name. It lives a level down, inside the step it measures, so the level
  // above stays quiet: the step only shows ⊞ N.
  metric: { label: "Metric", fill: "#042f2e", accent: "#2dd4bf", text: "#99f6e4", icon: "chart" },
  point: { label: "Point", fill: "transparent", accent: "#64748b", text: "#94a3b8", icon: "none", point: true },
  // One hue at three strengths: a family the eye groups instantly, where the
  // brightness IS the weight class. Fuchsia because every neighbouring hue is
  // already spoken for (violet = queue, sky = service, amber = database).
  "lm-small": { label: "Small LM", fill: "#2a0f2c", accent: "#e9a8f5", text: "#f5d0fe", icon: "sparkle" },
  "lm-medium": { label: "Medium LM", fill: "#3b0f45", accent: "#e879f9", text: "#f5d0fe", icon: "sparkle" },
  llm: { label: "LLM", fill: "#4a1157", accent: "#d946ef", text: "#fae8ff", icon: "sparkle" },
};

/** Order the built-ins appear in the inspector. Extensions append after these. */
const BUILTIN_KIND_ORDER = [
  "service",
  "database",
  "queue",
  "gateway",
  "client",
  "external",
  "actor",
  "icon",
  "system",
  "table",
  "enum",
  "group",
  "text",
  "decision",
  "terminator",
  "io",
  "process",
  "subprocess",
  "document",
  "state",
  "state-frame",
  "start",
  "end",
  "event",
  "exclusive",
  "parallel",
  "inclusive",
  "lane",
  "chart",
  "task",
  "milestone",
  "metric",
  "point",
  "lm-small",
  "lm-medium",
  "llm",
];

/**
 * Merge extensions over the built-ins into the shape the editor consumes.
 * Pure and cheap — memoise on the `extensions` identity in React.
 */
export function resolveRegistry(
  extensions: RegistryExtensions = {},
  /**
   * The exporters to start from. Injected rather than imported so this module
   * does not depend on `exporters.ts`, which depends on this one for its
   * types — the cycle that `registry-types.ts` exists to break at the type
   * level, closed properly at the value level.
   */
  builtinExporters: Record<string, ExporterDef> = {},
): ResolvedRegistry {
  // -- node kinds ------------------------------------------------------------
  // Cloud and method packs are built-ins too: always-valid vocabulary, surfaced in the
  // UI by relevance (the kind picker demotes clouds the document doesn't
  // reference). Extensions apply over them like over any builtin.
  const nodeKinds: Record<string, NodeKindDef> = { ...BUILTIN_NODE_KINDS, ...CLOUD_NODE_KINDS, ...METHOD_NODE_KINDS };
  const extraKindOrder: string[] = [];

  for (const [key, value] of Object.entries(extensions.nodeKinds ?? {})) {
    if (value === null) {
      delete nodeKinds[key];
      continue;
    }
    const base = nodeKinds[key];
    if (base) {
      nodeKinds[key] = { ...base, ...value };
    } else {
      // A brand-new kind only has to supply what differs from the fallback.
      nodeKinds[key] = { ...FALLBACK_KIND, label: titleCase(key), ...value };
      extraKindOrder.push(key);
    }
  }

  const kindOrder = [
    ...BUILTIN_KIND_ORDER.filter((k) => k in nodeKinds),
    ...CLOUD_KIND_ORDER.filter((k) => k in nodeKinds),
    ...METHOD_KIND_ORDER.filter((k) => k in nodeKinds),
    ...extraKindOrder,
  ];

  // -- icons -----------------------------------------------------------------
  /** SVG path data: its commands, numbers, and the commas and spaces between them. */
  const PATH_DATA = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]*$/;
  // An icon is stroke paths, or a whole SVG picture (svg-icon.ts). A name
  // holds one or the other: registering either way replaces what was there.
  const icons: Record<string, IconPaths> = { ...BUILTIN_ICON_PATHS };
  const iconImages: Record<string, string> = {};
  for (const [key, value] of Object.entries(extensions.icons ?? {})) {
    if (value === null) {
      delete icons[key];
      delete iconImages[key];
    } else if (typeof value === "string") {
      // An SVG that isn't taken registers nothing: a new name stays unknown,
      // and a node that asks for it draws without an icon; a built-in's name
      // keeps the built-in, as if it had not been asked to replace it.
      const image = svgIconDataUrl(value);
      if (image) {
        iconImages[key] = image;
        delete icons[key];
      }
    } else if (Array.isArray(value) && value.every((d) => typeof d === "string" && PATH_DATA.test(d))) {
      icons[key] = value;
      delete iconImages[key];
    }
    // Stroke paths with anything in them but path commands and numbers are
    // refused as a broken SVG is: they are written into every picture export.
  }
  // "none" is always offered and always renders nothing.
  const iconNames = ["none", ...Object.keys(icons), ...Object.keys(iconImages)];

  // -- exporters -------------------------------------------------------------
  const exporters = { ...builtinExporters };
  const extraExporterOrder: string[] = [];
  for (const [key, value] of Object.entries(extensions.exporters ?? {})) {
    if (value === null) {
      delete exporters[key];
      continue;
    }
    if (!(key in builtinExporters)) extraExporterOrder.push(key);
    exporters[key] = value;
  }
  const exporterOrder = [
    ...Object.keys(builtinExporters).filter((k) => k in exporters),
    ...extraExporterOrder,
  ];

  // -- providers -------------------------------------------------------------
  const providers: Record<string, ProviderDef> = { ...BUILTIN_PROVIDERS };
  const extraProviderOrder: string[] = [];
  for (const [key, value] of Object.entries(extensions.providers ?? {})) {
    if (value === null) {
      delete providers[key];
      continue;
    }
    const base = providers[key];
    if (base) {
      providers[key] = { ...base, ...value };
    } else {
      providers[key] = { ...FALLBACK_PROVIDER, label: titleCase(key), ...value };
      extraProviderOrder.push(key);
    }
  }
  const providerOrder = [
    ...BUILTIN_PROVIDER_ORDER.filter((k) => k in providers),
    ...extraProviderOrder,
  ];

  // -- lint rules ------------------------------------------------------------
  // The C4 check counts with this registry's kinds, as the level pill does.
  const lintRules: Record<string, LintRuleDef> = {
    ...BUILTIN_LINT_RULES,
    "unknown-word": unknownWordRule({ knownKinds: kindOrder, knownIcons: iconNames }),
    "crowded-level": crowdedLevelRule({ containerKinds: kindOrder.filter((k) => nodeKinds[k]?.container) }),
    "c4-level": c4LevelRule({
      containerKinds: kindOrder.filter((k) => nodeKinds[k]?.container),
      annotationKinds: kindOrder.filter((k) => nodeKinds[k]?.annotation),
      recordKinds: kindOrder.filter((k) => nodeKinds[k]?.record),
    }),
  };
  for (const [key, value] of Object.entries(extensions.lintRules ?? {})) {
    if (value === null) delete lintRules[key];
    else lintRules[key] = value;
  }

  // -- relationship kinds ----------------------------------------------------
  // The same resolver a dialect's registry goes through, so a host and a
  // dialect relabel the same way.
  const { kinds: relationKinds, order: relationOrder } = resolveRelationKinds(extensions.relationKinds);

  return {
    nodeKinds,
    kindOrder,
    icons,
    iconImages,
    iconNames,
    exporters,
    exporterOrder,
    providers,
    providerOrder,
    lintRules,
    relationKinds,
    relationOrder,
    containerKinds: kindOrder.filter((k) => nodeKinds[k]?.container),
    annotationKinds: kindOrder.filter((k) => nodeKinds[k]?.annotation),
    pointKinds: kindOrder.filter((k) => nodeKinds[k]?.point),
    recordKinds: kindOrder.filter((k) => nodeKinds[k]?.record),
    promptExtraRules: extensions.promptExtraRules,
  };
}

function titleCase(s: string): string {
  return s.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}
