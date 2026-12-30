/**
 * c4-plantuml.ts — an architecture document as C4-PlantUML.
 */
import { cardKindOf, frameKindOf } from "../contract/open-frames";
import { POINT_KINDS, saidStatus, visibleElements, type DiagramNode, type DiagramTemplate } from "../contract/schema";
import { CLOUD_NODE_KINDS } from "./cloud-kinds";
import { METHOD_NODE_KINDS } from "./method-kinds";
import { ACTOR_KIND, ICON_KIND, topLevel } from "../contract/c4";
import { isFrameKind, oneLine, rootLevelProjection, uniqueAliases } from "./text-level";

/** What a UML or ArchiMate node, device or system software drawn open is to C4: what runs in it is deployed on it. */
const DEPLOYMENT_FRAMES: ReadonlySet<string> = /* @__PURE__ */ (() => new Set(["uml-node", "archimate-node", "archimate-device", "archimate-system-software"].map((kind) => frameKindOf(kind)!)))();

/** Kind → C4-PlantUML element macro. Anything unmapped becomes a Container. */
const C4_MACRO: Record<string, string> = {
  actor: "Person",
  system: "System",
  database: "ContainerDb",
  queue: "ContainerQueue",
  external: "System_Ext",
};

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
