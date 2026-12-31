/**
 * resize.ts — resizing one node of a multi-selection resizes them all.
 *
 * React Flow moves every selected node when one is dragged, but a resize
 * reaches only the box under the handle: matching five cards meant five
 * drags and a lot of squinting. The resizer reports its progress as
 * `dimensions` node changes, so the editor's change handler runs them
 * through `fanOutResize` — each change for a selected node is repeated for
 * every other selected node, and they all follow the handle live.
 *
 * Every follower keeps its own floor. A size the handle can reach on the
 * dragged box is not always one a neighbour can hold: a table needs its
 * rows, a wrapped card its lines, a group its children. The floors are the
 * same ones the renderers put on their own resizers (`shapeMinHeight`,
 * `groupContentBox`), so a follower is never made smaller than a direct
 * resize of it would allow.
 */
import type { Node, NodeChange } from "@xyflow/react";
import {
  DEFAULT_FONT_SIZE,
  NODE_MIN_SIZE,
  descriptionOverRows,
  fieldsBoxHeight,
  requirementHeight,
  wrappedBoxSize,
  wrappedNodeHeight,
  wrappedTextBox,
  wrappedTitleHeight,
  isBoundaryNodeId,
  isGhostNodeId,
  isZoneNodeId,
  isProcessKind,
  type DiagramNodeData,
  type WrappedTextBox,
} from "../contract/schema";
import { isGlyphShape, type NodeShape } from "../contract/shapes";
import { titleFitWidth } from "../contract/fit-labels";
import { kindDef } from "./registry-types";
import type { ResolvedRegistry } from "./registry-types";

/** Inset a group keeps between its frame and the children it wraps. */
export const GROUP_CONTENT_PAD = 12;

/**
 * The shortest a card can be at `width` and still hold what it shows, in its
 * kind's `shape` — the same measurement `validateTemplate` uses, so the
 * canvas and the document can never disagree about how tall a box has to be.
 */
export function shapeMinHeight(data: DiagramNodeData, width: number, shape: NodeShape = "card"): number {
  return Math.max(
    NODE_MIN_SIZE.shape.h,
    data.fields?.length
      ? data.description && !descriptionOverRows(data)
        ? requirementHeight(data.fields.length, data.description, width, hasIcon(data))
        : fieldsBoxHeight(data.fields.length, !!data.description)
      : 0,
    // A glyph's name stands beside its mark, not in its box: wrapping it grows nothing.
    !data.wrap || isGlyphShape(shape)
      ? 0
      : data.fields?.length
        ? wrappedTitleHeight(data.label, data.fontSize ?? DEFAULT_FONT_SIZE, width, hasIcon(data))
        : wrappedNodeHeight(data, width, hasIcon(data), shape),
  );
}

/**
 * The box an edit leaves a wrapped node in: fitted to its text again, both
 * ways — a card by its height, a diamond in proportion about its middle
 * (`wrappedBoxSize`). `x`/`y` are the node's corner, in whatever frame its
 * position is in.
 */
export function fittedWrappedBox(
  data: DiagramNodeData,
  shape: NodeShape | undefined,
  box: { x: number; y: number; w: number; h: number },
): { x: number; y: number; w: number; h: number } {
  if (data.fields?.length || shape !== "diamond") return { ...box, h: shapeMinHeight(data, box.w, shape) };
  const fit = wrappedBoxSize(data, box, hasIcon(data), shape, "fit");
  return { x: box.x + fit.dx, y: box.y + fit.dy, w: fit.w, h: fit.h };
}

/** Where a wrapped card's text sits in its shape — the room `shapeMinHeight` measured it in. */
export function wrappedTextRoom(data: DiagramNodeData, shape: NodeShape, width: number, height: number): WrappedTextBox {
  return wrappedTextBox(data, width, height, hasIcon(data), shape);
}

function hasIcon(data: DiagramNodeData): boolean {
  return !!data.icon && data.icon !== "none";
}

/** How much room a group's children need, in the frame's own coordinates. */
export function groupContentBox(
  id: string,
  nodes: readonly Pick<Node, "parentId" | "position" | "width" | "height" | "measured">[],
): { w: number; h: number } {
  let w = 0;
  let h = 0;
  for (const child of nodes) {
    if (child.parentId !== id) continue;
    w = Math.max(w, child.position.x + (child.width ?? child.measured?.width ?? 0) + GROUP_CONTENT_PAD);
    h = Math.max(h, child.position.y + (child.height ?? child.measured?.height ?? 0) + GROUP_CONTENT_PAD);
  }
  return { w, h };
}

/**
 * Which resizer a node answers to. Only boxes of one class follow each other:
 * a card's size means nothing on a frame around other cards or on a bare
 * note, and a frame's size on a card would swallow the canvas.
 */
export type SizeClass = "card" | "frame" | "note" | "point";
export function sizeClassOf(kind: string, registry: ResolvedRegistry): SizeClass {
  const def = kindDef(registry, kind);
  return def.container ? "frame" : def.annotation ? "note" : def.point ? "point" : "card";
}

/**
 * The smallest box a node may be resized to — its renderer's own floor, and
 * with `fitNames` (`settings.nodeLabels` not "truncate") never narrower than
 * its whole name on one line, as the card's own handle stops.
 */
export function nodeSizeFloor(
  node: Node,
  registry: ResolvedRegistry,
  nodes: readonly Node[],
  width: number,
  fitNames = false,
): { w: number; h: number } {
  const data = node.data as DiagramNodeData;
  const cls = sizeClassOf(data.kind, registry);
  if (cls === "frame") {
    const content = groupContentBox(node.id, nodes);
    return {
      w: Math.max(NODE_MIN_SIZE.group.w, content.w),
      h: Math.max(NODE_MIN_SIZE.group.h, content.h),
    };
  }
  if (cls === "note") return { ...NODE_MIN_SIZE.annotation };
  // A wrapped title's height depends on the width it wraps at — the width
  // the box will actually get, never one below the floor.
  const shape = kindDef(registry, data.kind).shape ?? "card";
  // A glyph holds no text: its floor is the mark's own, not a card's.
  if (isGlyphShape(shape)) return { ...NODE_MIN_SIZE.glyph };
  const nameWidth =
    fitNames && (!data.wrap || !!data.fields?.length) && !data.locked && !isGlyphShape(shape)
      ? (titleFitWidth({ ...data, h: node.height ?? node.measured?.height ?? 76 }, shape, isProcessKind(data.kind)) ?? 0)
      : 0;
  const floorW = Math.max(NODE_MIN_SIZE.shape.w, nameWidth);
  const w = Math.max(floorW, width);
  return { w: floorW, h: shapeMinHeight(data, w, shape) };
}

/** The node's ancestors and descendants — what a resize must not drag along. */
function relativesOf(id: string, nodes: readonly Node[]): Set<string> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const ancestors = new Set<string>();
  for (let cursor = byId.get(id)?.parentId; cursor && !ancestors.has(cursor) && cursor !== id; ) {
    ancestors.add(cursor);
    cursor = byId.get(cursor)?.parentId;
  }
  // Descendants are grown from the node itself — kept apart from the
  // ancestors, or a sibling (a child of an ancestor) would read as one.
  const descendants = new Set<string>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of nodes) {
      if (n.id === id || descendants.has(n.id) || !n.parentId) continue;
      if (n.parentId === id || descendants.has(n.parentId)) {
        descendants.add(n.id);
        grew = true;
      }
    }
  }
  return new Set([...ancestors, ...descendants]);
}

/**
 * Repeat each resize of a selected node for every other node selected with
 * it. Only the RESIZER's changes qualify — they carry a `resizing` flag; the
 * measurements React Flow's own observer reports do not, and fanning those
 * out would stamp one box's DOM size onto its neighbours on every mount.
 *
 * Followers are the resized node's peers: the same size class (card, frame
 * or note — see `sizeClassOf`), never a zone, a ghost, a boundary frame, a
 * dangling-arrow dot (a 12×12 point with no resizer), or a locked node,
 * whose lock means exactly "not this". Nor the resized node's own container
 * or contents: a band across a group selects the frame AND what is in it,
 * and resizing the frame must not stamp its size onto the cards inside.
 */
export function fanOutResize(
  changes: readonly NodeChange[],
  nodes: readonly Node[],
  registry: ResolvedRegistry,
  fitNames = false,
): NodeChange[] {
  const resizes = changes.filter(
    (change) =>
      change.type === "dimensions" && change.dimensions && typeof change.resizing === "boolean",
  );
  if (!resizes.length) return [...changes];
  const selected = nodes.filter((n) => n.selected);
  if (selected.length < 2) return [...changes];
  const byId = new Map(nodes.map((n) => [n.id, n]));

  const extra: NodeChange[] = [];
  for (const change of resizes) {
    if (change.type !== "dimensions" || !change.dimensions) continue;
    const source = byId.get(change.id);
    if (!source?.selected || isZoneNodeId(source.id)) continue;
    const cls = sizeClassOf((source.data as DiagramNodeData).kind, registry);
    const isGlyph = (kind: string) => isGlyphShape(kindDef(registry, kind).shape ?? "card");
    const sourceGlyph = isGlyph((source.data as DiagramNodeData).kind);
    const relatives = relativesOf(change.id, nodes);
    for (const follower of selected) {
      if (follower.id === change.id || relatives.has(follower.id)) continue;
      if (isZoneNodeId(follower.id) || isGhostNodeId(follower.id) || isBoundaryNodeId(follower.id)) continue;
      const data = follower.data as DiagramNodeData;
      if (data.locked || cls === "point" || sizeClassOf(data.kind, registry) !== cls) continue;
      // A mark and a card are not peers: an icon dragged to 96 must not make
      // the card beside it 96 high, nor a card's width an icon's.
      if (isGlyph(data.kind) !== sourceGlyph) continue;
      const floor = nodeSizeFloor(follower, registry, nodes, change.dimensions.width, fitNames);
      const width = Math.max(floor.w, change.dimensions.width);
      // A mark keeps its own proportions, as its own handle does.
      const ownW = follower.width ?? follower.measured?.width ?? 0;
      const ownH = follower.height ?? follower.measured?.height ?? 0;
      const height = sourceGlyph && ownW > 0 && ownH > 0 ? width * (ownH / ownW) : Math.max(floor.h, change.dimensions.height);
      extra.push({
        id: follower.id,
        type: "dimensions",
        resizing: change.resizing,
        setAttributes: true,
        dimensions: { width, height },
      });
    }
  }
  return [...changes, ...extra];
}
