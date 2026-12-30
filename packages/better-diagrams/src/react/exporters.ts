/**
 * exporters.ts — the built-in export formats.
 *
 * Every exporter is a plain object with a `run(ctx)`, so the set is data, not
 * control flow: a host app adds Terraform or Structurizr output by registering
 * one more entry, and removes PDF by registering `pdf: null`.
 *
 * Image rendering lives in `draw.ts`: one emitter produces draw commands, and
 * the canvas/SVG backends translate them mechanically — the two outputs cannot
 * drift because neither contains a styling decision. Both wrappers here take
 * an optional `ExportPalette`, which is how light-mode exports work.
 */
import { cardKindOf, frameKindOf } from "../contract/open-frames";
import {
  hiddenInline,
  levelOnlyEdges,
  CONTAINER_KINDS,
  rollUpLines,
  POINT_KINDS,
  processReads,
  saidStatus,
  toReactFlow,
  visibleAnchor,
  visibleElements,
  type DiagramEdge,
  type DiagramNode,
  type DiagramTemplate,
} from "../contract/schema";
import { cardinalityMarker, type CardinalityMarker } from "../contract/geometry";
import { formatDiagramDate } from "../contract/timeline";
import { isWorkItem } from "../contract/tasks";
import { splitTemplate } from "../contract/presentation";
import { exportFolder } from "../contract/folder";
import { buildZip, type ZipEntry } from "./zip";
import { CLOUD_NODE_KINDS } from "./cloud-kinds";
import { METHOD_NODE_KINDS } from "./method-kinds";
// Imports `./registry-types`, not `./registry` — registry.ts imports
// BUILTIN_EXPORTERS from here, so depending on it directly would be a cycle.
import type { ExportContext, ExporterDef, ResolvedRegistry } from "./registry-types";
import { registryValidateOptions } from "./registry-types";
import { emitOptions, emitTemplate, type ExportPalette, type PictureOptions } from "./draw";
import { taskReportMarkdown, tasksCsv } from "../contract/task-report";
import { storesFields } from "../contract/coverage";
import { dataDictionary, dictionaryCsv, dictionaryMarkdown } from "../contract/dictionary";
import { schemaDiff } from "../contract/schema-diff";
import { ACTOR_KIND, ICON_KIND, topLevel } from "../contract/c4";
import { loadIconImages } from "./svg-icon";
import { chartToMermaid } from "./mermaid-charts";
import { planToMermaid } from "./mermaid-gantt";
import { treeToMermaid } from "./mermaid-trees";
import { bandNamed, chartBoxes, isBanded, isChartKind } from "../contract/charts";
import { buildSchemaReportHtml } from "./schema-report-html";
import {
  blobToUint8,
  buildSinglePageJpegPdf,
  canvasToBlob,
  emittedToCanvas,
  emittedToSvg,
  type RenderedCanvas,
} from "./export-helpers";

export { DARK_EXPORT_PALETTE, LIGHT_EXPORT_PALETTE, emitTemplate } from "./draw";
export type { ExportPalette, DrawCmd } from "./draw";
export type { RenderedCanvas } from "./export-helpers";

// ─── Canvas (PNG + PDF) ──────────────────────────────────────────────────────

/** Render a template to an offscreen canvas. Throws in a non-DOM environment. */
export function renderTemplateToCanvas(
  template: DiagramTemplate,
  registry: ResolvedRegistry,
  scale = 2,
  palette: Partial<ExportPalette> = {},
  /** The dress, as the host has it — see `PictureOptions` for the coercion. */
  opts: PictureOptions = {},
): RenderedCanvas {
  return emittedToCanvas(emitTemplate(template, registry, palette, emitOptions(opts)), scale);
}

// ─── SVG ─────────────────────────────────────────────────────────────────────

/** Vector export — opens in Figma/Illustrator and stays editable. */
export function renderTemplateToSvg(
  template: DiagramTemplate,
  registry: ResolvedRegistry,
  palette: Partial<ExportPalette> = {},
  opts: PictureOptions & { gridId?: string } = {},
): string {
  return emittedToSvg(emitTemplate(template, registry, palette, emitOptions(opts)), opts);
}

// ─── C4-PlantUML ─────────────────────────────────────────────────────────────

/** Kind → C4-PlantUML element macro. Anything unmapped becomes a Container. */
const C4_MACRO: Record<string, string> = {
  actor: "Person",
  system: "System",
  database: "ContainerDb",
  queue: "ContainerQueue",
  external: "System_Ext",
};

/**
 * Text export for the C4-PlantUML ecosystem (PlantUML, GitLab, VS Code,
 * Confluence). Same visibility rules as the Mermaid export: the active
 * provider selection decides what appears; collapse is a view state and is
 * deliberately ignored — the architecture inside a collapsed group is still
 * architecture.
 *
 * Nesting: groups become Container_Boundary (they nest strictly); zones
 * become Deployment_Node wrapping the root-level elements they host. A node
 * inside a group is placed by its group, so a group's zone placement carries
 * its members — the same priority the canvas uses.
 */
/**
 * Project a document onto its root level for the flat text formats: drill
 * children disappear, and their crossing edges land on the card that holds
 * them — the same rerouting the canvas and image exports apply. Uses the
 * builtin container vocabulary (these renderers carry no registry).
 */
function rootLevelProjection(template: DiagramTemplate): DiagramTemplate {
  const hidden = hiddenInline(template);
  if (!hidden.size) return template;
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  // Rolled up from the edges that will actually be emitted, as the canvas and
  // the image emitter do it: a provider-hidden sibling must not talk a visible
  // edge out of its own label, or stand for it.
  const shownEdges = visibleElements(template).edges;
  const levelOnly = levelOnlyEdges(template);
  return {
    ...template,
    nodes: template.nodes.filter((n) => !hidden.has(n.id)),
    edges: rollUpLines(
      template.edges.filter((e) => shownEdges.has(e.id) && !levelOnly.has(e.id)),
      (id) => visibleAnchor(id, byId, hidden),
    ).map(({ edge, source, target, rerouted, label }) => (rerouted ? { ...edge, source, target, label } : edge)),
  };
}

/**
 * Grammar-safe, collision-free aliases for a list of document ids, in order.
 *
 * Both text formats need identifiers made of `[A-Za-z0-9_]`, and the obvious
 * `id.replace(/[^A-Za-z0-9_]/g, "_")` corrupts rather than degrades: `api-v1`
 * and `api_v1` sanitise to one alias and MERGE into a single node, and a node
 * whose id is `end` or `subgraph` — a natural id for a terminator — is a
 * Mermaid keyword that breaks the parse outright. Only the ids that would
 * actually collide or read as keywords are renamed, so the aliases every
 * existing document has always exported with are unchanged.
 */
function uniqueAliases(ids: readonly string[], reserved?: ReadonlySet<string>): string[] {
  const taken = new Set<string>();
  return ids.map((id) => {
    const sanitised = id.replace(/[^A-Za-z0-9_]/g, "_");
    // An identifier may not open with a digit, and an empty id is not one.
    const base =
      /^[A-Za-z_]/.test(sanitised) && !reserved?.has(sanitised.toLowerCase())
        ? sanitised
        : `n_${sanitised}`;
    let alias = base;
    for (let n = 2; taken.has(alias); n++) alias = `${base}_${n}`;
    taken.add(alias);
    return alias;
  });
}

/** Fold a label onto one line — both formats emit line-oriented statements. */
const oneLine = (text: string) => String(text).replace(/\s+/g, " ").trim();

/** The same, to stand inside a pair of double quotes. */
const quoted = (text: string) => oneLine(text).replace(/"/g, "'");

export function renderTemplateToC4Puml(rawTemplate: DiagramTemplate): string {
  const template = rootLevelProjection(rawTemplate);
  // Zones and nodes become PlantUML aliases in ONE namespace, so they are
  // named together: a zone `db` and a node `db` would otherwise declare the
  // same alias twice and the second declaration would be rejected.
  const zoneIds = (template.zones ?? []).map((z) => z.id);
  const nodeIds = template.nodes.map((n) => n.id);
  const aliases = uniqueAliases([...nodeIds, ...zoneIds]);
  const nodeAlias = new Map(nodeIds.map((id, i) => [id, aliases[i]]));
  const zoneAlias = new Map(zoneIds.map((id, i) => [id, aliases[nodeIds.length + i]]));
  const safe = (id: string) => nodeAlias.get(id) ?? id.replace(/[^A-Za-z0-9_]/g, "_");
  const safeZone = (id: string) => zoneAlias.get(id) ?? id.replace(/[^A-Za-z0-9_]/g, "_");
  const q = (text: string) => oneLine(text).replace(/"/g, "'");
  const visible = visibleElements(template);
  // C4 is a strict semantic model with no dangling-arrow concept: a point
  // node (and any arrow that ends on one) is sketch scaffolding, not
  // architecture, so it stays out of this export entirely.
  const pointIds = new Set(
    template.nodes.filter((n) => POINT_KINDS.includes(n.kind as string)).map((n) => n.id),
  );
  const nodes = template.nodes.filter(
    (n) => visible.nodes.has(n.id) && n.kind !== "text" && !pointIds.has(n.id),
  );
  const zoneById = new Map((template.zones ?? []).map((z) => [z.id, z]));

  const lines: string[] = ["@startuml"];
  // `Deployment_Node` is defined in C4_Deployment.puml, not C4_Container.puml
  // — a zoned document rendered with only the container library and PlantUML
  // reported an undefined macro. The deployment library includes the container
  // one itself, so exactly one !include is right in both cases.
  //
  // A document that STATES its top level is exported as that C4 diagram:
  // a context's boxes are systems, a component level's are components. One
  // that doesn't keeps the container vocabulary this always wrote, whatever
  // its contents suggest — an inferred level renames nothing here. (With
  // zones the deployment library is the one included, and it knows no
  // `Component`, so a zoned component level stays containers.)
  const top = topLevel(rawTemplate);
  const stated = top.stated ? top.level : null;
  // Before there was an `actor`, a `client` box stood for the person using
  // the system, and was exported as one. A document that has actors, or says
  // which level it is, was written since: its clients are applications.
  const clientIsPerson = !stated && !rawTemplate.nodes.some((n) => n.kind === ACTOR_KIND);
  // A node drawn open is a deployment node, whose macro is the deployment library's too.
  const deploys = nodes.some((n) => DEPLOYMENT_FRAMES.has(n.kind as string));
  const flavour = stated === "context" ? "System" : stated === "component" && !zoneIds.length && !deploys ? "Component" : "Container";
  const boundary = flavour === "System" ? "Boundary" : "Container_Boundary";
  const stdlib = zoneIds.length || deploys
    ? "C4_Deployment"
    : flavour === "System"
      ? "C4_Context"
      : flavour === "Component"
        ? "C4_Component"
        : "C4_Container";
  lines.push(
    `!include https://raw.githubusercontent.com/plantuml-stdlib/C4-PlantUML/master/${stdlib}.puml`,
  );
  lines.push("");
  if (template.meta?.title) lines.push(`title ${q(String(template.meta.title))}`);
  lines.push("");

  const children = new Map<string | null, DiagramNode[]>();
  for (const n of nodes) {
    const key = n.parentId ?? null;
    if (!children.has(key)) children.set(key, []);
    children.get(key)!.push(n);
  }

  const emitElement = (n: DiagramNode, indent: string) => {
    // A pack's kinds carry their semantics in their shape: aws-dynamodb is
    // a cylinder, azure-service-bus a pipe — export them as what they are.
    const packShape = (CLOUD_NODE_KINDS[n.kind as string] ?? METHOD_NODE_KINDS[n.kind as string])?.shape;
    if (n.kind === ICON_KIND) {
      // A device, a building, a vehicle: not a C4 element, so plain PlantUML,
      // which the C4 macros' relations still connect by its alias.
      lines.push(`${indent}rectangle "${q(n.label)}" as ${safe(n.id)}`);
      return;
    }
    const mapped =
      (n.kind === "client" && clientIsPerson ? "Person" : undefined) ??
      C4_MACRO[n.kind as string] ??
      (packShape === "cylinder" ? "ContainerDb" : packShape === "pipe" ? "ContainerQueue" : "Container");
    // `ContainerDb` → `SystemDb` / `ComponentDb`: the same three shapes exist
    // at every level, under that level's name.
    const macro = mapped.startsWith("Container") ? `${flavour}${mapped.slice("Container".length)}` : mapped;
    const tech = n.description ? `, "${q(n.description)}"` : "";
    // Non-default lifecycle stages travel as C4 tags, so a host stylesheet
    // (AddElementTag) can restyle them; harmless when undefined there.
    const tag = saidStatus(n.status) ? `, $tags="${n.status}"` : "";
    lines.push(`${indent}${macro}(${safe(n.id)}, "${q(n.label)}"${tech}${tag})`);
  };

  const emitFrame = (n: DiagramNode, indent: string) => {
    // An open element with nothing in it is that element: C4 has no empty boundary.
    const card = cardKindOf(n.kind as string);
    if (card && !children.get(n.id)?.length) {
      emitElement({ ...n, kind: card as DiagramNode["kind"] }, indent);
      return;
    }
    const what = DEPLOYMENT_FRAMES.has(n.kind as string) ? "Deployment_Node" : boundary;
    lines.push(`${indent}${what}(${safe(n.id)}, "${q(n.label)}") {`);
    emitLevel(n.id, `${indent}  `);
    lines.push(`${indent}}`);
  };

  const emitLevel = (parentId: string | null, indent: string) => {
    for (const n of children.get(parentId) ?? []) {
      if (isFrameKind(n.kind as string)) {
        emitFrame(n, indent);
      } else {
        emitElement(n, indent);
      }
    }
  };

  // Root-level elements grouped by the zone hosting them; zoneless roots last.
  const roots = children.get(null) ?? [];
  const byZone = new Map<string | null, DiagramNode[]>();
  for (const n of roots) {
    const key = n.zoneId && zoneById.has(n.zoneId) ? n.zoneId : null;
    if (!byZone.has(key)) byZone.set(key, []);
    byZone.get(key)!.push(n);
  }

  for (const [zoneId, members] of byZone) {
    if (zoneId === null) continue;
    const zone = zoneById.get(zoneId)!;
    lines.push(`Deployment_Node(${safeZone(zone.id)}, "${q(zone.label)}", "${q(zone.provider)}") {`);
    for (const n of members) {
      if (isFrameKind(n.kind as string)) {
        emitFrame(n, "  ");
      } else {
        emitElement(n, "  ");
      }
    }
    lines.push("}");
  }
  for (const n of byZone.get(null) ?? []) {
    if (isFrameKind(n.kind as string)) {
      emitFrame(n, "");
    } else {
      emitElement(n, "");
    }
  }

  lines.push("");
  for (const n of template.nodes) {
    if (n.attached && visible.nodes.has(n.id) && visible.nodes.has(n.attached.to)) lines.push(`Rel(${safe(n.attached.to)}, ${safe(n.id)}, "")`);
  }
  for (const e of template.edges) {
    if (!visible.edges.has(e.id)) continue;
    if (pointIds.has(e.source) || pointIds.has(e.target)) continue;
    const macro = e.direction === "both" ? "BiRel" : "Rel";
    const label = e.seq ? `${e.seq}. ${e.label || ""}`.trim() : e.label || "";
    const tech = e.tech ? `, "${q(e.tech)}"` : "";
    lines.push(`${macro}(${safe(e.source)}, ${safe(e.target)}, "${q(label)}"${tech})`);
  }

  lines.push("@enduml");
  return lines.join("\n");
}

/** What a UML or ArchiMate node, device or system software drawn open is to C4: what runs in it is deployed on it. */
const DEPLOYMENT_FRAMES: ReadonlySet<string> = /* @__PURE__ */ (() => new Set(["uml-node", "archimate-node", "archimate-device", "archimate-system-software"].map((kind) => frameKindOf(kind)!)))();

/** A frame round other boxes: a group, or a swimlane, which exports as one. */
const isFrameKind = (kind: string) => CONTAINER_KINDS.includes(kind);

// ─── Mermaid ─────────────────────────────────────────────────────────────────

/** A flow chart's line, by whether it is broken and which ends have an arrowhead. */
const flowArrow = (edge: DiagramEdge): string => {
  const broken = edge.style === "dashed" || edge.style === "dotted";
  if (edge.direction === "none") return broken ? "-.-" : "---";
  if (edge.direction === "both") return broken ? "<-.->" : "<-->";
  return broken ? "-.->" : "-->";
};

/** What a line says: its place in the order the story is told in, then its words. */
const lineWords = (edge: DiagramEdge): string => [edge.seq ? `${edge.seq}:` : "", edge.label].filter(Boolean).join(" ");

/** What a gateway's diamond holds when it has no name of its own. */
const GATEWAY_MARK: Record<string, string> = { exclusive: "X", parallel: "+", inclusive: "O" };

/**
 * Mermaid keywords that cannot stand as a node id. `end` is the one that
 * actually bites — a terminator node called "end" is the obvious thing to
 * write, and it closes whatever subgraph is open instead of declaring a node.
 */
const MERMAID_KEYWORDS: ReadonlySet<string> = new Set([
  "end",
  "graph",
  "flowchart",
  "subgraph",
  "class",
  "classdef",
  "click",
  "style",
  "linkstyle",
  "direction",
  "default",
]);

/**
 * Mermaid's glyph for each cardinality, per end — read through the SAME parser
 * the canvas draws its crow's feet from, so the exported notation and the
 * on-screen symbol can never disagree. Mermaid requires a cardinality on every
 * relationship, so text that isn't one falls back to "exactly one" here rather
 * than to no marker.
 */
const ER_GLYPH: Record<CardinalityMarker, { left: string; right: string }> = {
  one: { left: "||", right: "||" },
  "zero-one": { left: "|o", right: "o|" },
  "one-many": { left: "}|", right: "|{" },
  "zero-many": { left: "}o", right: "o{" },
};

const erCardinality = (raw: string | undefined, side: "left" | "right") =>
  ER_GLYPH[cardinalityMarker(raw) ?? "one"][side];

/**
 * An ER diagram, when the document IS one — every visible box carries rows.
 * A mixed document stays a flowchart: half the entities having no columns
 * would make an `erDiagram` claim something false about them.
 */
function renderTemplateToMermaidEr(template: DiagramTemplate, safe: (id: string) => string): string {
  const visible = visibleElements(template);
  const lines = ["erDiagram"];
  // Mermaid attribute types are single tokens; a name with spaces or a stray
  // quote would break the block rather than render oddly.
  const token = (text: string) => text.trim().replace(/\s+/g, "_").replace(/[^A-Za-z0-9_()[\]]/g, "");

  for (const n of template.nodes) {
    if (!visible.nodes.has(n.id) || !n.fields?.length) continue;
    const name = quoted(n.label);
    lines.push(`  ${safe(n.id)}${name && name !== safe(n.id) ? `["${name}"]` : ""} {`);
    for (const field of n.fields) {
      // Mermaid wants `type name KEYS "comment"`: a comma list of PK, FK,
      // UK — so a `pfk` is "PK, FK" and a unique column adds UK — and one
      // quoted comment, which is where "required", "derived" and the row's
      // tags go, since the grammar has no marker for any of them.
      const roles = [
        ...(field.key === "pk" || field.key === "pfk" ? ["PK"] : []),
        ...(field.key === "fk" || field.key === "pfk" ? ["FK"] : []),
        ...(field.unique ? ["UK"] : []),
      ];
      const key = roles.length ? ` ${roles.join(", ")}` : "";
      const notes = [...(field.required ? ["required"] : []), ...(field.derived ? ["derived"] : []), ...(field.tags ?? [])];
      const note = notes.length ? ` "${notes.join(", ")}"` : "";
      lines.push(`    ${token(field.type || "string")} ${token(field.name) || "column"}${key}${note}`);
    }
    lines.push("  }");
  }

  const pointIds = new Set(
    template.nodes.filter((n) => POINT_KINDS.includes(n.kind as string)).map((n) => n.id),
  );
  for (const e of template.edges) {
    if (!visible.edges.has(e.id)) continue;
    // An ER diagram has no dangling relationships — Mermaid would conjure an
    // empty entity for the unknown id, which reads as a data-model mistake.
    if (pointIds.has(e.source) || pointIds.has(e.target)) continue;
    // Mermaid draws an identifying relationship solid (`--`) and a
    // non-identifying one dashed (`..`) — the same distinction the canvas
    // makes between a composition and every other kind. A line that says
    // nothing about its kind stays solid, as it always was.
    const line = e.relation && e.relation !== "composition" ? ".." : "--";
    const rel = `${erCardinality(e.startLabel, "left")}${line}${erCardinality(e.endLabel, "right")}`;
    // The relationship label is mandatory in Mermaid's ER grammar; the joined
    // columns are the truest thing to say when the edge carries no words.
    const label =
      e.label || (e.startField && e.endField ? `${e.startField} → ${e.endField}` : "relates");
    lines.push(`  ${safe(e.source)} ${rel} ${safe(e.target)} : "${oneLine(label).replace(/"/g, "'")}"`);
  }
  return lines.join("\n");
}

/** The kinds a class diagram is made of, and what stands over the name of each that isn't a class. */
const CLASS_KINDS: Readonly<Record<string, string>> = { "uml-class": "", "uml-interface": "interface", "uml-object": "object" };

/** UML's relationships as Mermaid writes them, from a line's source to its target. The built-in ones run from the part to the whole, as a key does. */
const CLASS_LINES: Readonly<Record<string, string>> = {
  "uml-composition": "*--",
  composition: "--*",
  aggregation: "--o",
  generalization: "--|>",
  "uml-aggregation": "o--",
  "uml-association": "--",
  "uml-generalization": "--|>",
  "uml-realization": "..|>",
  "uml-dependency": "..>",
  "uml-anchor": "..",
};

const classLine = (edge: DiagramEdge): string => {
  const known = CLASS_LINES[edge.relation ?? ""];
  if (known) return known;
  const line = edge.style === "dashed" || edge.style === "dotted" ? ".." : "--";
  return `${edge.direction === "both" ? "<" : ""}${line}${edge.direction === "none" ? "" : ">"}`;
};

/**
 * A class diagram, when the document is one: every box a class, an interface,
 * an object, or a note on one. Its rows look like a table's, but an
 * `erDiagram` has no inheritance and no operations, so it would say that a
 * wallet "relates" to the card it is a kind of.
 */
function renderTemplateToMermaidClasses(template: DiagramTemplate, reads: string | undefined): string {
  const visible = visibleElements(template);
  const boxes = template.nodes.filter((n) => visible.nodes.has(n.id));
  const frames = boxes.filter((n) => isFrameKind(n.kind as string));
  // A frame is a namespace, which Mermaid shows by its id: name it by its label.
  const names = uniqueAliases([...boxes.map((n) => n.id), ...frames.map((n) => n.label || n.id)], MERMAID_KEYWORDS);
  const alias = new Map(boxes.map((n, i) => [n.id, names[i]!]));
  const lines = ["classDiagram", `  direction ${reads === "down" ? "TB" : "LR"}`];
  // Braces end the class's own block, and Mermaid writes a generic as List~T~.
  const member = (text: string) => oneLine(text).replace(/[{}]/g, "").replace(/[<>]/g, "~");

  const emitClass = (n: DiagramNode, indent: string) => {
    lines.push(`${indent}class ${alias.get(n.id)}["${quoted(n.label)}"] {`);
    const over = CLASS_KINDS[n.kind as string];
    if (over) lines.push(`${indent}  <<${over}>>`);
    for (const field of n.fields ?? []) {
      const [, sign = "", name = ""] = /^\s*([+\-#~]?)\s*(.*)$/s.exec(field.name) ?? [];
      const type = field.type ? member(field.type) : "";
      // "+total() Money" and "-Money price", the order Mermaid gives each.
      lines.push(`${indent}  ${sign}${name.includes("(") ? [member(name), type].filter(Boolean).join(" ") : [type, member(name)].filter(Boolean).join(" ")}`);
    }
    lines.push(`${indent}}`);
  };
  const isClass = (n: DiagramNode) => (n.kind as string) in CLASS_KINDS;
  frames.forEach((frame, i) => {
    const inside = boxes.filter((n) => n.parentId === frame.id && isClass(n));
    if (!inside.length) return;
    lines.push(`  namespace ${names[boxes.length + i]} {`);
    for (const n of inside) emitClass(n, "    ");
    lines.push("  }");
  });
  const framed = new Set(frames.map((n) => n.id));
  for (const n of boxes) if (isClass(n) && !(n.parentId && framed.has(n.parentId))) emitClass(n, "  ");

  const notes = new Map(boxes.filter((n) => n.kind === "uml-note").map((n) => [n.id, n]));
  const pinned = new Set<string>();
  const classes = new Set(boxes.filter(isClass).map((n) => n.id));
  const noteText = (n: DiagramNode) => quoted([n.label, n.description].filter(Boolean).join(". "));
  for (const e of template.edges) {
    if (!visible.edges.has(e.id)) continue;
    const note = notes.get(e.source) ?? notes.get(e.target);
    const about = note && (note.id === e.source ? e.target : e.source);
    if (note && about && classes.has(about) && !pinned.has(note.id)) {
      pinned.add(note.id);
      lines.push(`  note for ${alias.get(about)} "${noteText(note)}"`);
    }
    if (!classes.has(e.source) || !classes.has(e.target)) continue;
    const many = (text: string | undefined) => (text ? ` "${quoted(text)}"` : "");
    // A second colon, or a semicolon, would end the label.
    const words = quoted(lineWords(e)).replace(/[:;]/g, ",");
    lines.push(`  ${alias.get(e.source)}${many(e.startLabel)} ${classLine(e)}${many(e.endLabel)} ${alias.get(e.target)}${words ? ` : ${words}` : ""}`);
  }
  for (const [id, n] of notes) if (!pinned.has(id)) lines.push(`  note "${noteText(n)}"`);
  return lines.join("\n");
}

/** Text export — pastes straight into a Markdown ```mermaid fence. */
export function renderTemplateToMermaid(rawTemplate: DiagramTemplate): string {
  const template = rootLevelProjection(rawTemplate);
  const ids = template.nodes.map((n) => n.id);
  const aliases = uniqueAliases(ids, MERMAID_KEYWORDS);
  const alias = new Map(ids.map((id, i) => [id, aliases[i]]));
  const safe = (id: string) => alias.get(id) ?? id.replace(/[^A-Za-z0-9_]/g, "_");
  const visible = visibleElements(template);

  // A document whose every visible box is a record exports as what it is.
  // A dangling arrow's dot is sketch scaffolding, not a box — one mustn't
  // flip a data model's export from erDiagram to flowchart.
  const boxes = template.nodes.filter(
    (n) =>
      visible.nodes.has(n.id) &&
      n.kind !== "text" &&
      !isFrameKind(n.kind as string) &&
      !POINT_KINDS.includes(n.kind as string),
  );
  const chart = chartToMermaid(template, visible);
  if (chart) return chart;
  const tree = treeToMermaid(template, visible);
  if (tree) return tree;
  const plan = planToMermaid(template, visible);
  if (plan) return plan;
  const reads = template.settings?.layout?.direction ?? processReads(template);
  if (boxes.some((n) => (n.kind as string) in CLASS_KINDS) && boxes.every((n) => (n.kind as string) in CLASS_KINDS || n.kind === "uml-note")) {
    return renderTemplateToMermaidClasses(template, reads);
  }
  // A method's own records (a SysML block, a requirement) aren't entities.
  if (boxes.length && boxes.every((n) => n.fields?.length && !METHOD_NODE_KINDS[n.kind as string])) {
    return renderTemplateToMermaidEr(template, safe);
  }

  const lines: string[] = [];

  // Mermaid subgraphs must nest strictly, so they can't express zones that
  // overlap. Record the active infra selection as a comment header instead,
  // and reserve subgraphs for the (strictly nested) groups.
  for (const zone of template.zones ?? []) {
    // A comment ends at the newline, so a multi-line zone label would leave
    // its tail standing as a statement Mermaid cannot parse.
    lines.push(`%% zone: ${oneLine(zone.label)} on ${oneLine(zone.provider)}`);
  }
  // A flow chart reads down the page, and so does anything asked to; the rest
  // reads across, as it always has.
  lines.push(reads === "down" ? "flowchart TD" : "flowchart LR");

  const children = new Map<string | null, DiagramNode[]>();
  for (const n of template.nodes) {
    if (!visible.nodes.has(n.id)) continue;
    const key = n.parentId ?? null;
    if (!children.has(key)) children.set(key, []);
    children.get(key)!.push(n);
  }

  const emitNode = (n: DiagramNode, indent: string) => {
    // A dangling arrow's endpoint: mermaid's closest thing to a dot is a tiny
    // circle. The edge to it still exports, arrow into nearly-nothing.
    if (POINT_KINDS.includes(n.kind as string)) {
      lines.push(`${indent}${safe(n.id)}((" "))`);
      return;
    }
    // The date is real data, not decoration, so it travels with the semantic
    // exports too — on the same sub-line the description already uses, which
    // is the only free-form slot a Mermaid node label has.
    const sub = [n.description, n.date ? formatDiagramDate(n.date, { year: "always" }) : ""]
      .filter(Boolean)
      .join(" · ");
    const label = sub ? `${n.label}<br/><small>${sub}</small>` : n.label;
    const text = `"${oneLine(label).replace(/"/g, "'")}"`;
    // A pack's kinds export by their silhouette (aws-dynamodb → cylinder).
    const packShape = (CLOUD_NODE_KINDS[n.kind as string] ?? METHOD_NODE_KINDS[n.kind as string])?.shape;
    if (n.kind === "database" || packShape === "cylinder") lines.push(`${indent}${safe(n.id)}[(${text})]`);
    else if (n.kind === "decision") lines.push(`${indent}${safe(n.id)}{${text}}`);
    // A gateway is a diamond that holds its mark; Mermaid has the diamond, and
    // the mark stands in for a name it wasn't given.
    else if (n.kind in GATEWAY_MARK) lines.push(`${indent}${safe(n.id)}{${n.label.trim() ? text : `"${GATEWAY_MARK[n.kind as string]}"`}}`);
    // An event is a ring: one for a start or something on the way, two for an end.
    else if (n.kind === "start" || n.kind === "event") lines.push(`${indent}${safe(n.id)}((${n.label.trim() ? text : '" "'}))`);
    else if (n.kind === "end") lines.push(`${indent}${safe(n.id)}(((${n.label.trim() ? text : '" "'})))`);
    else if (packShape === "circle-heavy" || packShape === "circle-bold") lines.push(`${indent}${safe(n.id)}(((${n.label.trim() ? text : '" "'})))`);
    else if (packShape === "diamond-event" || packShape === "diamond-star") lines.push(`${indent}${safe(n.id)}{${n.label.trim() ? text : packShape === "diamond-event" ? '"event"' : '"*"'}}`);
    else if (packShape === "ellipse" || packShape === "circle" || packShape === "circle-double" || packShape === "dot") lines.push(`${indent}${safe(n.id)}((${n.label.trim() ? text : '" "'}))`);
    else if (packShape === "gate-and" || packShape === "gate-or") lines.push(`${indent}${safe(n.id)}{${n.label.trim() ? text : packShape === "gate-and" ? '"AND"' : '"OR"'}}`);
    else if (packShape === "diamond" || packShape === "octagon") lines.push(`${indent}${safe(n.id)}{{${text}}}`);
    else if (packShape === "rounded") lines.push(`${indent}${safe(n.id)}(${text})`);
    else if (packShape === "parallelogram") lines.push(`${indent}${safe(n.id)}[/${text}/]`);
    else if (n.kind === "state") lines.push(`${indent}${safe(n.id)}(${text})`);
    else if (n.kind === "subprocess" || n.kind === "bpmn-subprocess") lines.push(`${indent}${safe(n.id)}[[${text}]]`);
    else if (n.kind === "terminator" || n.kind === "client" || n.kind === "actor" || n.kind === "external")
      lines.push(`${indent}${safe(n.id)}([${text}])`);
    else if (n.kind === "io") lines.push(`${indent}${safe(n.id)}[/${text}/]`);
    else if (n.kind === "queue" || packShape === "pipe") lines.push(`${indent}${safe(n.id)}[[${text}]]`);
    else lines.push(`${indent}${safe(n.id)}[${text}]`);
  };

  const emitLevel = (parentId: string | null, indent: string) => {
    for (const n of children.get(parentId) ?? []) emitOne(n, indent);
  };
  const emitOne = (n: DiagramNode, indent: string) => {
    if (n.kind === "text") return;
    const card = cardKindOf(n.kind as string);
    // An open element with nothing in it is that element: Mermaid draws an empty subgraph as a stray box.
    if (card && !children.get(n.id)?.some((c) => c.kind !== "text")) {
      emitNode({ ...n, kind: card as DiagramNode["kind"] }, indent);
    } else if (isFrameKind(n.kind as string)) {
      lines.push(`${indent}subgraph ${safe(n.id)}["${oneLine(n.label).replace(/"/g, "'")}"]`);
      if (isChartKind(n.kind) && n.axes) emitChart(n, `${indent}  `);
      else emitLevel(n.id, `${indent}  `);
      lines.push(`${indent}end`);
    } else {
      emitNode(n, indent);
    }
  };
  // A flowchart has no axes: a chart's rows (or its columns, when it has no
  // rows) are subgraphs, and what a box is worth the other way is said under
  // its name.
  const emitChart = (chart: DiagramNode, indent: string) => {
    const axes = chart.axes!;
    const by = isBanded(axes.y) || !isBanded(axes.x) ? "y" : "x";
    const across = by === "y" ? "x" : "y";
    const bands = isBanded(axes[by]) ? axes[by].bands! : [];
    const inside = children.get(chart.id) ?? [];
    const on = new Set(chartBoxes(inside, chart.id).filter((n) => n.at && bandNamed(bands, n.at[by]) >= 0));
    const worth = (n: DiagramNode, which: "x" | "y") => (n.at?.[which] === undefined ? [] : [`${axes[which].label ? `${axes[which].label}: ` : ""}${n.at[which]}`]);
    const emitOn = (n: DiagramNode, under: string, words: string[]) => emitOne({ ...n, description: [n.description, ...words].filter(Boolean).join(" · ") }, under);
    bands.forEach((band, i) => {
      const here = [...on].filter((n) => bandNamed(bands, n.at![by]) === i);
      if (!here.length) return;
      lines.push(`${indent}subgraph ${safe(chart.id)}_${by}${i + 1}["${oneLine(band.name).replace(/"/g, "'")}"]`);
      for (const n of here) emitOn(n, `${indent}  `, worth(n, across));
      lines.push(`${indent}end`);
    });
    for (const n of inside) if (!on.has(n)) emitOn(n, indent, [...worth(n, "x"), ...worth(n, "y")]);
  };
  emitLevel(null, "  ");

  // Mermaid has no edge of a box to put an event on: a dotted line says whose it is.
  for (const n of template.nodes) {
    if (n.attached && visible.nodes.has(n.id) && visible.nodes.has(n.attached.to)) lines.push(`  ${safe(n.attached.to)} -.- ${safe(n.id)}`);
  }
  for (const e of template.edges) {
    if (!visible.edges.has(e.id)) continue;
    const words = lineWords(e);
    // QUOTED, on one line. Bare edge text only survives if it happens to
    // contain nothing Mermaid punctuates with, so a label as ordinary as
    // `read (cached)` used to break the whole file.
    // A pipe closes the `|…|` delimiter even inside the quotes, so it has to
    // go whatever else is escaped — the quoting is what saves brackets and
    // parentheses, not this.
    const label = words ? `|"${quoted(words).replace(/\|/g, "/")}"|` : "";
    lines.push(`  ${safe(e.source)} ${flowArrow(e)}${label} ${safe(e.target)}`);
  }
  return lines.join("\n");
}

// ─── The built-in registry ───────────────────────────────────────────────────

const json = (value: unknown) => new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });

/** A folder export's file map as archive entries, paths intact. */
function zipEntries(files: ReadonlyMap<string, string>): ZipEntry[] {
  const encoder = new TextEncoder();
  return [...files].map(([name, text]) => ({ name, data: encoder.encode(text) }));
}


const PPTX_TYPE = "application/vnd.openxmlformats-officedocument.presentationml.presentation";

export const BUILTIN_EXPORTERS: Record<string, ExporterDef> = {
  png: {
    label: "PNG image",
    hint: "Raster snapshot at 2x",
    async run({ template, registry, filename, palette, mode, gradients, styleRules, wholeDocument }: ExportContext) {
      // A canvas draws only pictures that have loaded: a host's SVG icons first.
      await loadIconImages(registry);
      const { canvas } = renderTemplateToCanvas(template, registry, 2, palette, { mode, gradients, styleRules, wholeDocument });
      return { blob: await canvasToBlob(canvas, "image/png"), filename: `${filename}.png` };
    },
  },
  pdf: {
    label: "PDF document",
    hint: "Single page, sized to fit",
    async run({ template, registry, filename, palette, mode, gradients, styleRules, wholeDocument }: ExportContext) {
      // The PAGE is sized in CSS pixels, not backing-store pixels: the canvas
      // is rendered at 2x for sharpness, and handing those dimensions to the
      // PDF writer prints the diagram at twice its physical size (a 1036px
      // document came out as a 21-inch page).
      await loadIconImages(registry);
      const { canvas, width, height } = renderTemplateToCanvas(template, registry, 2, palette, { mode, gradients, styleRules, wholeDocument });
      const jpegBlob = await canvasToBlob(canvas, "image/jpeg", 0.92);
      const jpeg = await blobToUint8(jpegBlob);
      return {
        blob: buildSinglePageJpegPdf(jpeg, width, height),
        filename: `${filename}.pdf`,
      };
    },
  },
  svg: {
    label: "SVG vector",
    hint: "Editable in Figma or Illustrator",
    run({ template, registry, filename, palette, mode, gradients, styleRules, wholeDocument }: ExportContext) {
      return {
        blob: new Blob([renderTemplateToSvg(template, registry, palette, { mode, gradients, styleRules, wholeDocument })], { type: "image/svg+xml" }),
        filename: `${filename}.svg`,
      };
    },
  },
  pptx: {
    label: "PowerPoint (.pptx)",
    hint: "A slide per level — native shapes, connectors and groups, editable in PowerPoint",
    // A deck of every level, from the top canvas down through each card's
    // inside — so it takes the whole document, never the one level, slice
    // or selection on screen — dressed as the screen is, like a picture.
    fullDocument: true,
    dressed: true,
    // The OOXML writer loads when a deck is asked for, so an editor that
    // never exports one never ships it (the same split as the HTML page).
    async run({ template, registry, filename, palette, mode, gradients, styleRules }: ExportContext) {
      const { renderTemplateToPptx } = await import("../pptx");
      const bytes = renderTemplateToPptx(template, registry, palette, { mode, gradients, ...(styleRules?.length ? { styleRules } : {}) });
      return {
        blob: new Blob([bytes], { type: PPTX_TYPE }),
        filename: `${filename}.pptx`,
      };
    },
  },
  "pptx-hierarchy": {
    label: "PowerPoint, as a hierarchy (.pptx)",
    hint: "A slide per level of the Hierarchy view — cells and elbow connectors, editable in PowerPoint",
    // Every level of the hierarchy, as the Hierarchy view drills through
    // them — the whole document, like the diagram's deck.
    fullDocument: true,
    async run({ template, registry, filename, palette }: ExportContext) {
      const { renderTemplateToPptx } = await import("../pptx");
      return {
        blob: new Blob([renderTemplateToPptx(template, registry, palette, { view: "hierarchy" })], { type: PPTX_TYPE }),
        filename: `${filename}-hierarchy.pptx`,
      };
    },
  },
  html: {
    label: "Interactive HTML",
    hint: "Self-contained page — search, trace relationships, drill between levels, scrub the timeline",
    // The page carries its own scrubber, so it needs every element and every
    // date — a hide-mode slice would leave it nothing to scrub.
    fullDocument: true,
    // …and the dress the screen has: the key to the notation it shows.
    dressed: true,
    // The page builder — its runtime, panels and task player — loads when an
    // export asks for it, so an editor that never exports HTML never ships it.
    async run(ctx: ExportContext) {
      const { exportHtmlPage } = await import("./html-pipeline");
      return exportHtmlPage(ctx);
    },
  },
  "tasks-md": {
    label: "Task report (.md)",
    hint: "Status report — progress, what's late or blocked, what's ready, who holds what",
    fullDocument: true,
    available: ({ template }) => template.nodes.some(isWorkItem),
    run({ template, filename }) {
      return {
        blob: new Blob([taskReportMarkdown(template)], { type: "text/markdown" }),
        filename: `${filename}-report.md`,
      };
    },
  },
  "tasks-csv": {
    label: "Tasks (.csv)",
    hint: "Every task as a row — status, points, people, due date, what blocks it",
    fullDocument: true,
    available: ({ template }) => template.nodes.some(isWorkItem),
    run({ template, filename }) {
      return { blob: new Blob([tasksCsv(template)], { type: "text/csv" }), filename: `${filename}-tasks.csv` };
    },
  },
  "dictionary-md": {
    label: "Data dictionary (.md)",
    hint: "Every table and field, documented — for a wiki or a review",
    fullDocument: true,
    available: ({ template }) => template.nodes.some(storesFields),
    run({ template, filename }: ExportContext) {
      const title = `${String(template.meta?.title ?? filename)} — data dictionary`;
      return { blob: new Blob([dictionaryMarkdown(dataDictionary(template), title)], { type: "text/markdown" }), filename: `${filename}-dictionary.md` };
    },
  },
  "dictionary-csv": {
    label: "Data dictionary (.csv)",
    hint: "A row per field — for a spreadsheet or a catalogue",
    fullDocument: true,
    available: ({ template }) => template.nodes.some(storesFields),
    run({ template, filename }: ExportContext) {
      return { blob: new Blob([dictionaryCsv(dataDictionary(template))], { type: "text/csv" }), filename: `${filename}-dictionary.csv` };
    },
  },
  "schema-report": {
    label: "Schema change report (HTML)",
    hint: "What changed against the baseline, column by column, and what breaks",
    fullDocument: true,
    available: ({ template, diffBase }) => !!diffBase && template.nodes.some(storesFields),
    run({ template, diffBase, filename, palette }: ExportContext) {
      if (!diffBase) throw new Error("Open Compare against a baseline first");
      const diff = schemaDiff(diffBase, template);
      const label = (id: string) => template.nodes.find((n) => n.id === id)?.label ?? diffBase.nodes.find((n) => n.id === id)?.label ?? id;
      const page = buildSchemaReportHtml({ diff, label, title: `${String(template.meta?.title ?? filename)} — schema changes`, palette });
      return { blob: new Blob([page], { type: "text/html" }), filename: `${filename}-schema-changes.html` };
    },
  },
  template: {
    label: "Template (.json)",
    hint: "The schema — save this to your database",
    // A round-trip document, per its own hint. Slicing it under a hide-mode
    // scrub would turn "export → save" into silent deletion of everything the
    // cursor was hiding — the picture formats show the slice, the persistence
    // formats never do.
    fullDocument: true,
    run({ template, filename }: ExportContext) {
      return { blob: json(template), filename: `${filename}.template.json` };
    },
  },
  content: {
    label: "Content (.json)",
    hint: "Architecture without layout — hand this to an AI",
    // Document-shaped: the whole point is that every element is in it.
    fullDocument: true,
    run({ template, registry, filename }: ExportContext) {
      const { content } = splitTemplate(template, registryValidateOptions(registry));
      return { blob: json(content), filename: `${filename}.content.json` };
    },
  },
  layout: {
    label: "Layout (.json)",
    hint: "Positions & routes — pairs with Content",
    fullDocument: true,
    run({ template, registry, filename }: ExportContext) {
      const { presentation } = splitTemplate(template, registryValidateOptions(registry));
      return { blob: json(presentation), filename: `${filename}.layout.json` };
    },
  },
  reactflow: {
    label: "React Flow (.json)",
    hint: "Nodes and edges for @xyflow/react",
    // Document-shaped like `template`: consumers rebuild state from it, so a
    // slice would propagate the same silent loss one hop downstream.
    fullDocument: true,
    run({ template, registry, filename }: ExportContext) {
      // Everything, in its expanded form. The defaults drop every node the
      // active provider hides, fold each collapsed group's contents away, and
      // replace edges into them with synthetic `collapsed:` stand-ins —
      // exactly the silent loss the flag above exists to prevent, one hop
      // downstream. A consumer rebuilding state from this file has to receive
      // the whole document, collapse flags and all, and unfold it itself.
      const rf = toReactFlow(template, {
        containerKinds: registry.containerKinds,
        annotationKinds: registry.annotationKinds,
        applyVisibility: false,
        applyCollapse: false,
      });
      return { blob: json(rf), filename: `${filename}.reactflow.json` };
    },
  },
  mermaid: {
    label: "Mermaid (.mmd)",
    hint: "Paste into Markdown or a wiki",
    run({ template, filename }: ExportContext) {
      return {
        blob: new Blob([renderTemplateToMermaid(template)], { type: "text/plain" }),
        filename: `${filename}.mmd`,
      };
    },
  },
  c4puml: {
    label: "C4-PlantUML (.puml)",
    hint: "Renders in PlantUML, GitLab, VS Code",
    run({ template, filename }: ExportContext) {
      return {
        blob: new Blob([renderTemplateToC4Puml(template)], { type: "text/plain" }),
        filename: `${filename}.puml`,
      };
    },
  },
  "folder-full": {
    label: "Folder (.zip)",
    hint: "One folder per node — node.json, edges.json, and the layout sidecar",
    fullDocument: true,
    run({ template, filename }: ExportContext) {
      const out = exportFolder(template, { mode: "full" });
      return { blob: buildZip(zipEntries(out.files)), filename: `${filename}-folder.zip` };
    },
  },
};

/**
 * Exporters that only mean something for a document that CAME from a folder
 * tree — opt-in, so a host that never imports one doesn't grow a menu entry
 * whose output is an empty overrides file. Register with
 * `registry={{ exporters: FOLDER_EXPORTERS }}`.
 */
export const FOLDER_EXPORTERS: Record<string, ExporterDef> = {
  "folder-sidecar": {
    label: "Folder sidecar (.zip)",
    hint: "Only .better-diagrams/ — layout & overrides beside the imported source tree",
    fullDocument: true,
    run({ template, filename }: ExportContext) {
      const out = exportFolder(template, { mode: "sidecar" });
      return { blob: buildZip(zipEntries(out.files)), filename: `${filename}-sidecar.zip` };
    },
  },
};
