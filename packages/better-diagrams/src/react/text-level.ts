/**
 * text-level.ts — what every text format needs of a diagram first: one level
 * of it, names its grammar can take, and words that stay on their line.
 */
import { hiddenInline, isBoundaryNodeId, isGhostNodeId, levelOnlyEdges, CONTAINER_KINDS, rollUpLines, visibleAnchor, visibleElements, type DiagramTemplate } from "../contract/schema";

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
 * The inside of a box as the canvas shows it: a frame with what is in the box
 * laid over it. Text has no "over", so what is in it is put in it. What stands
 * outside its edge, and what it is wired to, stays out.
 */
function insideItsFrame(template: DiagramTemplate): DiagramTemplate {
  const frame = template.nodes.find((n) => isBoundaryNodeId(n.id));
  if (!frame) return template;
  return { ...template, nodes: template.nodes.map((n) => (n === frame || n.parentId || n.outside || isGhostNodeId(n.id) ? n : { ...n, parentId: frame.id })) };
}

/**
 * Project a document onto its root level for the flat text formats: drill
 * children disappear, and their crossing edges land on the card that holds
 * them — the same rerouting the canvas and image exports apply. Uses the
 * builtin container vocabulary (these renderers carry no registry).
 */
export function rootLevelProjection(level: DiagramTemplate): DiagramTemplate {
  const template = insideItsFrame(level);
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
export function uniqueAliases(ids: readonly string[], reserved?: ReadonlySet<string>): string[] {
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
export const oneLine = (text: string) => String(text).replace(/\s+/g, " ").trim();

/** For PlantUML, which takes a backslash and one of these letters for a new line or a tab: two of them are one, and "C:\new" stays that. */
export const slashed = (text: string) => text.replace(/\\(?=[\\nrlt])/g, "\\\\");

/** The same, to stand inside a pair of double quotes. */
export const quoted = (text: string) => oneLine(text).replace(/"/g, "'");

/** A frame round other boxes: a group, or a swimlane, which exports as one. */
export const isFrameKind = (kind: string) => CONTAINER_KINDS.includes(kind);
