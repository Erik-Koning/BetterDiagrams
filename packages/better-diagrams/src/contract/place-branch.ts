/**
 * place-branch.ts — boxes that now hang under a box in the hierarchy, set down
 * on the canvas beside its other children, together.
 *
 * Moving a box under another (hierarchy-edit.ts' `moveUnder`) and building an
 * outline under a box (outline.ts) both end with boxes the lines put under a
 * parent while the canvas has them somewhere else — or nowhere yet. Left
 * there, the diagram draws a long line across the canvas to a box that reads
 * as part of something else. This sets them down where a box added there
 * would go (add-sibling.ts, add-connected.ts), as one block that keeps the
 * offsets between its boxes, so a branch keeps its shape:
 *
 *  1. WHERE. Beside the parent's other children: across the flow from them,
 *     after the last, level with it along the flow — the hierarchy reads
 *     siblings in canvas order, so the block's boxes come last in the row.
 *     A parent with no other children: out from it along the flow, at the
 *     arrangement's rank gap and centred on it; that spot taken, the nearest
 *     free one, fanned beside it or further out, as quick-add looks. No parent
 *     at all: new top boxes of their level, after everything the level holds.
 *
 *  2. ROOM. The spot clear, and inside the frame, nothing else moves. Else the
 *     block makes its room as add-sibling's new box does — as a box grown for
 *     its name (fit-labels' room maker): everything past the line it is set in
 *     moves along by its size and a gap, frames grow, zones stretch, every gap
 *     and line-up kept. What stands across that line where the block goes is
 *     stepped past first, so the room is made clear of it.
 *
 *  3. LOCKS. A locked box is never moved. When making room would move one,
 *     the block goes past everything in its way instead, which needs no room;
 *     when even that would move one (a locked frame that would have to grow),
 *     it is not placed at all.
 *
 * Pure; the document given is never touched. Internal: `moveUnder` and
 * `addOutline` are the public edits built on it.
 */
import { layoutGaps } from "./arrange";
import { fitNodeLabels } from "./fit-labels";
import { roomOnly } from "./insert-on-line";
import { cardParentIdsOf, frameResolver } from "./layout-frames";
import { rerouteAfterMove } from "./route-lines";
import { CONTAINER_KINDS, LANE_KINDS, hangAbove, hangBelow, type DiagramNode, type DiagramTemplate } from "./schema";
import { laneRuns } from "./shapes";
import { zoneAt } from "./zones";

export type Axis = "x" | "y";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Which way a parent's children stand from it, and across which way they spread. */
export interface BranchFlow {
  /**
   * `after`: beside the parent's other children. `out`: the parent has none,
   * so out from it. `top`: no parent; new top boxes of the level.
   */
  mode: "after" | "out" | "top";
  /** The axis the flow runs along from the parent to its children, and which way along it. */
  along: Axis;
  sign: 1 | -1;
  /** The axis siblings spread along: the other one. Later siblings stand further along it. */
  cross: Axis;
}

export interface PlaceBranchOptions {
  containerKinds?: readonly string[];
  /** Kinds that are people, who stand beside the hierarchy rather than in it. Defaults to `["actor"]`. */
  actorKinds?: readonly string[];
  /** The gap kept beside boxes. Unset, the document's own (`layoutGaps`); never under 24. */
  nodeGap?: number;
  /** The gap out from a parent to its first child. Unset, the document's own. */
  rankGap?: number;
  /**
   * The boxes of the block that stand level with the parent's other children
   * — its first row, which the rest of the block hangs from. Unset, all of it.
   */
  lead?: readonly string[];
}

export interface PlaceBranchResult {
  template: DiagramTemplate;
  /** How far the block moved. */
  dx: number;
  dy: number;
  /** What else moved to make room: frames that grew, and what was past the line. */
  moved: string[];
}

/** The narrowest clearance kept from what is beside the block. */
const MIN_GAP = 24;
/** A frame's inset round what it holds, and the room it keeps for its name: Tidy's. */
const FRAME_PAD = 24;
const FRAME_HEADER = 48;
/** A card's own canvas, empty: where its first box goes, clear of the room the level's frame keeps for its name. */
const CARD_INSET = { x: 40, y: 64 };
/** Slots tried either side of the straight-out one, and how many steps further out: quick-add's. */
const FAN_SLOTS = 6;
const OUT_STEPS = 8;

const other = (axis: Axis): Axis => (axis === "x" ? "y" : "x");
const lo = (r: Rect, axis: Axis) => (axis === "x" ? r.x : r.y);
const size = (r: Rect, axis: Axis) => (axis === "x" ? r.w : r.h);
const hi = (r: Rect, axis: Axis) => lo(r, axis) + size(r, axis);
const mid = (r: Rect, axis: Axis) => lo(r, axis) + size(r, axis) / 2;
const shifted = (r: Rect, axis: Axis, by: number): Rect => (axis === "x" ? { ...r, x: r.x + by } : { ...r, y: r.y + by });
const startingAt = (r: Rect, axis: Axis, at: number): Rect => shifted(r, axis, at - lo(r, axis));
/** Strict, so two boxes that merely touch do not overlap. */
const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const boxOf = (n: DiagramNode): Rect => ({ x: n.x, y: n.y, w: n.w, h: n.h });
/** A box with the room its name or a gate's bubble takes over and under it. */
const footOf = (n: DiagramNode): Rect => {
  const up = hangAbove(n);
  return { x: n.x, y: n.y - up, w: n.w, h: n.h + up + hangBelow(n) };
};
const bounds = (rects: readonly Rect[]): Rect => {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y };
};
const sameBox = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** What a parent's children and the canvas round them say, read once for both functions below. */
interface Reading {
  byId: Map<string, DiagramNode>;
  level: string | null;
  canvas: string | null;
  host: DiagramNode | null;
  held: Set<string>;
  obstacles: DiagramNode[];
  flow: BranchFlow;
  /** With `after`: the parent's last child in canvas order. */
  last?: DiagramNode;
}

function read(template: DiagramTemplate, ids: readonly string[], parentId: string | null, options: PlaceBranchOptions): Reading | null {
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const ownParent = (n: DiagramNode) => (n.parentId && byId.has(n.parentId) ? n.parentId : null);
  const boxes = ids.map((id) => byId.get(id));
  if (!boxes.length || boxes.some((b) => !b)) return null;
  const level = ownParent(boxes[0]!);
  if (boxes.some((b) => ownParent(b!) !== level)) return null;
  const parent = parentId ? byId.get(parentId) : undefined;
  if (parentId && (!parent || ownParent(parent) !== level || ids.includes(parentId))) return null;

  const cards = cardParentIdsOf(template, options.containerKinds);
  const frameOf = frameResolver(template, cards);
  const canvas = frameOf(boxes[0]!.id);
  const host = level && !cards.has(level) ? byId.get(level)! : null;
  const lane = host && LANE_KINDS.includes(host.kind as string) ? laneRuns(host) : null;
  const people = new Set(options.actorKinds ?? ["actor"]);
  const isPerson = (n: DiagramNode | undefined) => !!n && people.has(n.kind as string);

  // The block, and everything inside its boxes, which goes where they go.
  const held = new Set(ids);
  for (let grew = true; grew; ) {
    grew = false;
    for (const n of template.nodes) {
      if (n.parentId && held.has(n.parentId) && !held.has(n.id)) {
        held.add(n.id);
        grew = true;
      }
    }
  }
  const obstacles = template.nodes.filter((n) => !held.has(n.id) && !n.outside && ownParent(n) === level);

  /** Where a node's middle is on its canvas: its own position plus every frame round it there. */
  const centreOf = (n: DiagramNode) => {
    let x = n.x + n.w / 2;
    let y = n.y + n.h / 2;
    const guard = new Set([n.id]);
    for (let p = n.parentId ? byId.get(n.parentId) : undefined; p && !guard.has(p.id) && !cards.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) {
      guard.add(p.id);
      x += p.x;
      y += p.y;
    }
    return { x, y };
  };
  const docWay = (): { along: Axis; sign: 1 | -1 } => {
    const asked = template.settings?.layout?.direction;
    if (asked === "down") return { along: "y", sign: 1 };
    if (asked === "up") return { along: "y", sign: -1 };
    if (asked === "left") return { along: "x", sign: -1 };
    if (asked === "right") return { along: "x", sign: 1 };
    return { along: lane === "down" ? "y" : "x", sign: 1 };
  };

  if (!parent) {
    const way = docWay();
    return { byId, level, canvas, host, held, obstacles, flow: { mode: "top", ...way, cross: other(way.along) } };
  }

  // The parent's children: what it leads to on the level, led into by it
  // alone — the boxes the hierarchy sets in the row under it.
  const fedOnlyByParent = (id: string) =>
    template.edges
      .filter((e) => e.target === id && e.source !== id && e.secondary !== true && byId.has(e.source) && !isPerson(byId.get(e.source)) && frameOf(e.source) === canvas)
      .every((e) => e.source === parent.id);
  const siblings = [
    ...new Set(
      template.edges
        .filter((e) => e.source === parent.id && e.secondary !== true)
        .map((e) => byId.get(e.target))
        .filter((n): n is DiagramNode => !!n && !held.has(n.id) && n.id !== parent.id && !n.outside && ownParent(n) === level && !isPerson(n) && fedOnlyByParent(n.id)),
    ),
  ];

  if (siblings.length) {
    // Across is the way they spread, read as the hierarchy reads their order
    // (wider than tall: across, else down); one child alone spreads across
    // the way from the parent to it.
    const centres = siblings.map(centreOf);
    const here = centreOf(parent);
    let cross: Axis;
    if (centres.length > 1) {
      const range = (of: (c: { x: number; y: number }) => number) => Math.max(...centres.map(of)) - Math.min(...centres.map(of));
      cross = range((c) => c.x) >= range((c) => c.y) ? "x" : "y";
    } else {
      const dx = centres[0]!.x - here.x;
      const dy = centres[0]!.y - here.y;
      cross = Math.abs(dx) + Math.abs(dy) < 1 ? other(docWay().along) : Math.abs(dx) >= Math.abs(dy) ? "y" : "x";
    }
    const along = other(cross);
    const toward = centres.reduce((sum, c) => sum + (along === "x" ? c.x : c.y), 0) / centres.length - (along === "x" ? here.x : here.y);
    const way = docWay();
    const sign: 1 | -1 = toward > 0.5 ? 1 : toward < -0.5 ? -1 : way.along === along ? way.sign : 1;
    const order = new Map(template.nodes.map((n, i) => [n.id, i]));
    const last = [...siblings].sort((p, q) => mid(boxOf(p), cross) - mid(boxOf(q), cross) || order.get(p.id)! - order.get(q.id)!).pop()!;
    return { byId, level, canvas, host, held, obstacles, flow: { mode: "after", along, sign, cross }, last };
  }

  // No children yet: the way the flow already runs from the parent — toward
  // what it leads to, else away from what leads into it, else the document's
  // way — and along a lane, in one.
  const here = centreOf(parent);
  const ends = (outgoing: boolean) =>
    template.edges
      .filter((e) => e.source !== e.target && (outgoing ? e.source === parent.id : e.target === parent.id))
      .map((e) => byId.get(outgoing ? e.target : e.source))
      .filter((n): n is DiagramNode => !!n && !held.has(n.id) && frameOf(n.id) === canvas);
  const pull = (list: readonly DiagramNode[], sign: number): { x: number; y: number } | null => {
    if (!list.length) return null;
    let x = 0;
    let y = 0;
    for (const n of list) {
      const c = centreOf(n);
      x += c.x - here.x;
      y += c.y - here.y;
    }
    return Math.abs(x) + Math.abs(y) < 1 ? null : { x: sign * x, y: sign * y };
  };
  const fallback = docWay();
  const way = pull(ends(true), 1) ?? pull(ends(false), -1) ?? (fallback.along === "x" ? { x: fallback.sign, y: 0 } : { x: 0, y: fallback.sign });
  const along: Axis = lane ? (lane === "across" ? "x" : "y") : Math.abs(way.x) >= Math.abs(way.y) ? "x" : "y";
  const sign: 1 | -1 = (along === "x" ? way.x : way.y) < 0 ? -1 : 1;
  return { byId, level, canvas, host, held, obstacles, flow: { mode: "out", along, sign, cross: other(along) } };
}

/**
 * Which way the children of `parentId` stand from it, leaving the boxes
 * `ids` out — as `placeBranch` would set them down. With no parent, the way
 * new top boxes of the level go. Null when the boxes aren't all on one level,
 * or the parent isn't on it.
 */
export function branchFlow(
  template: DiagramTemplate,
  ids: readonly string[],
  parentId: string | null,
  options: PlaceBranchOptions = {},
): BranchFlow | null {
  return read(template, ids, parentId, options)?.flow ?? null;
}

/**
 * Set the boxes `ids` down together beside the other children of `parentId`
 * — or, with no parent, as new top boxes of their level — keeping their
 * offsets from one another. See the file comment. Null when they aren't all
 * on one level with the parent, one of them is locked, or no place could be
 * made for them without moving a locked box.
 */
export function placeBranch(
  template: DiagramTemplate,
  ids: readonly string[],
  parentId: string | null,
  options: PlaceBranchOptions = {},
): PlaceBranchResult | null {
  const reading = read(template, ids, parentId, options);
  if (!reading) return null;
  const { byId, level, canvas, host, held, obstacles, flow, last } = reading;
  const block = new Set(ids);
  const boxes = ids.map((id) => byId.get(id)!);
  if (boxes.some((b) => b.locked)) return null;
  const { along, sign, cross } = flow;
  const parent = parentId ? byId.get(parentId)! : null;

  const union = bounds(boxes.map(footOf));
  const leads = (options.lead ?? []).filter((id) => block.has(id)).map((id) => byId.get(id)!);
  const leadBox = bounds((leads.length ? leads : boxes).map(boxOf));
  const leadFoot = bounds((leads.length ? leads : boxes).map(footOf));
  const gaps = layoutGaps(template);
  const gap = Math.max(MIN_GAP, options.nodeGap ?? gaps.nodeGap);
  const rankGap = options.rankGap ?? gaps.rankGap;
  const feet = obstacles.map(footOf);

  /** Clear of everything beside it by the gap, and inside its frame with the inset the frame keeps. */
  const free = (r: Rect): boolean => {
    const padded = { x: r.x - gap + 1, y: r.y - gap + 1, w: r.w + 2 * gap - 2, h: r.h + 2 * gap - 2 };
    if (feet.some((f) => overlaps(padded, f))) return false;
    if (!host) return true;
    const inset = (cap: number, gaps: number[]) => Math.max(0, Math.min(cap, ...gaps));
    const left = inset(FRAME_PAD, feet.map((f) => f.x));
    const top = inset(FRAME_HEADER, feet.map((f) => f.y));
    const right = inset(FRAME_PAD, feet.map((f) => host.w - f.x - f.w));
    const bottom = inset(FRAME_PAD, feet.map((f) => host.h - f.y - f.h));
    return r.x >= left && r.y >= top && r.x + r.w <= host.w - right && r.y + r.h <= host.h - bottom;
  };
  /** What stands level with the block along the flow, the gap round it included. */
  const inTheWay = (r: Rect) => feet.filter((f) => lo(f, along) < hi(r, along) + gap && hi(f, along) > lo(r, along) - gap);
  /**
   * The line across the flow the block is set past: `from`, or past what
   * stands across it where the block goes — so room made from it never
   * leaves the block over something that didn't move.
   */
  const settle = (r: Rect, from: number): number => {
    const near = inTheWay(r);
    let line = from;
    for (let i = 0; i <= near.length; i++) {
      let next = line;
      for (const f of near) if (lo(f, cross) < line + gap && hi(f, cross) > line) next = Math.max(next, hi(f, cross));
      if (next === line) break;
      line = next;
    }
    return line;
  };
  /** Past everything level with it along the flow: a spot that needs no room among the boxes. */
  const pastAll = (r: Rect, from: number): Rect => {
    const near = inTheWay(r);
    const line = Math.max(from, ...near.map((f) => hi(f, cross)));
    return startingAt(r, cross, line + gap);
  };

  // ── Where ────────────────────────────────────────────────────────────────
  // The spot, and the line across the flow that room is made from if it is
  // needed: a gap back from the spot's near side, where everything past it
  // moves along — or through the spot, where what is on either side moves
  // away from it.
  let spot: Rect;
  let line: number;
  let fallbackFrom: number;
  if (flow.mode === "after") {
    const levelled = shifted(union, along, mid(boxOf(last!), along) - mid(leadBox, along));
    const from = hi(footOf(last!), cross);
    line = settle(levelled, from);
    spot = startingAt(levelled, cross, line + gap);
    fallbackFrom = from;
  } else if (flow.mode === "out") {
    const pBox = boxOf(parent!);
    const pFoot = footOf(parent!);
    const toward = sign > 0 ? hi(pFoot, along) + rankGap - lo(leadFoot, along) : lo(pFoot, along) - rankGap - hi(leadFoot, along);
    const base = shifted(shifted(union, cross, mid(pBox, cross) - mid(leadBox, cross)), along, toward);
    const middle = mid(pBox, cross);
    spot = base;
    line = middle;
    fallbackFrom = lo(base, cross) - gap;
    if (!free(base) && boxes.length === 1) {
      // One box, as quick-add places one: the nearest free spot, fanned beside
      // the straight-out one or further out.
      const fanStep = size(union, cross) + gap;
      const outStep = size(union, along) + rankGap;
      const candidates: Array<{ r: Rect; d: number }> = [];
      for (let out = 0; out < OUT_STEPS; out++) {
        // 0, +1, -1, +2, -2 …
        for (let slot = 0; slot <= FAN_SLOTS * 2; slot++) {
          const k = slot === 0 ? 0 : slot % 2 ? (slot + 1) / 2 : -slot / 2;
          candidates.push({ r: shifted(shifted(base, along, sign * out * outStep), cross, k * fanStep), d: Math.hypot(out * outStep, k * fanStep) });
        }
      }
      // Stable, so equal distances keep the order above.
      candidates.sort((p, q) => p.d - q.d);
      spot = candidates.find((c) => free(c.r))?.r ?? base;
    }
    if (!free(spot) && inTheWay(base).some((f) => lo(f, cross) < middle && hi(f, cross) > middle)) {
      // Something level with the parent stands where the block would go: past it.
      line = settle(base, middle);
      spot = startingAt(base, cross, line + gap);
    }
  } else if (feet.length) {
    line = Math.max(...feet.map((f) => hi(f, cross)));
    const start = sign > 0 ? Math.min(...feet.map((f) => lo(f, along))) : Math.max(...feet.map((f) => hi(f, along))) - size(union, along);
    spot = startingAt(startingAt(union, along, start), cross, line + gap);
    fallbackFrom = line;
  } else {
    const origin = level === null ? { x: 0, y: 0 } : host ? { x: FRAME_PAD, y: FRAME_HEADER } : CARD_INSET;
    spot = { ...union, ...origin };
    line = lo(spot, cross) - gap;
    fallbackFrom = line;
  }

  /**
   * The stretch along the flow the line runs: the spot's own, held inside
   * its frame, so that a frame the block reaches out of grows to hold it.
   */
  const lineAlong = (r: Rect): [number, number] => {
    if (!host) return [lo(r, along), hi(r, along)];
    const inner: [number, number] = [along === "x" ? FRAME_PAD : FRAME_HEADER, (along === "x" ? host.w : host.h) - FRAME_PAD];
    const a = Math.min(Math.max(lo(r, along), inner[0]), inner[1]);
    return [a, Math.max(Math.min(hi(r, along), inner[1]), a)];
  };

  // ── Room, and locks ──────────────────────────────────────────────────────
  const attempt = (at: Rect, from: number): PlaceBranchResult | null => {
    const r = { ...at, x: Math.round(at.x), y: Math.round(at.y) };
    let nodes: DiagramNode[];
    let edges = template.edges;
    let zones = template.zones;
    let dx = r.x - union.x;
    let dy = r.y - union.y;
    if (free(r)) {
      nodes = template.nodes.map((n) => (block.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n));
    } else {
      // As if one box the block's size had grown from nothing at the line
      // (fit-labels' room maker): what is past the line moves along by as
      // much as the block reaches past it and the gap, and the frames round
      // it grow to hold it. A line through the spot pushes both ways.
      const through = from > lo(r, cross) - gap;
      const pad = through ? gap : 0;
      const grown = shifted(cross === "x" ? { ...r, w: r.w + 2 * pad } : { ...r, h: r.h + 2 * pad }, cross, -pad);
      let stand = "\u0000branch";
      while (byId.has(stand)) stand += "\u0000";
      const standIn = { id: stand, label: "", kind: "service", icon: "none", description: "", parentId: level, ...grown } as DiagramNode;
      const [a, b] = lineAlong(r);
      const seed = cross === "y" ? { x: a, y: from, w: b - a, h: 0 } : { x: from, y: a, w: 0, h: b - a };
      const containerSet = new Set(options.containerKinds ?? CONTAINER_KINDS);
      const opened = fitNodeLabels(
        { nodes: [...template.nodes.filter((n) => !held.has(n.id)), standIn], edges, ...(zones ? { zones } : {}) },
        roomOnly((k) => containerSet.has(k), template.settings?.groupContents === "hide"),
        new Map([[stand, seed]]),
      );
      const after = new Map((opened?.nodes ?? []).map((n) => [n.id, n]));
      const landed = shifted(boxOf(after.get(stand) ?? standIn), cross, pad);
      dx = landed.x - union.x;
      dy = landed.y - union.y;
      nodes = template.nodes.map((n) => (block.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : held.has(n.id) ? n : (after.get(n.id) ?? n)));
      if (opened) {
        edges = opened.edges;
        zones = opened.zones ?? zones;
      }
    }
    const now = new Map(nodes.map((n) => [n.id, n]));
    const moved = template.nodes.filter((n) => !held.has(n.id) && !sameBox(boxOf(n), boxOf(now.get(n.id)!))).map((n) => n.id);
    if (moved.some((id) => byId.get(id)!.locked)) return null;
    let doc: DiagramTemplate = { ...template, nodes, edges, ...(zones ? { zones } : {}) };

    // As a drop decides it: the zone each box's middle lands in, on the root canvas.
    if (canvas === null && doc.zones?.length && (dx || dy)) {
      const zoneList = doc.zones;
      doc = {
        ...doc,
        nodes: doc.nodes.map((n) => {
          if (!block.has(n.id)) return n;
          let x = n.x + n.w / 2;
          let y = n.y + n.h / 2;
          const guard = new Set([n.id]);
          for (let p = n.parentId ? now.get(n.parentId) : undefined; p && !guard.has(p.id); p = p.parentId ? now.get(p.parentId) : undefined) {
            guard.add(p.id);
            x += p.x;
            y += p.y;
          }
          const zone = zoneAt(zoneList, x, y);
          if (zone) return zone.id === n.zoneId ? n : { ...n, zoneId: zone.id };
          return n.zoneId ? { ...n, zoneId: null } : n;
        }),
      };
    }
    if (!dx && !dy && !moved.length) return { template, dx: 0, dy: 0, moved: [] };
    doc = rerouteAfterMove(doc, [...ids, ...moved], {
      ...(options.containerKinds ? { containerKinds: options.containerKinds } : {}),
      ...(canvas ? { frames: { drill: canvas } } : {}),
    });
    return { template: doc, dx, dy, moved };
  };

  const past = pastAll(spot, fallbackFrom);
  return attempt(spot, line) ?? attempt(past, lo(past, cross) - gap);
}
