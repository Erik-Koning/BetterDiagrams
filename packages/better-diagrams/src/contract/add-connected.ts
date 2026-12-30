/**
 * add-connected.ts — a new box beside one already drawn, wired to it.
 *
 * What the hierarchy view's "add above" and "add below" make: a box that
 * leads into this one, or one this one leads to. A document is a picture as
 * well as a graph, so the new box needs a place on the canvas too — the best
 * fit beside the box it is wired to, so going back to the diagram finds it
 * where the line says it is:
 *
 *  1. WHICH SIDE. The way the flow already runs from the box: toward what it
 *     leads to, for a box it leads to; away from what leads into it, when it
 *     leads nowhere yet; and with no lines at all, the document's direction
 *     (`settings.layout.direction`, else the way its lanes run, else right).
 *     The other way round for a box that leads into it. In a swimlane the
 *     side is along the lane: a step's lane is who does it, and the new step
 *     is done by the same role until someone moves it.
 *
 *  2. WHERE. Straight out from the box at the arrangement's rank gap
 *     (`layoutGaps`), level with it. That spot taken, the nearest free one:
 *     fanned beside it, or further out — quick-add's search, never across a
 *     lane's edge. Nothing free within reach, it goes straight out anyway:
 *     an overlap the user can drag apart beats a box that lands somewhere
 *     they were not looking.
 *
 *  3. ROOM. The new box is a sibling of the one it is wired to, in the same
 *     frame, and the frame grows to hold it. In a swimlane every lane of the
 *     pool grows with it, so the lanes stay one length. A frame that grows up
 *     or left moves its contents back by as much, so they stay where they
 *     were on the canvas; nothing else moves.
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
import { LANE_BAND, laneRuns } from "./shapes";
import { addTopic, movedBetween } from "./tree-edit";
import { TOPIC_KIND, isTopicKind } from "./trees";
import { zoneAt } from "./zones";

/** The side of the box the new one goes on. */
export type ConnectedSide = "top" | "right" | "bottom" | "left";

export interface AddConnectedOptions {
  /**
   * Which way the new line runs. `"after"`: from the box to the new one — what
   * it leads to, under it in a hierarchy. `"before"`: from the new one to the
   * box — what leads into it, above it.
   */
  direction: "after" | "before";
  /**
   * The new box: its kind and anything else a node carries. Without an `id`
   * one is made from the label (or kind); without `w`/`h`, the kind's default
   * size. Position, parent and zone are decided here.
   */
  node?: NodeInput;
  /** Anything else the new line carries. Without an `id` one is made from its ends. */
  edge?: Partial<Omit<DiagramEdge, "source" | "target">>;
  /** The side to put it on, rather than the way the flow runs. */
  side?: ConnectedSide;
  containerKinds?: readonly string[];
  /** The arrangement's gaps. Unset, the document's own (`layoutGaps`). */
  rankGap?: number;
  nodeGap?: number;
}

export interface AddConnectedResult {
  template: DiagramTemplate;
  /** The new box. */
  nodeId: string;
  /** The line between it and the box it was added beside. */
  edgeId: string;
  /** The side it went on. */
  side: ConnectedSide;
  /** Frames that grew to hold it, and what moved with them. Empty when there was room already. */
  moved: string[];
}

type Axis = "x" | "y";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A frame's inset round what it holds, and the room it keeps for its name: Tidy's, as insert-on-line keeps. */
const FRAME_PAD = 24;
const FRAME_HEADER = 48;
/** The narrowest clearance the new box keeps from what is beside it. */
const MIN_GAP = 24;
/** Slots tried either side of the straight-out one, and how many steps further out: quick-add's. */
const FAN_SLOTS = 6;
const OUT_STEPS = 8;

const spanOf = (r: Rect, axis: Axis): [number, number] => (axis === "x" ? [r.x, r.x + r.w] : [r.y, r.y + r.h]);
/** Strict, so two boxes that merely touch do not overlap. */
const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

const SIDE_VECTOR: Record<ConnectedSide, { axis: Axis; sign: 1 | -1 }> = {
  right: { axis: "x", sign: 1 },
  left: { axis: "x", sign: -1 },
  bottom: { axis: "y", sign: 1 },
  top: { axis: "y", sign: -1 },
};

/**
 * Add a box beside `anchorId`, wired to it: `anchor → new` for `"after"`,
 * `new → anchor` for `"before"`, placed at the best fit beside it. See the
 * file comment for where it goes. Pure; the input is never touched.
 *
 * Null when there is no such box. Throws when `node.id` or `edge.id` is
 * already in use.
 */
export function addConnected(
  template: DiagramTemplate,
  anchorId: string,
  options: AddConnectedOptions,
): AddConnectedResult | null {
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const anchor = byId.get(anchorId);
  if (!anchor) return null;
  // Under a topic of a mind map is another one, which the map places (tree-edit.ts).
  if (isTopicKind(anchor.kind) && (options.node?.kind ?? anchor.kind) === anchor.kind) {
    const side = options.side === "left" || options.side === "right" ? options.side : undefined;
    const added = addTopic(template, anchorId, options.direction === "after" ? "under" : "over", options.node, { ...(options.containerKinds ? { containerKinds: options.containerKinds } : {}), ...(side && anchor.kind === TOPIC_KIND && options.direction === "after" ? { side } : {}) });
    if (added) {
      const edgeId = options.direction === "after" ? added.edgeId! : added.template.edges.find((e) => e.source === added.nodeId && e.target === anchorId)!.id;
      const [from, to] = [added.template.nodes.find((n) => n.id === anchorId)!, added.template.nodes.find((n) => n.id === added.nodeId)!];
      return { template: added.template, nodeId: added.nodeId, edgeId, side: to.x + to.w / 2 < from.x + from.w / 2 ? "left" : "right", moved: movedBetween(template, added.template) };
    }
  }

  const cards = cardParentIdsOf(template, options.containerKinds);
  const frameOf = frameResolver(template, cards);
  const canvas = frameOf(anchor.id);
  const containerSet = new Set(options.containerKinds ?? CONTAINER_KINDS);

  const parentOf = (n: DiagramNode) => (n.parentId ? byId.get(n.parentId) : undefined);
  /** The frames round a node on its own canvas, innermost first. */
  const framesRound = (n: DiagramNode): DiagramNode[] => {
    const out: DiagramNode[] = [];
    const guard = new Set([n.id]);
    for (let p = parentOf(n); p && !guard.has(p.id) && !cards.has(p.id); p = parentOf(p)) {
      guard.add(p.id);
      out.push(p);
    }
    return out;
  };
  const canvasPos = (n: DiagramNode) =>
    framesRound(n).reduce((at, p) => ({ x: at.x + p.x, y: at.y + p.y }), { x: n.x, y: n.y });
  const centreOf = (n: DiagramNode) => {
    const at = canvasPos(n);
    return { x: at.x + n.w / 2, y: at.y + n.h / 2 };
  };

  /** What the new box's `parentId` is: the box's own parent, a frame or the card whose canvas this is. */
  const parentId = anchor.parentId && byId.has(anchor.parentId) ? anchor.parentId : null;
  /** The frame it is drawn in on this canvas — none at the top of a canvas. */
  const host = parentId && !cards.has(parentId) ? byId.get(parentId)! : null;
  const lane = host && LANE_KINDS.includes(host.kind as string) ? laneRuns(host) : null;
  const after = options.direction === "after";

  // ── Which side ───────────────────────────────────────────────────────────
  const ends = (outgoing: boolean): DiagramNode[] =>
    template.edges
      .filter((e) => e.source !== e.target && (outgoing ? e.source === anchor.id : e.target === anchor.id))
      .map((e) => byId.get(outgoing ? e.target : e.source))
      .filter((n): n is DiagramNode => !!n && frameOf(n.id) === canvas);
  const here = centreOf(anchor);
  /** The average way from the box to a set of others, turned round when `sign` is -1. */
  const pull = (list: readonly DiagramNode[], sign: number): { x: number; y: number } | null => {
    if (!list.length) return null;
    let x = 0;
    let y = 0;
    for (const n of list) {
      const c = centreOf(n);
      x += c.x - here.x;
      y += c.y - here.y;
    }
    return Math.abs(x) + Math.abs(y) < 1 ? null : { x: (sign * x) / list.length, y: (sign * y) / list.length };
  };
  const docWay = (): { x: number; y: number } => {
    const asked = template.settings?.layout?.direction;
    const way =
      asked === "down" ? { x: 0, y: 1 } : asked === "up" ? { x: 0, y: -1 } : asked === "left" ? { x: -1, y: 0 } : asked === "right" ? { x: 1, y: 0 } : lane === "down" ? { x: 0, y: 1 } : { x: 1, y: 0 };
    return after ? way : { x: -way.x, y: -way.y };
  };
  let axis: Axis;
  let sign: number;
  if (options.side) {
    ({ axis, sign } = SIDE_VECTOR[options.side]);
  } else {
    const way = pull(ends(after), 1) ?? pull(ends(!after), -1) ?? docWay();
    axis = lane ? (lane === "across" ? "x" : "y") : Math.abs(way.x) >= Math.abs(way.y) ? "x" : "y";
    sign = Math.sign(axis === "x" ? way.x : way.y) || (after ? 1 : -1);
  }
  const side: ConnectedSide = axis === "x" ? (sign > 0 ? "right" : "left") : sign > 0 ? "bottom" : "top";
  const cross: Axis = axis === "x" ? "y" : "x";

  // ── The new box ──────────────────────────────────────────────────────────
  const input = options.node ?? {};
  const kind = (input.kind ?? "service") as string;
  const preset = KIND_DEFAULT_SIZE[kind] ?? KIND_DEFAULT_SIZE.default!;
  const size = { w: input.w ?? preset.w, h: input.h ?? preset.h };
  const up = hangAbove({ gates: input.gates, kind, label: input.label ?? "" });
  const down = hangBelow({ kind, label: input.label ?? "", assignees: input.assignees });

  const gaps = layoutGaps(template);
  const rankGap = options.rankGap ?? gaps.rankGap;
  const nodeGap = options.nodeGap ?? gaps.nodeGap;
  const besideGap = Math.min(nodeGap, MIN_GAP);

  // ── Where ────────────────────────────────────────────────────────────────
  // Everything here is in the parent's own coordinates, where its children are.
  const ownParent = (n: DiagramNode) => (n.parentId && byId.has(n.parentId) ? n.parentId : null);
  const footprint = (n: { x: number; y: number; w: number; h: number; up: number; down: number }): Rect => ({
    x: n.x,
    y: n.y - n.up,
    w: n.w,
    h: n.h + n.up + n.down,
  });
  const obstacles = template.nodes
    .filter((n) => !n.outside && ownParent(n) === parentId)
    .map((n) => footprint({ ...n, up: hangAbove(n), down: hangBelow(n) }));
  const a = footprint({ ...anchor, up: hangAbove(anchor), down: hangBelow(anchor) });

  /** Across a lane, the band it gives what it holds — what it already gives its steps, at least. */
  const laneBand: [number, number] | null = (() => {
    if (!host || !lane) return null;
    const banded = (cross === "x") === (lane === "across");
    const lead = banded ? LANE_BAND + FRAME_PAD / 2 : FRAME_PAD;
    const extent = cross === "x" ? host.w : host.h;
    const kids = obstacles.map((o) => spanOf(o, cross));
    return [Math.min(lead, ...kids.map((k) => k[0])), Math.max(extent - FRAME_PAD, ...kids.map((k) => k[1]))];
  })();

  const crossSize = cross === "x" ? size.w : size.h;
  const [hangLo, hangHi] = cross === "y" ? [up, down] : [0, 0];
  const baseCross = (cross === "x" ? a.x + a.w / 2 : anchor.y + anchor.h / 2) - crossSize / 2;
  const baseAlong =
    sign > 0
      ? spanOf(a, axis)[1] + rankGap + (axis === "y" ? up : 0)
      : spanOf(a, axis)[0] - rankGap - (axis === "x" ? size.w : size.h + down);
  const fanStep = crossSize + hangLo + hangHi + nodeGap;
  const outStep = (axis === "x" ? size.w : size.h + up + down) + rankGap;

  const boxAt = (along: number, across: number): Rect =>
    axis === "x" ? { x: along, y: across, w: size.w, h: size.h } : { x: across, y: along, w: size.w, h: size.h };
  const fits = (box: Rect): boolean => {
    const foot = footprint({ ...box, up, down });
    if (laneBand) {
      const [c0, c1] = spanOf(foot, cross);
      if (c0 < laneBand[0] || c1 > laneBand[1]) return false;
    }
    const padded = { x: foot.x - besideGap, y: foot.y - besideGap, w: foot.w + 2 * besideGap, h: foot.h + 2 * besideGap };
    return !obstacles.some((o) => overlaps(padded, o));
  };

  const candidates: Array<{ box: Rect; d: number }> = [];
  for (let out = 0; out < OUT_STEPS; out++) {
    // 0, +1, -1, +2, -2 …
    for (let slot = 0; slot <= FAN_SLOTS * 2; slot++) {
      const k = slot === 0 ? 0 : slot % 2 ? (slot + 1) / 2 : -slot / 2;
      const along = baseAlong + sign * out * outStep;
      const across = baseCross + k * fanStep;
      candidates.push({ box: boxAt(along, across), d: Math.hypot(out * outStep, k * fanStep) });
    }
  }
  // Stable, so equal distances keep the order above.
  candidates.sort((p, q) => p.d - q.d);
  let spot = candidates.find((c) => fits(c.box))?.box;
  if (!spot) {
    // Straight out anyway — held inside a lane's band, where the band is wide enough.
    let across = baseCross;
    if (laneBand && laneBand[1] - laneBand[0] >= crossSize + hangLo + hangHi) {
      across = Math.min(Math.max(across, laneBand[0] + hangLo), laneBand[1] - hangHi - crossSize);
    }
    spot = boxAt(baseAlong, across);
  }

  // ── The new box and its line ─────────────────────────────────────────────
  const nodeId = input.id ?? uniqueId(template, input.label || kind);
  if (byId.has(nodeId)) throw new Error(`A node with id "${nodeId}" already exists`);
  const { zoneId: _zone, parentId: _parent, x: _x, y: _y, ...rest } = input;
  const fresh: DiagramNode = withoutUndefined({
    label: input.label ?? nodeId,
    icon: "none",
    description: "",
    ...rest,
    id: nodeId,
    kind,
    parentId,
    x: Math.round(spot.x),
    y: Math.round(spot.y),
    w: size.w,
    h: size.h,
  });
  let nodes = [...template.nodes, fresh];

  // ── Room ─────────────────────────────────────────────────────────────────
  const index = () => new Map(nodes.map((n, i) => [n.id, i]));
  const isOpen = (n: DiagramNode) =>
    containerSet.has(n.kind as string) && !n.collapsed && !cards.has(n.id) && template.settings?.groupContents !== "hide";
  const set = (id: string, change: Partial<DiagramNode>) => {
    nodes = nodes.map((n) => (n.id === id ? { ...n, ...change } : n));
  };
  const shiftChildren = (frameId: string, dx: number, dy: number) => {
    if (!dx && !dy) return;
    nodes = nodes.map((n) => (n.parentId === frameId ? { ...n, x: n.x + dx, y: n.y + dy } : n));
  };
  /** The inset a frame keeps on one side: Tidy's, never more than it already gives its other children. */
  const inset = (cap: number, gaps: number[]) => Math.max(0, Math.min(cap, ...gaps));

  /** Grow the frame `frameId` to hold `child` (one of its children, as it now is), then what holds the frame. */
  const grow = (frameId: string, childId: string): void => {
    const at = index();
    const frame = nodes[at.get(frameId) ?? -1];
    const child = nodes[at.get(childId) ?? -1];
    if (!frame || !child || !isOpen(frame)) return;
    const others = nodes.filter((n) => n.parentId === frame.id && !n.outside && n.id !== child.id);
    const c = footprint({ ...child, up: hangAbove(child), down: hangBelow(child) });
    const runs = LANE_KINDS.includes(frame.kind as string) ? laneRuns(frame) : null;

    if (runs) {
      // A lane: along the run, every lane of the pool alike; across it, this
      // lane alone, and the lanes past it move along.
      const along: Axis = runs === "across" ? "x" : "y";
      const acrossAxis: Axis = along === "x" ? "y" : "x";
      const length = along === "x" ? frame.w : frame.h;
      const breadth = along === "x" ? frame.h : frame.w;
      const spans = (axisOf: Axis) => others.map((n) => spanOf(footprint({ ...n, up: hangAbove(n), down: hangBelow(n) }), axisOf));
      const leadCap = LANE_BAND + FRAME_PAD / 2;
      const runSpans = spans(along);
      const lead = inset(leadCap, runSpans.map((s) => s[0]));
      const tail = inset(FRAME_PAD, runSpans.map((s) => length - s[1]));
      const [r0, r1] = spanOf(c, along);
      const before = Math.max(0, lead - r0);
      const beyond = Math.max(0, r1 + before + tail - (length + before));
      const crossSpans = spans(acrossAxis);
      const near = inset(FRAME_PAD, crossSpans.map((s) => s[0]));
      const far = inset(FRAME_PAD, crossSpans.map((s) => breadth - s[1]));
      const [q0, q1] = spanOf(c, acrossAxis);
      const top = Math.max(0, near - q0);
      const bottom = Math.max(0, q1 + top + far - (breadth + top));

      if (before || beyond) {
        const pool = nodes.filter(
          (n) => LANE_KINDS.includes(n.kind as string) && (n.parentId ?? null) === (frame.parentId ?? null) && laneRuns(n) === runs,
        );
        for (const l of pool) {
          if (along === "x") set(l.id, { x: l.x - before, w: l.w + before + beyond });
          else set(l.id, { y: l.y - before, h: l.h + before + beyond });
          if (before) shiftChildren(l.id, along === "x" ? before : 0, along === "y" ? before : 0);
        }
      }
      if (top || bottom) {
        const now = nodes[index().get(frame.id)!]!;
        const end = acrossAxis === "y" ? now.y + now.h : now.x + now.w;
        const more = top + bottom;
        for (const l of nodes.filter((n) => n.id !== now.id && LANE_KINDS.includes(n.kind as string) && (n.parentId ?? null) === (now.parentId ?? null))) {
          const start = acrossAxis === "y" ? l.y : l.x;
          if (start >= end - 1) set(l.id, acrossAxis === "y" ? { y: l.y + more } : { x: l.x + more });
        }
        set(now.id, acrossAxis === "y" ? { h: now.h + more } : { w: now.w + more });
        shiftChildren(now.id, acrossAxis === "x" ? top : 0, acrossAxis === "y" ? top : 0);
      }
      if (!before && !beyond && !top && !bottom) return;
      // What holds the pool, round every lane of it.
      const pool = nodes.filter((n) => LANE_KINDS.includes(n.kind as string) && (n.parentId ?? null) === (frame.parentId ?? null));
      if (frame.parentId) for (const l of pool) grow(frame.parentId, l.id);
      return;
    }

    const left = inset(FRAME_PAD, others.map((n) => n.x));
    const topInset = inset(FRAME_HEADER, others.map((n) => n.y - hangAbove(n)));
    const right = inset(FRAME_PAD, others.map((n) => frame.w - n.x - n.w));
    const bottomInset = inset(FRAME_PAD, others.map((n) => frame.h - n.y - n.h - hangBelow(n)));
    const dx = Math.max(0, left - c.x);
    const dy = Math.max(0, topInset - c.y);
    const w = Math.max(frame.w + dx, c.x + dx + c.w + right);
    const h = Math.max(frame.h + dy, c.y + dy + c.h + bottomInset);
    if (!dx && !dy && w === frame.w && h === frame.h) return;
    shiftChildren(frame.id, dx, dy);
    set(frame.id, { x: frame.x - dx, y: frame.y - dy, w, h });
    if (frame.parentId) grow(frame.parentId, frame.id);
  };
  if (host) grow(host.id, nodeId);

  // ── Room round what grew ─────────────────────────────────────────────────
  // A frame grown to hold the box can reach over what is beside or below it,
  // outside the frame: that moves along, as what is past a box grown for its
  // name does (fit-labels' room maker), every gap and line-up kept. Not a
  // lane: the pool's lanes grew together above, steps placed to their band,
  // and the room maker would pad those steps as a group's.
  let edges = template.edges;
  let zones = template.zones;
  const grown = new Map<string, Rect>();
  const nowById = new Map(nodes.map((n) => [n.id, n]));
  for (const was of template.nodes) {
    const now = nowById.get(was.id);
    if (now && containerSet.has(was.kind as string) && !LANE_KINDS.includes(was.kind as string) && (now.x !== was.x || now.y !== was.y || now.w !== was.w || now.h !== was.h)) {
      grown.set(was.id, { x: was.x, y: was.y, w: was.w, h: was.h });
    }
  }
  if (grown.size) {
    const roomy = fitNodeLabels(
      { nodes, edges, ...(zones ? { zones } : {}) },
      roomOnly((k) => containerSet.has(k), template.settings?.groupContents === "hide"),
      grown,
    );
    if (roomy) {
      nodes = roomy.nodes;
      edges = roomy.edges;
      zones = roomy.zones ?? zones;
    }
  }

  let doc: DiagramTemplate = { ...template, nodes, edges, ...(zones ? { zones } : {}) };

  // ── Zone ─────────────────────────────────────────────────────────────────
  // As a drop decides it: the zone its centre lands in. Zones are drawn on the
  // root canvas only.
  if (canvas === null && doc.zones?.length) {
    const placed = new Map(doc.nodes.map((n) => [n.id, n]));
    const self = placed.get(nodeId)!;
    let x = self.x + self.w / 2;
    let y = self.y + self.h / 2;
    const guard = new Set([nodeId]);
    for (let p = self.parentId ? placed.get(self.parentId) : undefined; p && !guard.has(p.id); p = p.parentId ? placed.get(p.parentId) : undefined) {
      guard.add(p.id);
      x += p.x;
      y += p.y;
    }
    const zone = zoneAt(doc.zones, x, y);
    if (zone) doc = { ...doc, nodes: doc.nodes.map((n) => (n.id === nodeId ? { ...n, zoneId: zone.id } : n)) };
  }

  const [source, target] = after ? [anchor.id, nodeId] : [nodeId, anchor.id];
  doc = addEdge(doc, { label: "", ...withoutUndefined(options.edge ?? {}), source, target });
  const edgeId = doc.edges[doc.edges.length - 1]!.id;

  const placed = new Map(doc.nodes.map((n) => [n.id, n]));
  const moved = template.nodes
    .filter((n) => {
      const now = placed.get(n.id);
      return !!now && (now.x !== n.x || now.y !== n.y || now.w !== n.w || now.h !== n.h);
    })
    .map((n) => n.id);
  // Right-angle connectors an arrangement routed go by way of where their
  // boxes were: route them again, as a drag does.
  doc = rerouteAfterMove(doc, [...moved, nodeId], {
    ...(options.containerKinds ? { containerKinds: options.containerKinds } : {}),
    ...(canvas ? { frames: { drill: canvas } } : {}),
  });

  return { template: doc, nodeId, edgeId, side, moved };
}
