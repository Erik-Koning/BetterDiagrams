/**
 * studio-utils.ts — the architecture editor's small pure helpers: selection
 * in document terms, view signatures, pin and focus pruning, scoped-node
 * decoration, the timeline view. Split out of ArchitectureStudio.tsx.
 */
import {
  type Edge,
  type Node,
} from "@xyflow/react";

import {
  BOUNDARY_NODE_PREFIX,
  COLLAPSED_EDGE_PREFIX,
  closedContainers,
  fromZoneNodeId,
  ghostSourceId,
  isBoundaryNodeId,
  isCollapsedEdgeId,
  isGhostEdgeId,
  isGhostNodeId,
  isZoneNodeId,
  type DiagramTemplate,
  type GroupContents,
} from "../contract/schema";
import { levelCardSide, levelMoreSide, levelScenerySide } from "../contract/boundary-views";
import { isChartKind } from "../contract/charts";
import { hasTrees, isBranch, isTopicKind, topicsOf, treesOf } from "../contract/trees";
import { topTopics } from "../contract/tree-edit";
import { documentNodeId } from "./path-view";
import {
  type TimelineFuture,
  type TimelineFutureMode,
} from "../contract/timeline";
import { hasField, type Pin } from "../contract/fields";
import type { ResolvedRegistry } from "./registry-types";
import type { StudioSelection } from "./ArchitectureStudio";

// ─── Small utilities ─────────────────────────────────────────────────────────

/**
 * A canvas selection in DOCUMENT terms: a zone loses its canvas prefix, a
 * collapse-rerouted edge resolves to the document edge it stands in for
 * (deduped — several hidden edges can share one stand-in), a ghost resolves
 * to the document element it projects, and a level's frame to the box it is.
 */
export function documentSelection(nodeIds: readonly string[], edgeIds: readonly string[]): StudioSelection {
  return {
    nodes: [
      ...new Set(
        nodeIds
          .filter((id) => !isZoneNodeId(id))
          .map(documentNodeOf),
      ),
    ],
    edges: [
      ...new Set(
        edgeIds.map((id) =>
          isCollapsedEdgeId(id)
            ? id.slice(COLLAPSED_EDGE_PREFIX.length)
            : isGhostEdgeId(id)
              ? ghostSourceId(id)
              : id,
        ),
      ),
    ],
    zones: nodeIds.filter(isZoneNodeId).map(fromZoneNodeId),
  };
}

/**
 * The margin a fit leaves on each side, as a share of the canvas: what is over
 * of one 15% larger than the picture in it. Rounded up in the last place, so
 * the whole pixels it comes to are the ones that sum gives.
 */
export const FIT_MARGIN = "6.5218%";
/** The same of a canvas 30% larger: a box or a few, framed with what is round them. */
export const FIT_MARGIN_WIDE = "11.5385%";
/** And of one 10% larger: the Fit among React Flow's own zoom buttons. */
export const CONTROLS_FIT = { padding: "4.5455%" } as const;

/** The document with its title set — the write half of the title↔name sync. */
export function withMetaTitle<T extends { meta?: Record<string, unknown> }>(doc: T, title: string): T {
  return { ...doc, meta: { ...doc.meta, title } };
}


export function registryKinds(registry: ResolvedRegistry, showHidden = false) {
  return {
    containerKinds: registry.containerKinds,
    annotationKinds: registry.annotationKinds,
    pointKinds: registry.pointKinds,
    showHidden,
  };
}

/**
 * What the canvas is currently showing: each zone's provider, plus whether
 * ghosts are on. The canvas rebuilds when this changes.
 *
 * Both inputs must be in the signature. If the initial value were computed
 * differently from the one the effect compares against, the effect would fire
 * on mount and record a spurious undo entry before the user touched anything.
 */
export function viewSignatureOf(
  template: DiagramTemplate,
  showHidden: boolean,
  focusId: string | null = null,
  containerKinds?: readonly string[],
  /** A read-only viewer's fold override — view state, like `showHidden`. */
  viewFold: GroupContents | null = null,
  /** Their own way of seeing the inside of a box, likewise. */
  viewLevel: string | null = null,
  /** The topics of a map they folded or unfolded, likewise. */
  viewTopics: ReadonlyMap<string, boolean> = new Map(),
): string {
  const zones = (template.zones ?? []).map((z) => `${z.id}:${z.provider}`).join("|");
  // Every container drawn closed — its own flag, or the document's fold. The
  // fold makes this depend on what a group CONTAINS: dropping a card into an
  // empty frame under `settings.groupContents: "hide"` gives the frame
  // something to fold, and the canvas must rebuild to fold it.
  const collapsed = [...closedContainers(template, { containerKinds })].sort().join(",");
  // The DOCUMENT part is everything before `|hidden:` — the rebuild effect
  // splits on it to separate edits (provider switch, collapse → commit) from
  // pure view changes (ghost toggle, drill focus → no undo entry). Anything
  // document-derived added later must go BEFORE that marker; view state after.
  return `${zones}|collapsed:${collapsed}|hidden:${showHidden}|focus:${focusId ?? ""}|fold:${viewFold ?? ""}|boundary:${viewLevel ?? ""}|topics:${[...viewTopics].join(";")}`;
}

/** The longest prefix of the focus stack whose nodes still exist in `doc`. */
/** Pins whose field (or table) still exists. */
/**
 * The document node a canvas node stands for — a ghost's source, the
 * boundary frame's component — else itself. `documentNodeId` is the one
 * rule; this keeps the id when it names no document node (a zone), so a
 * caller that already excluded zones gets a string back.
 */
export const documentNodeOf = (id: string): string => documentNodeId(id) ?? id;

export function prunePins(doc: DiagramTemplate, pins: readonly Pin[]): Pin[] {
  return pins.filter((p) => hasField(doc, p));
}

/**
 * Where a context menu may open so it stays on screen: `.as-context` is
 * `position: fixed` with a 260×320 ceiling, and a row near the bottom edge
 * would otherwise hang its items below the viewport.
 */
export function clampMenu(x: number, y: number): { x: number; y: number } {
  if (typeof window === "undefined") return { x, y };
  return {
    x: Math.max(0, Math.min(x, window.innerWidth - 270)),
    y: Math.max(0, Math.min(y, window.innerHeight - 330)),
  };
}

export function pruneFocusStack(doc: DiagramTemplate, stack: readonly string[]): string[] {
  const ids = new Set(doc.nodes.map((n) => n.id));
  const out: string[] = [];
  for (const id of stack) {
    if (!ids.has(id)) break;
    out.push(id);
  }
  return out;
}

/**
 * What an editor adds to the canvas of a level drawn from `doc`.
 *
 * The frame takes lines like any box, and is not dragged: its place follows
 * from what it wraps. It is picked by its name and its edge (see `GroupNode`)
 * rather than by React Flow, whose rubber band would take the frame along with
 * anything banded inside it. It carries the document the canvas was drawn
 * from, so an edit is always read against that one, however many documents
 * later it is read (`shownFrom`).
 *
 * A side's card (`levelCardSide`) is a backdrop: a press on it lands on the
 * canvas, as one beside it would. The name for the rest of a side is a button.
 *
 * A line that stands for several says so (`bundle`): the rest are lines of the
 * document, `own`, and are edited here as themselves. Each derived line is read
 * out by the names at its ends, whose ids here are no one's to hear.
 */
export function decorateLevel(
  canvas: { nodes: Node[]; edges: Edge[] },
  doc: DiagramTemplate,
  own: ReadonlyMap<string, string>,
  /** Drawn a reader's own way, which is nothing the document says: nothing is read back off it. */
  viewed = false,
): { nodes: Node[]; edges: Edge[] } {
  const names = new Map(canvas.nodes.map((n) => [n.id, (n.data as { label?: string }).label?.trim() || "an unnamed box"]));
  return {
    nodes: canvas.nodes.map((n) =>
      !isBoundaryNodeId(n.id)
        ? n
        : levelCardSide(n.id)
          ? { ...n, selectable: false, draggable: false, connectable: false, focusable: false, style: { ...n.style, pointerEvents: "none" } }
          : levelMoreSide(n.id)
            ? { ...n, selectable: false, draggable: false, connectable: false, focusable: false, style: { ...n.style, pointerEvents: "all" } }
            : { ...n, selectable: false, draggable: false, data: { ...n.data, shownFrom: doc, ...(viewed ? { viewed } : {}) } },
    ),
    edges: canvas.edges.map((line) => {
      if (!isGhostEdgeId(line.id)) return line;
      const e = { ...line, ariaLabel: `Edge from ${names.get(line.source) ?? line.source} to ${names.get(line.target) ?? line.target}` };
      if (own.has(e.id)) return e;
      const bundle = { ...e, data: { ...e.data, bundle: true } };
      // A card's arrow is a side's, and no line of the document's at all.
      return levelScenerySide(e.source) || levelScenerySide(e.target) ? { ...bundle, selectable: false, focusable: false, className: "as-edge--side" } : bundle;
    }),
  };
}

/** The document a level's canvas was drawn from; undefined for any other canvas. */
export function shownFrom(nodes: readonly Node[]): DiagramTemplate | undefined {
  return nodes.find((n) => isBoundaryNodeId(n.id))?.data.shownFrom as DiagramTemplate | undefined;
}

/** Whether a level's canvas was drawn a reader's own way, over the document's. */
export const drawnForReader = (nodes: readonly Node[]): boolean => nodes.some((n) => isBoundaryNodeId(n.id) && !!n.data.viewed);

/** Whether a canvas line stands for several, so that there is no one line to edit through it. */
export const isBundleEdge = (edge: { id: string; data?: unknown }): boolean =>
  (isCollapsedEdgeId(edge.id) || isGhostEdgeId(edge.id)) && !!(edge.data as { bundle?: boolean } | undefined)?.bundle;

/**
 * Flag the canvas for the scrub cursor: later elements are either greyed out
 * or dropped from the render.
 *
 * A pure map over what the editor already holds, applied on the way INTO
 * React Flow and never written back into state, so the document the editor
 * derives from its canvas is unaffected by where the cursor stands.
 */
export function applyTimelineView(
  nodes: Node[],
  edges: Edge[],
  future: TimelineFuture | null,
  mode: TimelineFutureMode,
): { nodes: Node[]; edges: Edge[] } {
  if (!future) return { nodes, edges };

  // Zones share the node array under a prefixed id, and a scoped view's
  // derived elements stand in for real ones — the future sets are keyed by
  // DOCUMENT id, so every synthetic id is consulted through its real one.
  const nodeIsFuture = (id: string) =>
    isZoneNodeId(id)
      ? future.zones.has(fromZoneNodeId(id))
      : isBoundaryNodeId(id)
        ? future.nodes.has(id.slice(BOUNDARY_NODE_PREFIX.length))
        : isGhostNodeId(id)
          ? future.nodes.has(ghostSourceId(id))
          : future.nodes.has(id);

  function mark<T extends { className?: string; hidden?: boolean; selected?: boolean }>(
    item: T,
    isFuture: boolean,
  ): T {
    if (!isFuture) return item;
    // Hidden rather than removed: React Flow keeps it in the array, so the
    // editor's own state stays complete. Deselected with it, or the inspector
    // would be editing something invisible.
    if (mode === "hide") return { ...item, hidden: true, selected: false };
    return { ...item, className: `${item.className ? `${item.className} ` : ""}as-future` };
  }

  return {
    nodes: nodes.map((n) => mark(n, nodeIsFuture(n.id))),
    // An endpoint check as well as the edge's own id: a collapse-rerouted edge
    // carries a synthetic id that no future set can know about.
    edges: edges.map((e) => {
      const isFuture =
        future.edges.has(e.id) || nodeIsFuture(e.source) || nodeIsFuture(e.target);
      // The label renders through a portal, outside the edge's own group, so a
      // wrapper class alone would leave it bright — see DiagramEdgeData.future.
      const flagged = isFuture ? { ...e, data: { ...e.data, future: true } } : e;
      return mark(flagged, isFuture);
    }),
  };
}

/**
 * React Flow requires a parent to appear before its children in the array.
 * Zones sort ahead of everything so they paint behind the diagram.
 */
export function sortByDepth(nodes: Node[]): Node[] {
  const zoneNodes = nodes.filter((n) => isZoneNodeId(n.id));
  nodes = nodes.filter((n) => !isZoneNodeId(n.id));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const depth = (n: Node) => {
    let d = 0;
    let cursor = n.parentId ? byId.get(n.parentId) : undefined;
    const guard = new Set<string>([n.id]);
    while (cursor && !guard.has(cursor.id)) {
      guard.add(cursor.id);
      d++;
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    return d;
  };
  return [...zoneNodes, ...[...nodes].sort((a, b) => depth(a) - depth(b))];
}

type Spot = { x: number; y: number; w: number; h: number };

/** Clear space left between a new box and what is there. */
const SPOT_GAP = 40;
/** How many boxes away from where it was wanted a new one may go before it is put there anyway. */
const SPOT_REACH = 4;

/** Where a new box goes: where it is wanted, or the nearest place beside that with nothing on it. */
export function freeSpot(wanted: Spot, taken: readonly Spot[]): { x: number; y: number } {
  const [across, down] = [wanted.w + SPOT_GAP, wanted.h + SPOT_GAP];
  const steps = Array.from({ length: SPOT_REACH * 2 + 1 }, (_, i) => i - SPOT_REACH);
  const spots = steps
    .flatMap((i) => steps.map((j) => ({ x: wanted.x + i * across, y: wanted.y + j * down, far: Math.hypot(i * across, j * down) })))
    // As near one way as another, below comes first, then to the right.
    .sort((a, b) => a.far - b.far || b.y - a.y || b.x - a.x);
  const free = spots.find((s) => !taken.some((t) => s.x < t.x + t.w && t.x < s.x + wanted.w && s.y < t.y + t.h && t.y < s.y + wanted.h));
  return { x: free?.x ?? wanted.x, y: free?.y ?? wanted.y };
}

/** The boxes of a document's charts, and the charts, as the canvas has them this moment; the same document when that is where they are. */
export function canvasBoxes(nodes: readonly Node[], doc: DiagramTemplate): DiagramTemplate {
  const at = new Map(nodes.map((n) => [n.id, n]));
  const charts = new Set(doc.nodes.flatMap((n) => (isChartKind(n.kind) ? [n.id] : [])));
  let moved = false;
  const out = doc.nodes.map((n) => {
    if (!charts.has(n.id) && !(n.parentId && charts.has(n.parentId))) return n;
    const drawn = at.get(n.id);
    // One drawn closed is a chip there, by its own fold, the document's or the level's: that size says nothing of the chart.
    const look = drawn?.data as { collapsed?: boolean; folded?: boolean } | undefined;
    if (!drawn || n.collapsed || look?.collapsed || look?.folded) return n;
    // What is on a chart is placed from its corner whatever the canvas is a view of; where the chart is, is the edit's to say.
    const place = charts.has(n.id) && !n.at ? { x: n.x, y: n.y } : { x: Math.round(drawn.position.x), y: Math.round(drawn.position.y) };
    const box = { ...place, w: Math.round(drawn.width ?? n.w), h: Math.round(drawn.height ?? n.h) };
    if (box.x === n.x && box.y === n.y && box.w === n.w && box.h === n.h) return n;
    moved = true;
    return { ...n, ...box };
  });
  return moved ? { ...doc, nodes: out } : doc;
}

/** Of some boxes just made, those to leave picked: a branch by its top, so that the next key acts on that. */
export function topicsPicked(doc: DiagramTemplate, ids: readonly string[]): string[] {
  const tops = new Set(topTopics(doc, ids));
  const topics = new Set(doc.nodes.flatMap((n) => (isTopicKind(n.kind) ? [n.id] : [])));
  return ids.filter((id) => !topics.has(id) || tops.has(id));
}

/**
 * Whether the canvas draws the mind maps and fishbones of a document as it has
 * them: every topic where it stands from the middle of its tree, at its size.
 * A tree places itself, so most edits to one move what nobody touched.
 */
export function drawsTrees(nodes: readonly Node[], was: DiagramTemplate, doc: DiagramTemplate): boolean {
  if (!hasTrees(doc.nodes)) return !hasTrees(was.nodes);
  const at = new Map(nodes.map((n) => [n.id, n]));
  const topics = (t: DiagramTemplate) => new Map(t.nodes.flatMap((n) => (isTopicKind(n.kind) ? [[n.id, n] as const] : [])));
  const branches = (t: DiagramTemplate) => JSON.stringify(t.edges.flatMap((e) => (isBranch(e.relation) || topicLines.has(e.id) ? [[e.id, e.source, e.target, e.relation]] : [])));
  const [old, now] = [topics(was), topics(doc)];
  const topicLines = new Set([...was.edges, ...doc.edges].flatMap((e) => (now.has(e.source) && now.has(e.target) ? [e.id] : [])));
  if (branches(was) !== branches(doc) || old.size !== now.size) return false;
  for (const tree of treesOf(doc.nodes, doc.edges)) {
    const [root, middle] = [now.get(tree.root)!, at.get(tree.root)];
    if (!middle) continue; // not on the level on screen
    for (const id of topicsOf(tree)) {
      const [n, drawn, before] = [now.get(id)!, at.get(id), old.get(id)];
      if (!before || !!before.collapsed !== !!n.collapsed || before.color !== n.color) return false;
      if (!drawn || drawn.hidden) continue; // folded away
      if (Math.round(drawn.position.x - middle.position.x) !== n.x - root.x || Math.round(drawn.position.y - middle.position.y) !== n.y - root.y) return false;
      if (drawn.width !== n.w || drawn.height !== n.h) return false;
    }
  }
  return true;
}

/**
 * Whether the canvas draws every box as big as the document has it. A longer
 * name, or a longer row, widens its box in the document and moves what is
 * beside it along; the canvas has the size it had before the edit.
 */
export function drawsSizes(nodes: readonly Node[], doc: DiagramTemplate): boolean {
  const now = new Map(doc.nodes.map((n) => [n.id, n]));
  return !nodes.some((n) => {
    const box = n.type === "shape" && !n.hidden ? now.get(n.id) : undefined;
    return !!box && !isTopicKind(box.kind) && (box.w > Math.ceil(n.width ?? box.w) || box.h > Math.ceil(n.height ?? box.h));
  });
}

/** Whether two documents' charts are the same, with what stands on them where it stands. */
export function sameCharts(a: DiagramTemplate, b: DiagramTemplate): boolean {
  const said = (doc: DiagramTemplate) => {
    const charts = new Set(doc.nodes.flatMap((n) => (isChartKind(n.kind) ? [n.id] : [])));
    return JSON.stringify(doc.nodes.flatMap((n) => (charts.has(n.id) || (n.parentId && charts.has(n.parentId)) ? [[n.id, n.parentId, n.x, n.y, n.w, n.h, n.at, n.axes]] : [])));
  };
  return said(a) === said(b);
}
