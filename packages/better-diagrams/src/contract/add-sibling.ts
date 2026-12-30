/**
 * add-sibling.ts — a box beside one already drawn, fed by what feeds it.
 *
 * What the hierarchy view's "add beside" makes: a sibling. In the hierarchy a
 * box sits under the last thing every way into it passes through, and is as
 * wide as everything it holds; a box led into by exactly what leads into this
 * one sits beside it on the same row, and what is above the two widens to
 * span them both. So:
 *
 *  1. ITS LINES. A copy of every line that leads into the box — the same
 *     source, the same look, no label — except a `secondary` one, which
 *     doesn't shape the hierarchy. Beside a box nothing leads into — one at
 *     the top — it is another top box, with no lines yet.
 *
 *  2. WHERE. Across the flow from the box — the flow runs from what leads
 *     into it — level with it and one node gap off its side: after it, which
 *     is right of it in the hierarchy (siblings read in canvas order), or
 *     before it, left.
 *
 *  3. ROOM. That spot free, and inside the box's frame, nothing moves.
 *     Otherwise the new box makes its room as a box grown for its name does
 *     (fit-labels' room maker): everything past the line it is set in moves
 *     along by its size and a gap, frames grow, zones stretch, waypoints
 *     follow, every gap and line-up kept. Set before a box with no room
 *     there, it takes the box's own place and the box moves along.
 */
import { layoutGaps } from "./arrange";
import { addEdge, uniqueId, type NodeInput } from "./edit";
import { fitNodeLabels } from "./fit-labels";
import { roomOnly } from "./insert-on-line";
import { cardParentIdsOf, frameResolver } from "./layout-frames";
import { rerouteAfterMove } from "./route-lines";
import {
  CONTAINER_KINDS,
  KIND_DEFAULT_SIZE,
  LANE_KINDS,
  hangAbove,
  hangBelow,
  type DiagramEdge,
  type DiagramNode,
  type DiagramTemplate,
} from "./schema";
import { laneRuns } from "./shapes";
import { addTopic, movedBetween, treeHolding } from "./tree-edit";
import { isTopicKind } from "./trees";
import { zoneAt } from "./zones";

export interface AddSiblingOptions {
  /**
   * Which side of the box: `"after"` (the default) is right of it in the
   * hierarchy and further along the canvas's cross axis; `"before"` is left
   * of it, and back along it.
   */
  side?: "before" | "after";
  /**
   * The new box: its kind and anything else a node carries. Without an `id`
   * one is made from the label (or kind); without `w`/`h`, the kind's default
   * size. Position, parent and zone are decided here.
   */
  node?: NodeInput;
  containerKinds?: readonly string[];
  /** The arrangement's gap between boxes side by side. Unset, the document's own (`layoutGaps`). */
  nodeGap?: number;
}

export interface AddSiblingResult {
  template: DiagramTemplate;
  /** The new box. */
  nodeId: string;
  /** Its lines: one from each element that leads into the box it was added beside. */
  edgeIds: string[];
  side: "before" | "after";
  /** What moved to make room. Empty when there was room already. */
  moved: string[];
}

type Axis = "x" | "y";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The narrowest clearance the new box keeps from what is beside it. */
const MIN_GAP = 24;
/** A frame's inset round what it holds: Tidy's, as add-connected keeps. */
const FRAME_PAD = 24;

/** `value` without the keys it holds undefined, so a node written out is exactly what it says. */
function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * The lines a sibling of `nodeId` copies: every line that leads into it from
 * another element, but a `secondary` one. Empty for a box nothing leads into,
 * which has no sibling.
 */
export function siblingFeeds(template: DiagramTemplate, nodeId: string): DiagramEdge[] {
  const ids = new Set(template.nodes.map((n) => n.id));
  return template.edges.filter((e) => e.target === nodeId && e.source !== nodeId && ids.has(e.source) && e.secondary !== true);
}

/** Add a box beside `nodeId`, fed by what feeds it. See the file comment. Null when it isn't there. */
export function addSibling(template: DiagramTemplate, nodeId: string, options: AddSiblingOptions = {}): AddSiblingResult | null {
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const anchor = byId.get(nodeId);
  if (!anchor) return null;
  // Beside a topic of a mind map is another one, which the map places (tree-edit.ts). Beside its middle is another map.
  if (isTopicKind(anchor.kind) && (options.node?.kind ?? anchor.kind) === anchor.kind && treeHolding(template, nodeId)?.parent.has(nodeId)) {
    const added = addTopic(template, nodeId, options.side ?? "after", options.node, options.containerKinds ? { containerKinds: options.containerKinds } : {})!;
    return { template: added.template, nodeId: added.nodeId, edgeIds: added.edgeId ? [added.edgeId] : [], side: options.side ?? "after", moved: movedBetween(template, added.template) };
  }
  const feeds = siblingFeeds(template, nodeId);
  const side = options.side ?? "after";
  const sign = side === "after" ? 1 : -1;

  const containerSet = new Set(options.containerKinds ?? CONTAINER_KINDS);
  const cards = cardParentIdsOf(template, options.containerKinds);
  const frameOf = frameResolver(template, cards);
  const canvas = frameOf(anchor.id);
  const parentOf = (n: DiagramNode) => (n.parentId ? byId.get(n.parentId) : undefined);
  /** Where a node's top-left is on its canvas: its own position plus every frame round it there. */
  const canvasPos = (n: DiagramNode) => {
    let x = n.x;
    let y = n.y;
    const guard = new Set([n.id]);
    for (let p = parentOf(n); p && !guard.has(p.id) && !cards.has(p.id); p = parentOf(p)) {
      guard.add(p.id);
      x += p.x;
      y += p.y;
    }
    return { x, y };
  };
  const centreOf = (n: DiagramNode) => {
    const at = canvasPos(n);
    return { x: at.x + n.w / 2, y: at.y + n.h / 2 };
  };

  /** The new box's parent: the box's own, a frame or the card whose canvas this is. */
  const parentId = anchor.parentId && byId.has(anchor.parentId) ? anchor.parentId : null;
  const host = parentId && !cards.has(parentId) ? byId.get(parentId)! : null;
  const lane = host && LANE_KINDS.includes(host.kind as string) ? laneRuns(host) : null;

  // ── The flow, and across it ──────────────────────────────────────────────
  // Across is the way the box's siblings already spread — what its feeds also
  // lead to, beside it in its frame — read as the hierarchy reads their order
  // (wider than tall: across; else down), so the new one lands among them.
  // With no sibling yet, the flow runs from what leads in to the box; with
  // nothing leading in on this canvas (only from outside the level), the
  // document's way, else the lane's, else left to right as a new diagram runs.
  const here = centreOf(anchor);
  const fedBy = new Set(feeds.map((e) => e.source));
  const besideIt = (n: DiagramNode | undefined): n is DiagramNode =>
    !!n && n.id !== anchor.id && !n.outside && (n.parentId ?? null) === (anchor.parentId ?? null) && frameOf(n.id) === canvas;
  // A top box's siblings are the other top boxes beside it: what nothing leads into.
  const fedAtAll = new Set(template.edges.filter((e) => e.source !== e.target && e.secondary !== true).map((e) => e.target));
  const siblings = feeds.length
    ? [
        ...new Set(
          template.edges
            .filter((e) => fedBy.has(e.source) && e.secondary !== true)
            .map((e) => byId.get(e.target))
            .filter(besideIt),
        ),
      ]
    : template.nodes.filter((n) => besideIt(n) && !fedAtAll.has(n.id) && !containerSet.has(n.kind as string));
  let wx = 0;
  let wy = 0;
  for (const e of feeds) {
    const source = byId.get(e.source)!;
    if (frameOf(source.id) !== canvas) continue;
    const c = centreOf(source);
    wx += here.x - c.x;
    wy += here.y - c.y;
  }
  let flow: Axis;
  if (siblings.length) {
    const centres = [here, ...siblings.map(centreOf)];
    const range = (of: (c: { x: number; y: number }) => number) => Math.max(...centres.map(of)) - Math.min(...centres.map(of));
    flow = range((c) => c.x) >= range((c) => c.y) ? "y" : "x";
  } else if (Math.abs(wx) + Math.abs(wy) >= 1) flow = Math.abs(wx) >= Math.abs(wy) ? "x" : "y";
  else {
    const asked = template.settings?.layout?.direction;
    flow = asked === "down" || asked === "up" ? "y" : asked === "left" || asked === "right" ? "x" : lane === "down" ? "y" : "x";
  }
  const cross: Axis = flow === "x" ? "y" : "x";

  // ── The new box ──────────────────────────────────────────────────────────
  const input = options.node ?? {};
  const kind = (input.kind ?? anchor.kind ?? "service") as string;
  const preset = KIND_DEFAULT_SIZE[kind] ?? KIND_DEFAULT_SIZE.default!;
  const size = { w: input.w ?? preset.w, h: input.h ?? preset.h };
  const up = hangAbove({ gates: input.gates, kind, label: input.label ?? "" });
  const down = hangBelow({ kind, label: input.label ?? "", assignees: input.assignees });
  const gap = Math.max(MIN_GAP, options.nodeGap ?? layoutGaps(template).nodeGap);

  // In the parent's own coordinates, where the box and its siblings are.
  const anchorUp = hangAbove(anchor);
  const anchorDown = hangBelow(anchor);
  const besideAt = (s: number): Rect =>
    cross === "y"
      ? {
          x: Math.round(anchor.x + anchor.w / 2 - size.w / 2),
          y: Math.round(s > 0 ? anchor.y + anchor.h + anchorDown + gap + up : anchor.y - anchorUp - gap - down - size.h),
          w: size.w,
          h: size.h,
        }
      : {
          x: Math.round(s > 0 ? anchor.x + anchor.w + gap : anchor.x - gap - size.w),
          y: Math.round(anchor.y + anchor.h / 2 - size.h / 2),
          w: size.w,
          h: size.h,
        };
  const footprint = (r: Rect, above: number, below: number): Rect => ({ x: r.x, y: r.y - above, w: r.w, h: r.h + above + below });
  const others = template.nodes.filter((n) => (n.parentId && byId.has(n.parentId) ? n.parentId : null) === parentId);
  const free = (r: Rect): boolean => {
    const foot = footprint(r, up, down);
    const padded = { x: foot.x - gap + 1, y: foot.y - gap + 1, w: foot.w + 2 * gap - 2, h: foot.h + 2 * gap - 2 };
    if (others.some((n) => overlaps(padded, footprint(n, hangAbove(n), hangBelow(n))))) return false;
    if (!host) return true;
    // Inside its frame, keeping the inset the box itself keeps on that side.
    const span = cross === "y" ? [foot.y, foot.y + foot.h] : [foot.x, foot.x + foot.w];
    const extent = cross === "y" ? host.h : host.w;
    const near = cross === "y" ? anchor.y - anchorUp : anchor.x;
    const far = extent - (cross === "y" ? anchor.y + anchor.h + anchorDown : anchor.x + anchor.w);
    return span[0]! >= Math.min(FRAME_PAD, near) && span[1]! <= extent - Math.min(FRAME_PAD, far);
  };

  let spot = besideAt(sign);
  const roomy = free(spot);
  // No room before it: the new box takes the box's own place, and the box
  // moves along with what is after it.
  if (!roomy && sign < 0) spot = { ...spot, ...(cross === "y" ? { y: anchor.y - anchorUp + up } : { x: anchor.x }) };

  const newId = input.id ?? uniqueId(template, input.label || kind);
  if (byId.has(newId)) throw new Error(`A node with id "${newId}" already exists`);
  const { zoneId: _zone, parentId: _parent, x: _x, y: _y, ...rest } = input;
  const fresh: DiagramNode = withoutUndefined({
    label: input.label ?? newId,
    icon: "none",
    description: "",
    ...rest,
    id: newId,
    kind,
    parentId,
    x: spot.x,
    y: spot.y,
    w: size.w,
    h: size.h,
  });
  let doc: DiagramTemplate = { ...template, nodes: [...template.nodes, fresh] };

  // ── Room ─────────────────────────────────────────────────────────────────
  // As if the new box had grown from nothing at the line it is set in, a gap
  // back from its near side: what is past that line moves along by its size
  // and the gap, and frames round it grow to hold it.
  if (!roomy) {
    const line: Rect =
      cross === "y"
        ? { x: spot.x, y: spot.y - up - gap, w: spot.w, h: 0 }
        : { x: spot.x - gap, y: spot.y, w: 0, h: spot.h };
    const opened = fitNodeLabels(
      doc,
      roomOnly((k) => containerSet.has(k), template.settings?.groupContents === "hide"),
      new Map([[newId, line]]),
    );
    if (opened) doc = { ...doc, nodes: opened.nodes, edges: opened.edges, ...(opened.zones ? { zones: opened.zones } : {}) };
  }

  // ── Zone ─────────────────────────────────────────────────────────────────
  // As a drop decides it: the zone its centre lands in, on the root canvas.
  if (canvas === null && doc.zones?.length) {
    const placed = new Map(doc.nodes.map((n) => [n.id, n]));
    const self = placed.get(newId)!;
    let x = self.x + self.w / 2;
    let y = self.y + self.h / 2;
    const guard = new Set([newId]);
    for (let p = self.parentId ? placed.get(self.parentId) : undefined; p && !guard.has(p.id); p = p.parentId ? placed.get(p.parentId) : undefined) {
      guard.add(p.id);
      x += p.x;
      y += p.y;
    }
    const zone = zoneAt(doc.zones, x, y);
    if (zone) doc = { ...doc, nodes: doc.nodes.map((n) => (n.id === newId ? { ...n, zoneId: zone.id } : n)) };
  }

  // ── Its lines: what leads into the box, into it too ──────────────────────
  const edgeIds: string[] = [];
  for (const e of feeds) {
    doc = addEdge(doc, {
      label: "",
      source: e.source,
      target: newId,
      style: e.style,
      color: e.color,
      ...(e.direction ? { direction: e.direction } : {}),
      ...(e.relation ? { relation: e.relation } : {}),
      ...(e.startHead ? { startHead: e.startHead } : {}),
      ...(e.endHead ? { endHead: e.endHead } : {}),
      ...(e.routing ? { routing: e.routing } : {}),
    });
    edgeIds.push(doc.edges[doc.edges.length - 1]!.id);
  }

  const placed = new Map(doc.nodes.map((n) => [n.id, n]));
  const moved = template.nodes
    .filter((n) => {
      const now = placed.get(n.id);
      return !!now && (now.x !== n.x || now.y !== n.y || now.w !== n.w || now.h !== n.h);
    })
    .map((n) => n.id);
  doc = rerouteAfterMove(doc, [...moved, newId], {
    ...(options.containerKinds ? { containerKinds: options.containerKinds } : {}),
    ...(canvas ? { frames: { drill: canvas } } : {}),
  });

  return { template: doc, nodeId: newId, edgeIds, side, moved };
}
