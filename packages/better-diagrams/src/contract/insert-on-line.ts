/**
 * insert-on-line.ts — a box set into a line that is already drawn.
 *
 * Right-click the line A → B, pick what goes in, and it becomes A → new → B.
 * Where the new box lands:
 *
 *  1. WHICH FRAME. The innermost open frame round the spot that was picked,
 *     and never further out than the frame that holds both ends: inside a
 *     group when the spot is inside it, in the lane under the pointer in a
 *     swimlane chart, beside the ends otherwise.
 *
 *  2. WHERE IN IT. Between the two ends, the way the line runs — across for
 *     two boxes side by side, down for two stacked, either for a diagonal —
 *     as near the spot as the boxes either side leave room for, and level
 *     with the ends when they are level with each other. A few such spots
 *     are measured; the one that moves least and sits nearest the pick wins.
 *
 *  3. ROOM. Where there is no room for the box and a gap either side, the
 *     layout opens out the way it does for a name that grew (fit-labels.ts):
 *     everything past the spot moves along by what is missing, frames grow
 *     to keep holding what they hold, zones stretch and waypoints move with
 *     what they ran between. Rows and columns stay lined up; nothing is
 *     re-laid. The gap is the one the two ends kept, no wider than the
 *     arrangement's own rank gap (`layoutGaps`: the document's spacing and
 *     stored gaps), so the new box sits in the rhythm the picture already
 *     has. In a swimlane chart every lane of the pool opens at once, so the
 *     lanes stay one length and the steps after the spot keep their columns.
 *
 * The line's look and meaning go to both halves. What belongs to one end
 * stays with that end — its head, its role text, its field, its pinned side —
 * and the first half keeps the line's id, label and number. A path that
 * walked the line walks through the new box.
 */
import { fitNodeLabels, type FitContext } from "./fit-labels";
import { layoutGaps } from "./arrange";
import { rerouteAfterMove } from "./route-lines";
import { cardParentIdsOf, frameResolver } from "./layout-frames";
import { uniqueId, type NodeInput } from "./edit";
import {
  CONTAINER_KINDS,
  KIND_DEFAULT_SIZE,
  LANE_KINDS,
  POINT_KINDS,
  hangAbove,
  hangBelow,
  type DiagramEdge,
  type DiagramNode,
  type DiagramTemplate,
} from "./schema";
import { LANE_BAND, laneRuns } from "./shapes";
import { addTopic, movedBetween } from "./tree-edit";
import { isBranch } from "./trees";
import { zoneAt } from "./zones";

export interface InsertOnLineOptions {
  /**
   * The box to set in: its kind and anything else a node carries. Without an
   * `id` one is made from the label (or kind); without `w`/`h`, the kind's
   * default size. Position, parent and zone are decided here.
   */
  node?: NodeInput;
  /**
   * Where on the line it was picked, in the coordinates of the canvas the
   * line is drawn on (see `level`). Absent: the middle of the gap between
   * the two ends.
   */
  at?: { x: number; y: number };
  /**
   * The drilled-in level `at` was measured on, as the editor shows it: the
   * focused node's children in their own coordinates. Absent: the root canvas.
   */
  level?: string | null;
  containerKinds?: readonly string[];
  /**
   * Kinds that are a bare dot (the built-in `point`). A dot set into a line
   * is a junction on it, not a step: it keeps only the narrowest gap, so on
   * any line long enough to see it goes in without moving anything.
   */
  pointKinds?: readonly string[];
  /** The arrangement's gaps. Unset, the document's own (`layoutGaps`). */
  rankGap?: number;
  nodeGap?: number;
}

export interface InsertOnLineResult {
  template: DiagramTemplate;
  /** The new box. */
  nodeId: string;
  /** The two halves: source → new (it keeps the line's id), then new → target. */
  edgeIds: [string, string];
  /** Boxes that moved or grew to make room. Empty when there was room already. */
  moved: string[];
}

type Axis = "x" | "y";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The narrowest gap the new box keeps from what is either side of it. */
const MIN_GAP = 24;
/** A frame's inset round what it holds, and the room it keeps for its name: Tidy's. */
const FRAME_PAD = 24;
const FRAME_HEADER = 48;
/** How near the middle of a gap a box has to land to be set in the middle of it. */
const CENTRE_SNAP = 16;
/** Ends this close across are level: the box goes on their line, wherever it was picked. */
const LEVEL = 2;

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const spanOf = (r: Rect, axis: Axis): [number, number] => (axis === "x" ? [r.x, r.x + r.w] : [r.y, r.y + r.h]);
const mid = (r: Rect, axis: Axis) => (axis === "x" ? r.x + r.w / 2 : r.y + r.h / 2);
const across = (axis: Axis): Axis => (axis === "x" ? "y" : "x");

function withoutUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

/** The middle of the gap between two boxes, axis by axis; their centres' middle where they overlap. */
function gapMiddle(a: Rect, b: Rect): { x: number; y: number } {
  const one = (axis: Axis) => {
    const [a0, a1] = spanOf(a, axis);
    const [b0, b1] = spanOf(b, axis);
    if (a1 <= b0) return (a1 + b0) / 2;
    if (b1 <= a0) return (b1 + a0) / 2;
    return (mid(a, axis) + mid(b, axis)) / 2;
  };
  return { x: one("x"), y: one("y") };
}

/** The fit pass with nothing to fit: only the room-making, for a box this module grew. */
export function roomOnly(isContainer: (kind: string) => boolean, foldAll: boolean): FitContext {
  return {
    shapeOf: () => "card",
    skips: () => true,
    isContainer,
    isProcess: () => false,
    wrapped: (_node, box) => box,
    diamondColumn: (_node, box) => box.w,
    foldAll,
  };
}

/**
 * The steps of a path that walked from `a` to `b` (either way) along the
 * line, with the new box between them. The line's id, where a path named it,
 * goes: each half is the only line between its two ends.
 */
function walkThrough(steps: readonly string[], a: string, b: string, edgeId: string, inserted: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    out.push(step);
    if (step !== a && step !== b) continue;
    const other = step === a ? b : a;
    if (steps[i + 1] === edgeId && steps[i + 2] === other) {
      out.push(inserted);
      i += 1; // the line's id
    } else if (steps[i + 1] === other) {
      out.push(inserted);
    }
  }
  return out;
}

/**
 * Which lines `insertOnLine` can set a box into, as a test built once for the
 * document: a line between two elements on the same canvas, not a loop. A
 * line into a card's inside is drawn to the card on the card's own level, but
 * its far end is on another canvas, and no box can go between the two.
 */
export function lineTakesABox(template: DiagramTemplate, containerKinds?: readonly string[]): (edgeId: string) => boolean {
  const edges = new Map(template.edges.map((e) => [e.id, e]));
  const ids = new Set(template.nodes.map((n) => n.id));
  const frameOf = frameResolver(template, cardParentIdsOf(template, containerKinds));
  return (edgeId) => {
    const edge = edges.get(edgeId);
    return !!edge && edge.source !== edge.target && ids.has(edge.source) && ids.has(edge.target) && frameOf(edge.source) === frameOf(edge.target);
  };
}

/**
 * Set a new box into a line: the line from A to B becomes A → new → B, the
 * box placed between them near `at`, the layout opened out round it where
 * there is no room. See the file comment for where it goes and how room is
 * made. Pure; the input is never touched.
 *
 * Null when there is no such line, the line is a loop on one box, or its two
 * ends are on different canvases (one end inside a card's drill-in detail).
 * Throws when `node.id` is already in use.
 */
export function insertOnLine(
  template: DiagramTemplate,
  edgeId: string,
  options: InsertOnLineOptions = {},
): InsertOnLineResult | null {
  const edge = template.edges.find((e) => e.id === edgeId);
  if (!edge || edge.source === edge.target) return null;
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const a = byId.get(edge.source);
  const b = byId.get(edge.target);
  if (!a || !b) return null;
  // Into a mind map's branch goes a topic, between the two it joins (tree-edit.ts).
  if (isBranch(edge.relation) && (options.node?.kind ?? b.kind) === b.kind) {
    const added = addTopic(template, b.id, "over", options.node, options);
    const onto = added?.template.edges.find((e) => e.source === added.nodeId && e.target === b.id);
    if (added && onto) return { template: added.template, nodeId: added.nodeId, edgeIds: [edgeId, onto.id], moved: movedBetween(template, added.template) };
  }

  const containerSet = new Set(options.containerKinds ?? CONTAINER_KINDS);
  const cards = cardParentIdsOf(template, options.containerKinds);
  const frameOf = frameResolver(template, cards);
  const frame = frameOf(a.id);
  if (frameOf(b.id) !== frame) return null;
  const foldAll = template.settings?.groupContents === "hide";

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
  /** Where a node's top-left is on its canvas. */
  const canvasPos = (n: DiagramNode) =>
    framesRound(n).reduce((at, p) => ({ x: at.x + p.x, y: at.y + p.y }), { x: n.x, y: n.y });
  const canvasRect = (n: DiagramNode): Rect => ({ ...canvasPos(n), w: n.w, h: n.h });
  const inside = (n: DiagramNode, of: DiagramNode) => framesRound(n).some((p) => p.id === of.id);

  const ra = canvasRect(a);
  const rb = canvasRect(b);
  let at = options.at ? { ...options.at } : gapMiddle(ra, rb);
  if (options.at && options.level) {
    // A drilled level shows its children at their own coordinates: inside a
    // card those ARE its canvas's, inside a group they are the group's.
    const level = byId.get(options.level);
    if (level && !cards.has(level.id)) {
      const o = canvasPos(level);
      at = { x: at.x + o.x, y: at.y + o.y };
    }
  }

  // ── Which frame ──────────────────────────────────────────────────────────
  // The innermost frame holding both ends (or one end, holding the other).
  const roundB = new Set([b, ...framesRound(b)].map((n) => n.id));
  const shared = [a, ...framesRound(a)].find((n) => roundB.has(n.id)) ?? null;
  const isOpen = (n: DiagramNode) => containerSet.has(n.kind as string) && !n.collapsed && !foldAll;
  const holdsPoint = (r: Rect) => at.x >= r.x && at.x <= r.x + r.w && at.y >= r.y && at.y <= r.y + r.h;
  const host =
    template.nodes
      .filter(
        (n) =>
          isOpen(n) &&
          frameOf(n.id) === frame &&
          (shared === null || n.id === shared.id || inside(n, shared)) &&
          (n.id === shared?.id || (n.id !== a.id && n.id !== b.id && !inside(n, a) && !inside(n, b))) &&
          holdsPoint(canvasRect(n)),
      )
      .sort((p, q) => framesRound(q).length - framesRound(p).length)[0] ?? shared;
  /** What the new box's `parentId` is: its frame, else the card whose canvas this is. */
  const parentId = host?.id ?? frame;
  const origin = host ? canvasPos(host) : { x: 0, y: 0 };
  const local = (r: Rect): Rect => ({ ...r, x: r.x - origin.x, y: r.y - origin.y });
  const la = local(ra);
  const lb = local(rb);
  const pick = { x: at.x - origin.x, y: at.y - origin.y };

  // ── The new box ──────────────────────────────────────────────────────────
  const input = options.node ?? {};
  const kind = (input.kind ?? "service") as string;
  const preset = KIND_DEFAULT_SIZE[kind] ?? KIND_DEFAULT_SIZE.default;
  const size = { w: input.w ?? preset.w, h: input.h ?? preset.h };
  const above = hangAbove({ gates: input.gates });
  const below = hangBelow({ kind, label: input.label ?? "", assignees: input.assignees });

  // What is already on this level, and the room each takes (what hangs off it included).
  const ownParent = (n: DiagramNode) => (n.parentId && byId.has(n.parentId) ? n.parentId : null);
  const siblings = template.nodes.filter((n) => !n.outside && ownParent(n) === parentId);
  const footprint = (n: DiagramNode): Rect => {
    const up = hangAbove(n);
    return { x: n.x, y: n.y - up, w: n.w, h: n.h + up + hangBelow(n) };
  };
  const obstacles = siblings.map((n) => ({ id: n.id, box: footprint(n) }));
  /** The box on this level that stands for an end: the end itself, or the frame it is in. */
  const standIn = (end: DiagramNode) => [end, ...framesRound(end)].find((n) => ownParent(n) === parentId && n.id !== host?.id);
  const standA = standIn(a)?.id;
  const standB = standIn(b)?.id;

  const gaps = layoutGaps(template);
  const rankGap = options.rankGap ?? gaps.rankGap;
  const nodeGap = options.nodeGap ?? gaps.nodeGap;
  /** Clearance from what is beside the box rather than either side of it along the line. */
  const besideGap = Math.min(nodeGap, MIN_GAP);
  const dot = (options.pointKinds ?? POINT_KINDS).includes(kind);

  const lane = host && LANE_KINDS.includes(host.kind as string) ? laneRuns(host) : null;
  /** The span a frame gives what it holds, along one axis — what it already gives its children, at least. */
  const inner = (axis: Axis): [number, number] => {
    if (!host) return [-Infinity, Infinity];
    const banded = lane !== null && (axis === "x") === (lane === "across");
    const lead = banded ? LANE_BAND + FRAME_PAD / 2 : axis === "y" && !lane ? FRAME_HEADER : FRAME_PAD;
    const extent = axis === "x" ? host.w : host.h;
    const kids = obstacles.map((o) => spanOf(o.box, axis));
    return [Math.min(lead, ...kids.map((k) => k[0])), Math.max(extent - FRAME_PAD, ...kids.map((k) => k[1]))];
  };

  // ── Where in it ──────────────────────────────────────────────────────────
  const apart = (axis: Axis) => {
    const [a0, a1] = spanOf(la, axis);
    const [b0, b1] = spanOf(lb, axis);
    return Math.max(b0 - a1, a0 - b1);
  };
  const axes: Axis[] =
    apart("x") > 0 && apart("y") <= 0 ? ["x"] : apart("y") > 0 && apart("x") <= 0 ? ["y"] : ["x", "y"];
  /** The way the line mostly runs: a tie-break between two equally good spots. */
  const main: Axis = Math.abs(mid(lb, "x") - mid(la, "x")) >= Math.abs(mid(lb, "y") - mid(la, "y")) ? "x" : "y";

  interface Spot {
    axis: Axis;
    box: Rect;
    /** The far side of what is before the box along the line, and the near side of what is after it. */
    lo: number;
    hi: number;
    gap: number;
    /** How much room is missing. */
    short: number;
    cost: number;
  }
  const spots: Spot[] = [];
  for (const axis of axes) {
    const cross = across(axis);
    const length = axis === "x" ? size.w : size.h;
    const [first, firstStand, second, secondStand] =
      mid(la, axis) <= mid(lb, axis) ? [la, standA, lb, standB] : [lb, standB, la, standA];
    const near = spanOf(first, axis)[1];
    const far = spanOf(second, axis)[0];
    const kept = far - near;
    const gap = dot
      ? MIN_GAP
      : kept > 0
        ? clamp(kept, MIN_GAP, Math.max(MIN_GAP, rankGap))
        : Math.max(MIN_GAP, rankGap);
    const along = axis === "x" ? pick.x : pick.y;
    const pivot = near < far ? clamp(along, near, far) : (mid(first, axis) + mid(second, axis)) / 2;

    const ca = mid(la, cross);
    const cb = mid(lb, cross);
    const levels = Math.abs(ca - cb) <= LEVEL ? [ca] : [...new Set([cross === "x" ? pick.x : pick.y, ca, cb])];
    for (const level of levels) {
      // Across: centred on the level, inside its frame.
      const crossSize = cross === "x" ? size.w : size.h;
      const [hangLo, hangHi] = cross === "y" ? [above, below] : [0, 0];
      let start = level - crossSize / 2;
      const [inLo, inHi] = inner(cross);
      if (inHi - inLo >= crossSize + hangLo + hangHi) start = clamp(start, inLo + hangLo, inHi - hangHi - crossSize);
      const bandLo = start - hangLo - besideGap;
      const bandHi = start + crossSize + hangHi + besideGap;

      // Along: what is in the way either side of the pick.
      let lo = -Infinity;
      let hi = Infinity;
      for (const o of obstacles) {
        const [c0, c1] = spanOf(o.box, cross);
        if (!(c0 < bandHi && bandLo < c1)) continue;
        const [n0, n1] = spanOf(o.box, axis);
        const before = o.id === firstStand ? true : o.id === secondStand ? false : (n0 + n1) / 2 < pivot;
        if (before) lo = Math.max(lo, n1);
        else hi = Math.min(hi, n0);
      }
      lo = Math.max(lo, inner(axis)[0] - gap);
      const need = length + 2 * gap;
      const room = hi - lo;
      let at0: number;
      if (room >= need) {
        at0 = clamp(pivot - length / 2, lo + gap, hi - gap - length);
        const centred = (lo + hi) / 2 - length / 2;
        if (Number.isFinite(centred) && Math.abs(at0 - centred) <= CENTRE_SNAP) at0 = centred;
      } else {
        at0 = lo + gap;
      }
      const box: Rect =
        axis === "x" ? { x: at0, y: start, w: size.w, h: size.h } : { x: start, y: at0, w: size.w, h: size.h };
      const short = room >= need ? 0 : need - room;
      const off = Math.hypot(box.x + box.w / 2 - pick.x, box.y + box.h / 2 - pick.y);
      spots.push({ axis, box, lo, hi, gap, short, cost: short * 4 + off + (axis === main ? 0 : 1) });
    }
  }
  const spot = spots.reduce((best, s) => (s.cost < best.cost ? s : best));

  // ── The new box and the two halves ───────────────────────────────────────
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
    x: Math.round(spot.box.x),
    y: Math.round(spot.box.y),
    w: size.w,
    h: size.h,
  });

  const {
    id: _id,
    source,
    target,
    sourcePart,
    targetPart,
    label,
    labelT,
    tech,
    seq,
    data,
    startHead,
    endHead,
    startBadge,
    endBadge,
    labelAlign,
    startLabel,
    endLabel,
    startField,
    endField,
    start,
    end,
    points: _points,
    ...common
  } = edge;
  const firstHalf: DiagramEdge = withoutUndefined({
    ...common,
    id: edge.id,
    source,
    sourcePart,
    target: nodeId,
    label,
    labelT,
    tech,
    seq,
    data,
    startHead,
    startBadge,
    labelAlign,
    startLabel,
    startField,
    start,
  });
  const secondId = uniqueId({ ...template, nodes: [...template.nodes, fresh] }, `e-${nodeId}-${target}`);
  const secondHalf: DiagramEdge = withoutUndefined({
    ...common,
    id: secondId,
    source: nodeId,
    target,
    targetPart,
    label: "",
    endHead,
    endBadge,
    endLabel,
    endField,
    end,
  });

  let doc: DiagramTemplate = {
    ...template,
    nodes: [...template.nodes, fresh],
    edges: template.edges.flatMap((e) => (e.id === edge.id ? [firstHalf, secondHalf] : [e])),
    ...(template.paths
      ? { paths: template.paths.map((p) => ({ ...p, steps: walkThrough(p.steps, source, target, edge.id, nodeId) })) }
      : {}),
  };

  // ── Room ─────────────────────────────────────────────────────────────────
  if (spot.short > 0) {
    const ctx = roomOnly((k) => containerSet.has(k), foldAll);
    const isX = spot.axis === "x";
    /** Where what moves begins, on this level: everything from here on along the line moves along. */
    const from = spot.lo + Math.max(0, spot.hi - spot.lo - spot.gap);
    const poolAxis: Axis | null = lane ? (lane === "across" ? "x" : "y") : null;
    let opened: ReturnType<typeof fitNodeLabels> = null;
    if (host && poolAxis === spot.axis) {
      // A swimlane: every lane of the pool opens at the same line and grows
      // by as much, then the pool makes room among what is round it.
      const line = (isX ? origin.x : origin.y) + from;
      const pool = template.nodes.filter(
        (n) => LANE_KINDS.includes(n.kind as string) && ownParent(n) === ownParent(host) && frameOf(n.id) === frame,
      );
      const laneIds = new Set(pool.map((n) => n.id));
      const laneStart = new Map(pool.map((n) => [n.id, isX ? canvasPos(n).x : canvasPos(n).y]));
      const poolEnd = Math.max(...pool.map((n) => (laneStart.get(n.id) ?? 0) + (isX ? n.w : n.h)));
      const grow = spot.short;
      const nodes = doc.nodes.map((n): DiagramNode => {
        if (laneIds.has(n.id)) return isX ? { ...n, w: n.w + grow } : { ...n, h: n.h + grow };
        if (n.id === nodeId || !n.parentId || !laneIds.has(n.parentId)) return n;
        const nearSide = (laneStart.get(n.parentId) ?? 0) + (isX ? n.x : n.y);
        if (nearSide < line) return n;
        return isX ? { ...n, x: n.x + grow } : { ...n, y: n.y + grow };
      });
      // Bends inside the pool past the line move with the steps they ran between.
      const edges = doc.edges.map((e): DiagramEdge => {
        if (!e.points?.length) return e;
        const moves = (p: [number, number]) => {
          const v = isX ? p[0] : p[1];
          return v >= line && v < poolEnd;
        };
        if (!e.points.some(moves)) return e;
        return {
          ...e,
          points: e.points.map((p): [number, number] => (moves(p) ? (isX ? [p[0] + grow, p[1]] : [p[0], p[1] + grow]) : p)),
        };
      });
      const lanesBefore = new Map(pool.map((n) => [n.id, { x: n.x, y: n.y, w: n.w, h: n.h }]));
      opened = fitNodeLabels({ ...doc, nodes, edges }, ctx, lanesBefore) ?? { nodes, edges, ...(doc.zones ? { zones: doc.zones } : {}) };
    } else {
      // Room as a grown box makes it: the box "grew" from the room it had
      // (less a gap, so what is after it keeps one) to the room it needs.
      const before: Rect = isX
        ? { x: spot.lo, y: spot.box.y, w: from - spot.lo, h: spot.box.h }
        : { x: spot.box.x, y: spot.lo, w: spot.box.w, h: from - spot.lo };
      opened = fitNodeLabels(doc, ctx, new Map([[nodeId, before]]));
    }
    if (opened) doc = { ...doc, nodes: opened.nodes, edges: opened.edges, ...(opened.zones ? { zones: opened.zones } : {}) };
  }

  // ── Zone ─────────────────────────────────────────────────────────────────
  // As a drop decides it: the zone its centre lands in. Zones are drawn on
  // the root canvas only.
  if (frame === null && doc.zones?.length) {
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

  const after = new Map(doc.nodes.map((n) => [n.id, n]));
  const moved = template.nodes
    .filter((n) => {
      const now = after.get(n.id);
      return !!now && (now.x !== n.x || now.y !== n.y || now.w !== n.w || now.h !== n.h);
    })
    .map((n) => n.id);
  // Right-angle connectors an arrangement routed go by way of where their
  // boxes were: route them again, as a drag does.
  doc = rerouteAfterMove(doc, [...moved, nodeId], {
    ...(options.containerKinds ? { containerKinds: options.containerKinds } : {}),
    ...(frame ? { frames: { drill: frame } } : {}),
  });

  return { template: doc, nodeId, edgeIds: [firstHalf.id, secondHalf.id], moved };
}
