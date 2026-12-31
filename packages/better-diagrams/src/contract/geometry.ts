/**
 * geometry.ts — floating-edge routing, shared by the on-screen edge component
 * and the Canvas2D exporter.
 *
 * Edges attach to whichever side of each box faces the other box, rather than
 * to a fixed handle. That keeps routing sensible as nodes are dragged, and —
 * because both the renderer and the exporter call this one function — the PNG
 * and PDF are pixel-identical to what's on screen.
 *
 * An edge can also carry a path spec: pinned start/end anchors (a chosen side
 * of the box, plus a fraction along it) and absolute-canvas waypoints the line
 * must travel through. The spec routers below honour it for both the curved
 * and the orthogonal style; with no spec, routing is byte-identical to what it
 * always was.
 */

import { isotonic } from "./isotonic";
import {
  cubeDepth,
  cylinderLidRadius,
  documentWave,
  folderTab,
  gateHollow,
  isCircleShape,
  isPointedShape,
  noteFold,
  octagonCut,
  parallelogramSkew,
  pipeEndRadius,
  roundedRadius,
  type NodeShape,
} from "./shapes";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Structural twin of the schema's `EdgeAnchor` — geometry stays import-free. */
export interface EdgeAnchorSpec {
  side: "top" | "right" | "bottom" | "left";
  /** Fraction along the side, 0–1. Default 0.5 = the centre. */
  t?: number;
}

/** The stored routing overrides an edge may carry: anchors and waypoints. */
export interface EdgePathSpec {
  start?: EdgeAnchorSpec;
  end?: EdgeAnchorSpec;
  points?: ReadonlyArray<readonly [number, number]>;
  /**
   * The silhouette each end's box draws as, when it isn't a card. A line ends on
   * the outline a reader sees, not on the box around it: without this, an arrow
   * into a diamond stops in the empty corner of the diamond's bounding box.
   */
  startShape?: NodeShape;
  endShape?: NodeShape;
  /**
   * Where an end that goes straight out of its group comes out of it: how far
   * down the page for an end on the top or the bottom, across it for one on the
   * left or the right (`wayOut` in through.ts). The line is straight to there,
   * and its routing starts there.
   */
  startThrough?: number;
  endThrough?: number;
  /** How far along a right-angle line's way its one elbow is, 0–1: lines that leave a group together turn one after another. */
  bend?: number;
  /** A straight line from the middle of one box to the middle of the other, seen between their outlines: how a line joins two places on a chart. */
  aimed?: boolean;
}

/** Where a line comes out of the group one of its ends is in, and how far along the line (`EdgeGeometry.at`) that is. */
export interface WayOut {
  x: number;
  y: number;
  t: number;
}

export interface EdgeGeometry {
  /** SVG path `d` string, also usable via `new Path2D(d)` on canvas. */
  path: string;
  /** Point on the curve at `labelT`, where the label is drawn. */
  label: { x: number; y: number };
  /** Where the arrowhead sits (the target attachment point). */
  tip: { x: number; y: number };
  /** Arrowhead rotation in radians. */
  angle: number;
  /** Evaluate the curve at any t in [0,1] — used for label drag hit-testing. */
  at(t: number): { x: number; y: number };
  /**
   * Set on a line that loops back to its own box: the side of the loop its
   * words go on, and the loop's outermost point there. A loop's words sit
   * outside it — on the stroke they would be on the box.
   */
  loop?: LoopWords;
  /** The side of its box each end is on, where the router knows: a loop's are read off its angles. */
  sides?: { start: EdgeAnchorSpec["side"]; end: EdgeAnchorSpec["side"] };
  /**
   * Set for an end that runs straight out of its group: where it comes out.
   * What stands at that end of the line stands there, not against the box, where
   * whatever the line passes behind would cover it.
   */
  out?: {
    start?: WayOut;
    end?: WayOut;
    /** The line without those runs. */
    path: string;
  };
}

/** Where the words of a loop back to its own box go: see `EdgeGeometry.loop`. */
export interface LoopWords {
  side: "top" | "right" | "bottom" | "left";
  x: number;
  y: number;
}

const MIN_CONTROL_OFFSET = 40;
const CONTROL_RATIO = 0.35;

const clampLabelT = (labelT: number) =>
  Math.min(0.85, Math.max(0.15, Number.isFinite(labelT) ? labelT : 0.5));

/** Whether the line runs more up-and-down than across where its label sits. */
export function runsVerticallyAt(geo: EdgeGeometry, labelT: number): boolean {
  const t = clampLabelT(labelT);
  const a = geo.at(t - 0.02);
  const b = geo.at(t + 0.02);
  return Math.abs(b.y - a.y) > Math.abs(b.x - a.x);
}

/**
 * How far a floating curve's control points stand out from its ends: a share
 * of the way between the boxes' middles, but no more than the gap between the
 * ends. Longer than that, the curve passes its end and doubles back over
 * itself, as a short line to a very wide box did.
 */
const handleOf = (between: number, gap: number): number => Math.max(MIN_CONTROL_OFFSET, Math.min(Math.abs(between) * CONTROL_RATIO, Math.abs(gap)));

/**
 * Route a curve between two boxes.
 *
 * `labelT` is clamped to [0.15, 0.85] so a label never sits underneath the
 * node it is attached to.
 */
export function floatingEdgeGeometry(
  source: Box,
  target: Box,
  labelT = 0.5,
  spec?: Pick<EdgePathSpec, "startShape" | "endShape">,
): EdgeGeometry {
  const { p1, p2, across, dx, dy } = floatingEnds(source, target, spec);

  let c1: { x: number; y: number };
  let c2: { x: number; y: number };

  if (across) {
    // Leave/enter through the left or right edge.
    const off = handleOf(dx, p2.x - p1.x);
    c1 = { x: p1.x + (dx > 0 ? off : -off), y: p1.y };
    c2 = { x: p2.x + (dx > 0 ? -off : off), y: p2.y };
  } else {
    // Leave/enter through the top or bottom edge.
    const off = handleOf(dy, p2.y - p1.y);
    c1 = { x: p1.x, y: p1.y + (dy > 0 ? off : -off) };
    c2 = { x: p2.x, y: p2.y + (dy > 0 ? -off : off) };
  }

  const at = (t: number) => {
    const u = 1 - t;
    return {
      x: u * u * u * p1.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p2.x,
      y: u * u * u * p1.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p2.y,
    };
  };

  return {
    path: `M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`,
    label: at(clampLabelT(labelT)),
    tip: p2,
    // Tangent at the endpoint: the direction from the last control point.
    angle: Math.atan2(p2.y - c2.y, p2.x - c2.x),
    at,
  };
}

// ─── Shared machinery ────────────────────────────────────────────────────────

type Pt = { x: number; y: number };

/**
 * Arc-length parameterisation over a polyline: uniform t-spacing regardless of
 * segment lengths, which is what lets `nearestTOnCurve` (a pure sampler over
 * `at`) drive label dragging for every geometry unchanged.
 */
function arcLengthAt(points: readonly Pt[]): (t: number) => Pt {
  const lengths: number[] = [0];
  for (let i = 1; i < points.length; i++) {
    const seg = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    lengths.push(lengths[i - 1] + seg);
  }
  const total = lengths[lengths.length - 1] || 1;

  return (t: number) => {
    const target = Math.min(1, Math.max(0, t)) * total;
    for (let i = 1; i < points.length; i++) {
      if (target <= lengths[i] || i === points.length - 1) {
        const segLen = lengths[i] - lengths[i - 1] || 1;
        const local = (target - lengths[i - 1]) / segLen;
        return {
          x: points[i - 1].x + (points[i].x - points[i - 1].x) * local,
          y: points[i - 1].y + (points[i].y - points[i - 1].y) * local,
        };
      }
    }
    return points[points.length - 1];
  };
}

const isHorizontal = (side: EdgeAnchorSpec["side"]) => side === "left" || side === "right";

/**
 * How far in from a corner a lined-up floating end may attach — clear of the
 * card's rounded corner. A quarter of the side on a small box, and nothing on
 * a zero-size one (a dragged endpoint is its own point).
 */
const CORNER_INSET = 12;

/** The stretch of one side a lined-up end may use: the side minus its corners. */
function usableSpan(start: number, size: number): [number, number] {
  const inset = Math.min(CORNER_INSET, size / 4);
  return [start + inset, start + size - inset];
}

/** The middle of where two spans overlap, or nothing when they don't. */
function sharedMiddle(a: [number, number], b: [number, number]): number | undefined {
  const lo = Math.max(a[0], b[0]);
  const hi = Math.min(a[1], b[1]);
  return lo <= hi ? (lo + hi) / 2 : undefined;
}

/**
 * Where an unpinned edge leaves its source and enters its target — the one
 * decision every floating router shares, so switching an edge between
 * routings never flips which side it attaches to.
 *
 * The axis comes from the GAP between the boxes, not the angle between their
 * centres. Two wide boxes, the second below and a little to the right of the
 * first, sit one above the other: the centre-to-centre angle read them as
 * side by side and sent the line out of a side face and back across both
 * boxes. Boxes apart on one axis only run along it; apart on both, along the
 * wider gap. Only boxes that overlap each other fall back to the centres.
 *
 * The ends line up when the boxes allow it. Each used to leave the middle of
 * its side, so the line was straight only when both middles matched to the
 * pixel, and boxes of different heights never could: every pair drew a jog
 * or an S. Where the two facing sides overlap, both ends now sit in the
 * middle of the overlap — the straightest line the two boxes have — and two
 * boxes whose centres already match land exactly where they always did.
 */
function floatingEnds(
  source: Box,
  target: Box,
  spec?: Pick<EdgePathSpec, "startShape" | "endShape">,
): { p1: Pt; p2: Pt; across: boolean; dx: number; dy: number } {
  const scx = source.x + source.width / 2;
  const scy = source.y + source.height / 2;
  const tcx = target.x + target.width / 2;
  const tcy = target.y + target.height / 2;
  const dx = tcx - scx;
  const dy = tcy - scy;
  const across = runsAcross(source, target);

  if (across) {
    const y = sharedMiddle(usableSpan(source.y, source.height), usableSpan(target.y, target.height));
    return {
      p1: onOutline(source, dx > 0 ? "right" : "left", { x: dx > 0 ? source.x + source.width : source.x, y: y ?? scy }, spec?.startShape),
      p2: onOutline(target, dx > 0 ? "left" : "right", { x: dx > 0 ? target.x : target.x + target.width, y: y ?? tcy }, spec?.endShape),
      across,
      dx,
      dy,
    };
  }
  const x = sharedMiddle(usableSpan(source.x, source.width), usableSpan(target.x, target.width));
  return {
    p1: onOutline(source, dy > 0 ? "bottom" : "top", { x: x ?? scx, y: dy > 0 ? source.y + source.height : source.y }, spec?.startShape),
    p2: onOutline(target, dy > 0 ? "top" : "bottom", { x: x ?? tcx, y: dy > 0 ? target.y : target.y + target.height }, spec?.endShape),
    across,
    dx,
    dy,
  };
}

/** Whether a floating edge runs across (left/right faces) rather than down. See `floatingEnds`. */
function runsAcross(source: Box, target: Box): boolean {
  const gapX = Math.max(target.x - (source.x + source.width), source.x - (target.x + target.width));
  const gapY = Math.max(target.y - (source.y + source.height), source.y - (target.y + target.height));
  if (gapX > 0 || gapY > 0) return gapX >= gapY;
  const dx = target.x + target.width / 2 - (source.x + source.width / 2);
  const dy = target.y + target.height / 2 - (source.y + source.height / 2);
  return Math.abs(dx) >= Math.abs(dy);
}

/**
 * The anchors a newly drawn connection keeps, from the dots it was drawn out
 * of and dropped on (handle ids, which are side names). A dot that is NOT the
 * side the line would float to is a choice, and is pinned — side only, so
 * the fraction stays the default. One that agrees stays floating, so the
 * line still follows the boxes as they move.
 */
export function pinnedSides(
  source: Box,
  target: Box,
  handles: { start?: string | null; end?: string | null },
): { start?: EdgeAnchorSpec; end?: EdgeAnchorSpec } {
  const floating = floatingSides(source, target);
  const side = (handle: string | null | undefined) =>
    handle === "top" || handle === "right" || handle === "bottom" || handle === "left" ? handle : undefined;
  const start = side(handles.start);
  const end = side(handles.end);
  return {
    ...(start && start !== floating.start ? { start: { side: start } } : {}),
    ...(end && end !== floating.end ? { end: { side: end } } : {}),
  };
}

/** The sides an unpinned edge between these two boxes attaches to. */
export function floatingSides(
  source: Box,
  target: Box,
): { start: EdgeAnchorSpec["side"]; end: EdgeAnchorSpec["side"] } {
  const { across, dx, dy } = floatingEnds(source, target);
  return across
    ? { start: dx > 0 ? "right" : "left", end: dx > 0 ? "left" : "right" }
    : { start: dy > 0 ? "bottom" : "top", end: dy > 0 ? "top" : "bottom" };
}

/**
 * The sides an edge's two ends attach to: a pinned end's own side; with no
 * waypoints, a free end takes the side it would take floating; with
 * waypoints, the side facing the nearest one. `edgeGeometryFor` routes by
 * this, and the bundling pass groups ends by it, so the two never disagree.
 */
export function endSides(
  source: Box,
  target: Box,
  spec?: EdgePathSpec,
): { start: EdgeAnchorSpec["side"]; end: EdgeAnchorSpec["side"] } {
  const points = spec?.points ?? [];
  const free = points.length ? undefined : floatingSides(source, target);
  const toward = ([x, y]: readonly [number, number]): Pt => ({ x, y });
  return {
    start: spec?.start?.side ?? (free && metBy(target, spec?.end, source)) ?? free?.start ?? autoSide(source, toward(points[0])),
    end: spec?.end?.side ?? (free && metBy(source, spec?.start, target)) ?? free?.end ?? autoSide(target, toward(points[points.length - 1])),
  };
}

/** Room enough to turn into a box the way a line came out of its group. */
const TURN_ROOM = 40;

/** The side of `box` that faces a line coming out of a group at `spot`: it is met head on, if it stands far enough on. */
function metBy(spot: Box, from: EdgeAnchorSpec | undefined, box: Box): EdgeAnchorSpec["side"] | undefined {
  if (!from || spot.width > 0 || spot.height > 0) return undefined;
  switch (from.side) {
    case "bottom":
      return box.y - spot.y >= TURN_ROOM ? "top" : undefined;
    case "top":
      return spot.y - box.y - box.height >= TURN_ROOM ? "bottom" : undefined;
    case "right":
      return box.x - spot.x >= TURN_ROOM ? "left" : undefined;
    case "left":
      return spot.x - box.x - box.width >= TURN_ROOM ? "right" : undefined;
  }
}

/** The point on a box's `side` at fraction `t` along it. */
function anchorPoint(box: Box, side: EdgeAnchorSpec["side"], t = 0.5): Pt {
  const f = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0.5));
  switch (side) {
    case "top":
      return { x: box.x + box.width * f, y: box.y };
    case "bottom":
      return { x: box.x + box.width * f, y: box.y + box.height };
    case "left":
      return { x: box.x, y: box.y + box.height * f };
    case "right":
      return { x: box.x + box.width, y: box.y + box.height * f };
  }
}

/** The point on `side` level with `point`, or nothing when the side doesn't reach it. */
function lineUp(box: Box, side: EdgeAnchorSpec["side"], point: Pt): Pt | undefined {
  const horizontal = isHorizontal(side);
  const [lo, hi] = horizontal ? usableSpan(box.y, box.height) : usableSpan(box.x, box.width);
  const along = horizontal ? point.y : point.x;
  if (along < lo || along > hi) return undefined;
  const edge = anchorPoint(box, side);
  return horizontal ? { x: edge.x, y: along } : { x: along, y: edge.y };
}

/**
 * The point on a silhouette's outline that a line headed for `at` on `side` of the
 * box should really end on. A diamond only has its four points to offer: a line
 * meets one or it visibly misses. The others slide along their own edge.
 */
export function onOutline(box: Box, side: EdgeAnchorSpec["side"], at: Pt, shape: NodeShape | undefined): Pt {
  if (!shape || shape === "card" || shape === "person" || !(box.width > 0) || !(box.height > 0)) return at;
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  // A diamond's four points and a circle's four quarters are where the middle
  // of each side of its box touches it.
  if (isPointedShape(shape)) {
    const point = anchorPoint(box, side);
    // An OR gate's foot is hollow: its input reaches up into it.
    return shape === "gate-or" && side === "bottom" ? { x: point.x, y: point.y - gateHollow(box.height) } : point;
  }
  switch (shape) {
    case "ellipse": {
      const rx = box.width / 2;
      const ry = box.height / 2;
      if (side === "left" || side === "right") {
        const f = clamp((at.y - cy) / ry, -1, 1);
        const reach = rx * Math.sqrt(1 - f * f);
        return { x: side === "left" ? cx - reach : cx + reach, y: at.y };
      }
      const f = clamp((at.x - cx) / rx, -1, 1);
      const reach = ry * Math.sqrt(1 - f * f);
      return { x: at.x, y: side === "top" ? cy - reach : cy + reach };
    }
    case "folder": {
      // Beside the tab the box starts lower; below it, the right side does.
      const tab = folderTab(box.width, box.height);
      if (side === "top" && at.x > box.x + tab.w) return { x: at.x, y: box.y + tab.h };
      if (side === "right") return { x: at.x, y: Math.max(at.y, box.y + tab.h) };
      return at;
    }
    case "cube": {
      // The two corners the slant leaves out: top left and bottom right.
      const d = cubeDepth(box.width, box.height);
      const right = box.x + box.width;
      const foot = box.y + box.height;
      switch (side) {
        case "top":
          return { x: at.x, y: box.y + Math.max(0, d - (at.x - box.x)) };
        case "left":
          return { x: box.x + Math.max(0, d - (at.y - box.y)), y: at.y };
        case "bottom":
          return { x: at.x, y: foot - Math.max(0, d - (right - at.x)) };
        case "right":
          return { x: right - Math.max(0, d - (foot - at.y)), y: at.y };
      }
      return at;
    }
    case "octagon": {
      const c = octagonCut(box.width, box.height);
      if (side === "left" || side === "right") {
        const inset = Math.max(0, c - Math.min(at.y - box.y, box.y + box.height - at.y));
        return { x: side === "left" ? box.x + inset : box.x + box.width - inset, y: at.y };
      }
      const inset = Math.max(0, c - Math.min(at.x - box.x, box.x + box.width - at.x));
      return { x: at.x, y: side === "top" ? box.y + inset : box.y + box.height - inset };
    }
    case "note": {
      // One corner is folded over: the top right.
      const c = noteFold(box.width, box.height);
      if (side === "top") return { x: at.x, y: box.y + Math.max(0, c - (box.x + box.width - at.x)) };
      if (side === "right") return { x: box.x + box.width - Math.max(0, c - (at.y - box.y)), y: at.y };
      return at;
    }
    case "rounded": {
      // Past where a side runs straight, the corner curves away from it.
      const r = roundedRadius(box.width, box.height);
      if (side === "left" || side === "right") {
        const dy = Math.abs(at.y - cy) - (box.height / 2 - r);
        if (dy <= 0) return at;
        const inset = r - Math.sqrt(Math.max(0, r * r - dy * dy));
        return { x: side === "left" ? box.x + inset : box.x + box.width - inset, y: at.y };
      }
      const dx = Math.abs(at.x - cx) - (box.width / 2 - r);
      if (dx <= 0) return at;
      const inset = r - Math.sqrt(Math.max(0, r * r - dx * dx));
      return { x: at.x, y: side === "top" ? box.y + inset : box.y + box.height - inset };
    }
    case "document": {
      // Only the foot is not where the box says: it dips left of the middle
      // and lifts right of it, about a line the wave's height up.
      if (side !== "bottom") return at;
      const wave = documentWave(box.height);
      const f = clamp((at.x - box.x) / box.width, 0, 1);
      return { x: at.x, y: box.y + box.height - wave + Math.sin(f * Math.PI * 2) * wave * 0.75 };
    }
    case "parallelogram": {
      const skew = parallelogramSkew(box.width);
      if (side === "top") return { x: clamp(at.x, box.x + skew, box.x + box.width), y: at.y };
      if (side === "bottom") return { x: clamp(at.x, box.x, box.x + box.width - skew), y: at.y };
      const f = clamp((at.y - box.y) / box.height, 0, 1);
      return { x: side === "left" ? box.x + skew * (1 - f) : box.x + box.width - skew * f, y: at.y };
    }
    case "pipe": {
      const r = pipeEndRadius(box.width, box.height);
      if (side === "left" || side === "right") {
        const dy = Math.abs(at.y - cy) - (box.height / 2 - r);
        if (dy <= 0) return at;
        const inset = r - Math.sqrt(Math.max(0, r * r - dy * dy));
        return { x: side === "left" ? box.x + inset : box.x + box.width - inset, y: at.y };
      }
      const dx = Math.abs(at.x - cx) - (box.width / 2 - r);
      if (dx <= 0) return at;
      const inset = r - Math.sqrt(Math.max(0, r * r - dx * dx));
      return { x: at.x, y: side === "top" ? box.y + inset : box.y + box.height - inset };
    }
    case "cylinder": {
      if (side === "left" || side === "right") return at;
      const ry = cylinderLidRadius(box.height);
      const along = (at.x - cx) / (box.width / 2);
      const inset = ry - ry * Math.sqrt(Math.max(0, 1 - along * along));
      return { x: at.x, y: side === "top" ? box.y + inset : box.y + box.height - inset };
    }
    default:
      // A subroutine's outline is its box, and so is a store's.
      return at;
  }
}

/** Unit vector pointing OUT of the box through `side`. */
function outwardNormal(side: EdgeAnchorSpec["side"]): Pt {
  switch (side) {
    case "top":
      return { x: 0, y: -1 };
    case "bottom":
      return { x: 0, y: 1 };
    case "left":
      return { x: -1, y: 0 };
    case "right":
      return { x: 1, y: 0 };
  }
}

/**
 * The side an unanchored endpoint leaves through: whichever face of the box
 * looks toward the first thing the path travels to. With waypoints that is
 * the nearest waypoint, NOT the far box — aiming at the far box could put the
 * exit on the wrong side and make the line double back across its own node.
 */
function autoSide(box: Box, toward: Pt): EdgeAnchorSpec["side"] {
  const dx = toward.x - (box.x + box.width / 2);
  const dy = toward.y - (box.y + box.height / 2);
  if (Math.abs(dx) >= Math.abs(dy)) return dx > 0 ? "right" : "left";
  return dy > 0 ? "bottom" : "top";
}

/**
 * The nearest point on a box's perimeter, as a stored anchor: which side, and
 * the fraction along it. This is the write half of `anchorPoint` — dragging an
 * edge's endpoint hands the pointer position here and pins what it returns.
 */
export function anchorFromPoint(box: Box, point: Pt): EdgeAnchorSpec {
  const cx = Math.min(box.x + box.width, Math.max(box.x, point.x));
  const cy = Math.min(box.y + box.height, Math.max(box.y, point.y));
  const candidates: Array<{ side: EdgeAnchorSpec["side"]; t: number; d: number }> = [
    { side: "top", t: box.width ? (cx - box.x) / box.width : 0.5, d: Math.hypot(point.x - cx, point.y - box.y) },
    { side: "bottom", t: box.width ? (cx - box.x) / box.width : 0.5, d: Math.hypot(point.x - cx, point.y - (box.y + box.height)) },
    { side: "left", t: box.height ? (cy - box.y) / box.height : 0.5, d: Math.hypot(point.x - box.x, point.y - cy) },
    { side: "right", t: box.height ? (cy - box.y) / box.height : 0.5, d: Math.hypot(point.x - (box.x + box.width), point.y - cy) },
  ];
  const best = candidates.reduce((a, b) => (b.d < a.d ? b : a));
  // Two decimals: enough for any pointer, and it keeps the JSON readable.
  return { side: best.side, t: Math.round(best.t * 100) / 100 };
}

/** How far a C-shaped line's controls reach: it swings out about three quarters of this. */
const MAX_C_REACH = 150;

/** The cubic Bézier control distance that best draws a quarter circle. */
const ARC_KAPPA = 0.5523;

/** Samples per cubic segment when flattening a spline for arc-length `at`. */
const SPLINE_SAMPLES = 16;

/**
 * A smooth curve through every point, G1-continuous at every waypoint: each
 * dot carries a single tangent direction (the bisector of its two chords),
 * both neighbouring segments follow it, and so the line enters and leaves the
 * dot at the same angle — it reads as one continuous stroke that happens to
 * pass through a handle. Launch/landing at the boxes is perpendicular to the
 * side the line is pinned to, matching the floating router's visual language.
 */
function curvedSpecGeometry(
  p1: Pt,
  startSide: EdgeAnchorSpec["side"],
  waypoints: readonly Pt[],
  p2: Pt,
  endSide: EdgeAnchorSpec["side"],
  labelT: number,
): EdgeGeometry {
  const P: Pt[] = [p1, ...waypoints, p2];
  const n = P.length - 1;

  // Chord length of each segment; every control magnitude derives from these.
  const lens: number[] = [];
  for (let i = 0; i < n; i++) {
    lens.push(Math.hypot(P[i + 1].x - P[i].x, P[i + 1].y - P[i].y));
  }

  const unit = (v: Pt): Pt => {
    const d = Math.hypot(v.x, v.y);
    return d > 0 ? { x: v.x / d, y: v.y / d } : { x: 0, y: 0 };
  };

  // ONE tangent direction per point — this is what makes the line read as
  // continuous through a dot: both neighbouring segments aim their control
  // points along the same line, so the entry and exit angles are equal by
  // construction. Interior dots use the bisector of their two chord
  // directions (length-independent — a short hop next to a long reach doesn't
  // tilt it, which the raw Catmull-Rom neighbour chord did). Box ends stay
  // perpendicular to the side they're pinned to, matching the floating
  // router's visual language.
  const dir: Pt[] = new Array(P.length);
  dir[0] = outwardNormal(startSide);
  const outN = outwardNormal(endSide);
  // Arrival travels INTO the box: opposite of the outward normal.
  dir[n] = { x: -outN.x, y: -outN.y };
  for (let i = 1; i < n; i++) {
    const into = unit({ x: P[i].x - P[i - 1].x, y: P[i].y - P[i - 1].y });
    const outOf = unit({ x: P[i + 1].x - P[i].x, y: P[i + 1].y - P[i].y });
    const sum = { x: into.x + outOf.x, y: into.y + outOf.y };
    // A route that doubles back exactly has no bisector; keep travelling.
    dir[i] = Math.hypot(sum.x, sum.y) > 1e-6 ? unit(sum) : outOf;
  }

  // Control magnitude on each SIDE of a point: a third of that side's own
  // chord, so the shared direction bends softly into short and long segments
  // alike instead of flinging a uniform magnitude past a nearby dot. The box
  // ends keep the floating router's offset, capped at HALF the chord so a
  // dot placed close to a box can't make the launch overshoot it and wiggle
  // back.
  const endMag = (len: number) =>
    Math.min(Math.max(MIN_CONTROL_OFFSET, len * CONTROL_RATIO), len / 2);
  // Leaving one axis and arriving on the other, with nothing between, is a single
  // turn. Each control then reaches about as far as that axis has left to go (the
  // circular-arc constant), or the line overshoots the far end's level and has to
  // come back to it.
  const turn =
    n === 1 && dir[0].x * dir[n].x + dir[0].y * dir[n].y === 0
      ? {
          start: Math.abs((p2.x - p1.x) * dir[0].x + (p2.y - p1.y) * dir[0].y) * ARC_KAPPA,
          end: Math.abs((p2.x - p1.x) * dir[n].x + (p2.y - p1.y) * dir[n].y) * ARC_KAPPA,
          ahead: (p2.x - p1.x) * dir[0].x + (p2.y - p1.y) * dir[0].y > 0 && (p2.x - p1.x) * dir[n].x + (p2.y - p1.y) * dir[n].y > 0,
        }
      : undefined;
  // Out of one side and back into the same one is a C, and a C swings out further
  // the longer it is, right off the canvas on a long one. Past a point it stops
  // swinging and just runs along, which is what a return path should do.
  const isC = n === 1 && dir[0].x * dir[n].x + dir[0].y * dir[n].y === -1;
  const chordMag = isC ? Math.min(endMag(lens[0]), MAX_C_REACH) : 0;
  const outMag = (i: number) =>
    i === 0 ? (isC ? chordMag : turn?.ahead ? turn.start : endMag(lens[0])) : lens[i] / 3;
  const inMag = (i: number) =>
    i === n ? (isC ? chordMag : turn?.ahead ? turn.end : endMag(lens[n - 1])) : lens[i - 1] / 3;

  const segments: Array<{ a: Pt; c1: Pt; c2: Pt; b: Pt }> = [];
  for (let i = 0; i < n; i++) {
    segments.push({
      a: P[i],
      c1: { x: P[i].x + dir[i].x * outMag(i), y: P[i].y + dir[i].y * outMag(i) },
      c2: {
        x: P[i + 1].x - dir[i + 1].x * inMag(i + 1),
        y: P[i + 1].y - dir[i + 1].y * inMag(i + 1),
      },
      b: P[i + 1],
    });
  }

  const path =
    `M ${p1.x} ${p1.y} ` +
    segments.map((s) => `C ${s.c1.x} ${s.c1.y}, ${s.c2.x} ${s.c2.y}, ${s.b.x} ${s.b.y}`).join(" ");

  // Flatten for arc-length evaluation — dense enough for labels and hit tests.
  const flat: Pt[] = [p1];
  for (const s of segments) {
    for (let k = 1; k <= SPLINE_SAMPLES; k++) {
      const t = k / SPLINE_SAMPLES;
      const u = 1 - t;
      flat.push({
        x: u * u * u * s.a.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t * t * t * s.b.x,
        y: u * u * u * s.a.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t * t * t * s.b.y,
      });
    }
  }
  const at = arcLengthAt(flat);

  const lastSeg = segments[segments.length - 1];
  return {
    path,
    label: at(clampLabelT(labelT)),
    tip: p2,
    angle: Math.atan2(p2.y - lastSeg.c2.y, p2.x - lastSeg.c2.x),
    at,
  };
}

/**
 * A right-angle connector through every waypoint. Between free points the
 * elbow turns horizontal-first when the horizontal distance dominates; at the
 * boxes the first and last segments always run perpendicular to the side the
 * line is pinned to, so it never slides along its own node's face.
 */
function orthogonalSpecGeometry(
  p1: Pt,
  startSide: EdgeAnchorSpec["side"],
  waypoints: readonly Pt[],
  p2: Pt,
  endSide: EdgeAnchorSpec["side"],
  labelT: number,
  bend = 0.5,
): EdgeGeometry {
  const pts: Pt[] = [p1];
  const push = (p: Pt) => {
    const last = pts[pts.length - 1];
    if (last.x !== p.x || last.y !== p.y) pts.push(p);
  };

  const targets: Pt[] = [...waypoints, p2];
  for (let i = 0; i < targets.length; i++) {
    const a = pts[pts.length - 1];
    const b = targets[i];
    const first = i === 0;
    const last = i === targets.length - 1;
    // A run a fraction of a pixel off square is square: an end's place along
    // its side is stored as a fraction of the side, which rounds.
    if (Math.abs(a.x - b.x) >= 0.5 && Math.abs(a.y - b.y) >= 0.5) {
      if (first && last) {
        // Straight from box to box: both perpendicularity rules apply at once.
        if (isHorizontal(startSide) && isHorizontal(endSide)) {
          const midX = a.x + (b.x - a.x) * bend;
          push({ x: midX, y: a.y });
          push({ x: midX, y: b.y });
        } else if (!isHorizontal(startSide) && !isHorizontal(endSide)) {
          const midY = a.y + (b.y - a.y) * bend;
          push({ x: a.x, y: midY });
          push({ x: b.x, y: midY });
        } else if (isHorizontal(startSide)) {
          push({ x: b.x, y: a.y });
        } else {
          push({ x: a.x, y: b.y });
        }
      } else if (first) {
        // Leave the source square to its side.
        push(isHorizontal(startSide) ? { x: b.x, y: a.y } : { x: a.x, y: b.y });
      } else if (last) {
        // Arrive at the target square to its side.
        push(isHorizontal(endSide) ? { x: a.x, y: b.y } : { x: b.x, y: a.y });
      } else {
        // Free leg: horizontal-first when the horizontal distance dominates.
        push(Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? { x: b.x, y: a.y } : { x: a.x, y: b.y });
      }
    }
    push(b);
  }

  return polylineGeometry(pts, labelT, ORTH_CORNER_RADIUS);
}

/** Elbow radius the orthogonal routers round their corners with. */
const ORTH_CORNER_RADIUS = 8;

/**
 * The `EdgeGeometry` of a bare polyline: straight strokes point to point.
 * Both the orthogonal routers and the straight routing reduce to this once
 * their point lists are built.
 *
 * `cornerRadius` rounds each interior corner with a small quadratic arc —
 * the orthogonal elbows pass one; straight routing keeps its sharp corners
 * (a straight polyline's corners ARE its meaning). Labels, hit tests, and
 * the arrow angle still ride the sharp polyline: the visual difference is a
 * few pixels at each elbow, and endpoints/waypoints stay exact.
 */
function polylineGeometry(pts: readonly Pt[], labelT: number, cornerRadius = 0): EdgeGeometry {
  const at = arcLengthAt(pts);
  const tail = pts[pts.length - 1];
  const beforeTail = pts.length > 1 ? pts[pts.length - 2] : tail;

  let path = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const b = pts[i];
    if (cornerRadius <= 0 || i === pts.length - 1) {
      path += ` L ${b.x} ${b.y}`;
      continue;
    }
    const a = pts[i - 1];
    const c = pts[i + 1];
    const inV = { x: b.x - a.x, y: b.y - a.y };
    const outV = { x: c.x - b.x, y: c.y - b.y };
    const inLen = Math.hypot(inV.x, inV.y);
    const outLen = Math.hypot(outV.x, outV.y);
    // Collinear (or degenerate) corners have nothing to round.
    const cross = inV.x * outV.y - inV.y * outV.x;
    const r = Math.min(cornerRadius, inLen / 2, outLen / 2);
    if (r < 0.5 || inLen === 0 || outLen === 0 || cross === 0) {
      path += ` L ${b.x} ${b.y}`;
      continue;
    }
    const p = { x: b.x - (inV.x / inLen) * r, y: b.y - (inV.y / inLen) * r };
    const q = { x: b.x + (outV.x / outLen) * r, y: b.y + (outV.y / outLen) * r };
    path += ` L ${p.x} ${p.y} Q ${b.x} ${b.y} ${q.x} ${q.y}`;
  }

  return {
    path,
    label: at(clampLabelT(labelT)),
    tip: tail,
    angle: Math.atan2(tail.y - beforeTail.y, tail.x - beforeTail.x),
    at,
  };
}

/**
 * Route a straight line between two boxes: the classic flow-chart connector.
 * Attachment points come from `floatingEnds`, exactly like the other
 * routers, so switching an edge between routings never flips which side it
 * leaves through.
 */
export function straightEdgeGeometry(
  source: Box,
  target: Box,
  labelT = 0.5,
  spec?: Pick<EdgePathSpec, "startShape" | "endShape">,
): EdgeGeometry {
  const { p1, p2 } = floatingEnds(source, target, spec);
  return polylineGeometry([p1, p2], labelT);
}

/**
 * Route a right-angle (Manhattan) connector between two boxes.
 *
 * Exit points come from `floatingEnds`, exactly like the curved router, so
 * switching an edge between routings never flips which side it attaches to.
 * The path is 2–3 segments with the elbow at the midpoint — one straight
 * segment whenever the ends line up. `at(t)` is
 * parameterised by ARC LENGTH along the polyline — uniform t-spacing, which is
 * what lets `nearestTOnCurve` (a pure sampler over `at`) drive label dragging
 * for this geometry unchanged.
 */
export function orthogonalEdgeGeometry(
  source: Box,
  target: Box,
  labelT = 0.5,
  spec?: Pick<EdgePathSpec, "startShape" | "endShape">,
): EdgeGeometry {
  const { p1, p2, across } = floatingEnds(source, target, spec);

  let points: Pt[];

  if (across) {
    // Out the left/right side, elbow at mid-x.
    const midX = (p1.x + p2.x) / 2;
    points =
      p1.y === p2.y
        ? [p1, p2]
        : [p1, { x: midX, y: p1.y }, { x: midX, y: p2.y }, p2];
  } else {
    // Out the top/bottom side, elbow at mid-y.
    const midY = (p1.y + p2.y) / 2;
    points =
      p1.x === p2.x
        ? [p1, p2]
        : [p1, { x: p1.x, y: midY }, { x: p2.x, y: midY }, p2];
  }

  return polylineGeometry(points, labelT, ORTH_CORNER_RADIUS);
}

/** How far a loop back to its own box stands off it, and how far along each side it takes. */
export const LOOP_REACH = 22;
/** The width of a loop that leaves and returns by the same side. */
const LOOP_SPAN = 34;
/** How far in from the corner a same-side loop starts. */
const LOOP_INSET = 14;
/** The corner rounding of a loop that goes right round its box. */
const LOOP_WRAP_RADIUS = 14;

type Side = EdgeAnchorSpec["side"];
const sideLength = (box: Box, side: Side) => (isHorizontal(side) ? box.height : box.width);

/**
 * A line from a box back to itself: a retry, a self-transition, "repeat until
 * done". Three pictures, by the sides its ends are on:
 *
 *   adjacent sides — out of one, three quarters of the way round the corner
 *                    between them, and into the other. The default: out of the
 *                    right side and into the top, round the top-right corner,
 *                    the part of a box a flow rarely uses.
 *   the same side  — a lobe standing off that side.
 *   opposite sides — out, round the top (or the right) of the box, and in.
 *
 * Curved by default and squared for right-angle connectors. Waypoints reshape
 * it as they do any line. Its words go outside it (`EdgeGeometry.loop`).
 */
function selfLoopGeometry(
  box: Box,
  routing: "curved" | "orthogonal" | "straight" | undefined,
  labelT: number,
  spec: EdgePathSpec | undefined,
  waypoints: readonly Pt[],
): EdgeGeometry {
  const squared = routing === "orthogonal";
  const shape = spec?.startShape;

  if (waypoints.length) {
    // Each free end faces the handle nearest it, so the loop never starts
    // out by crossing its own box.
    const startSide = spec?.start?.side ?? autoSide(box, waypoints[0]);
    const endSide = spec?.end?.side ?? autoSide(box, waypoints[waypoints.length - 1]);
    // Where a hand-shaped loop has always left and arrived when nobody said.
    const p1 = onOutline(box, startSide, anchorPoint(box, startSide, spec?.start?.t ?? 0.3), shape);
    const p2 = onOutline(box, endSide, anchorPoint(box, endSide, spec?.end?.t ?? 0.7), shape);
    return squared
      ? orthogonalSpecGeometry(p1, startSide, waypoints, p2, endSide, labelT)
      : curvedSpecGeometry(p1, startSide, waypoints, p2, endSide, labelT);
  }

  // One end pinned: the other keeps it company on the same side.
  const startSide: Side = spec?.start?.side ?? spec?.end?.side ?? "right";
  const endSide: Side = spec?.end?.side ?? spec?.start?.side ?? "top";
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  if (startSide === endSide) {
    // A lobe. It sits toward the far end of its side (the right of a top or
    // bottom, the top of a left or right), clear of the middle, where the
    // flow's own lines arrive; and it runs clockwise, like the others.
    const side = startSide;
    const length = sideLength(box, side);
    const span = Math.min(LOOP_SPAN, length * 0.5);
    const inset = Math.min(LOOP_INSET, length * 0.12);
    const farHigh = side === "top" || side === "bottom";
    const far = farHigh ? (length - inset) / length : inset / length;
    const near = farHigh ? (length - inset - span) / length : (inset + span) / length;
    // Clockwise: left to right along the top, down the right, right to left
    // along the bottom, up the left.
    const forward = side === "top" || side === "right";
    const lowT = Math.min(far, near);
    const highT = Math.max(far, near);
    const defStart = forward ? lowT : highT;
    const defEnd = forward ? highT : lowT;
    const step = (span / (length || 1)) * (forward ? 1 : -1);
    const clampT = (t: number) => Math.min(1, Math.max(0, t));
    const givenStart = spec?.start?.t;
    const givenEnd = spec?.end?.t;
    const startT = givenStart ?? (givenEnd !== undefined ? clampT(givenEnd - step) : defStart);
    const endT = givenEnd ?? (givenStart !== undefined ? clampT(givenStart + step) : defEnd);
    const p1 = onOutline(box, side, anchorPoint(box, side, startT), shape);
    const p2 = onOutline(box, side, anchorPoint(box, side, endT), shape);
    const n = outwardNormal(side);
    const chord = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const height = Math.max(18, Math.min(40, chord * 0.8));
    // The lobe stands off the side itself, wherever a silhouette set its ends back.
    const face = anchorPoint(box, side);
    const out = (p: Pt, d: number): Pt =>
      isHorizontal(side) ? { x: face.x + n.x * d, y: p.y } : { x: p.x, y: face.y + n.y * d };
    const words: LoopWords = {
      side,
      x: isHorizontal(side) ? face.x + n.x * height : (p1.x + p2.x) / 2,
      y: isHorizontal(side) ? (p1.y + p2.y) / 2 : face.y + n.y * height,
    };
    if (squared) return { ...polylineGeometry([p1, out(p1, height), out(p2, height), p2], labelT, ORTH_CORNER_RADIUS), loop: words };
    // A cubic's apex is three quarters of the way to its controls.
    const reach = (height * 4) / 3;
    return { ...cubicGeometry([{ a: p1, c1: out(p1, reach), c2: out(p2, reach), b: p2 }], labelT), loop: words };
  }

  const opposite = isHorizontal(startSide) === isHorizontal(endSide);
  if (opposite) {
    // Out, round the top of the box (the right, between top and bottom), and in.
    const p1 = onOutline(box, startSide, anchorPoint(box, startSide, spec?.start?.t), shape);
    const p2 = onOutline(box, endSide, anchorPoint(box, endSide, spec?.end?.t), shape);
    const n1 = outwardNormal(startSide);
    const n2 = outwardNormal(endSide);
    const r = LOOP_REACH;
    const a = { x: p1.x + n1.x * r, y: p1.y + n1.y * r };
    const b = { x: p2.x + n2.x * r, y: p2.y + n2.y * r };
    const round: Pt[] = isHorizontal(startSide)
      ? [{ x: a.x, y: box.y - r }, { x: b.x, y: box.y - r }]
      : [{ x: box.x + box.width + r, y: a.y }, { x: box.x + box.width + r, y: b.y }];
    const words: LoopWords = isHorizontal(startSide)
      ? { side: "top", x: cx, y: box.y - r }
      : { side: "right", x: box.x + box.width + r, y: cy };
    return { ...polylineGeometry([p1, a, ...round, b, p2], labelT, squared ? ORTH_CORNER_RADIUS : LOOP_WRAP_RADIUS), loop: words };
  }

  // Adjacent sides: round the corner they share.
  const vertical: Side = isHorizontal(startSide) ? endSide : startSide;
  const horizontal: Side = isHorizontal(startSide) ? startSide : endSide;
  const corner: Pt = {
    x: horizontal === "right" ? box.x + box.width : box.x,
    y: vertical === "top" ? box.y : box.y + box.height,
  };
  /** How far from the corner an end sits along its side: where it was put, else a loop's reach. */
  const along = (side: Side, t: number | undefined): number => {
    const length = sideLength(box, side);
    if (t === undefined) return Math.min(LOOP_REACH, length * 0.45);
    const fromLow = Math.min(1, Math.max(0, t)) * length;
    const cornerLow = isHorizontal(side) ? vertical === "top" : horizontal === "left";
    return Math.max(4, cornerLow ? fromLow : length - fromLow);
  };
  const a = along(startSide, spec?.start?.t);
  const b = along(endSide, spec?.end?.t);
  // Unit vectors from the corner along each side, toward its end of the loop.
  const u: Pt = isHorizontal(startSide) ? { x: 0, y: vertical === "top" ? 1 : -1 } : { x: horizontal === "right" ? -1 : 1, y: 0 };
  const v: Pt = isHorizontal(endSide) ? { x: 0, y: vertical === "top" ? 1 : -1 } : { x: horizontal === "right" ? -1 : 1, y: 0 };
  const rawP1 = { x: corner.x + u.x * a, y: corner.y + u.y * a };
  const rawP2 = { x: corner.x + v.x * b, y: corner.y + v.y * b };
  // Words above a loop on a top corner, under one on a bottom corner: the
  // loop is as wide as its end on the top or bottom side is far from the corner.
  const tall = isHorizontal(startSide) ? a : b;
  const words: LoopWords = { side: vertical, x: corner.x, y: corner.y + (vertical === "top" ? -tall : tall) };

  if (shape === "diamond") {
    // A diamond offers only its points: a leaf from one to the next, bowed out
    // past the edge between them.
    const p1 = anchorPoint(box, startSide);
    const p2 = anchorPoint(box, endSide);
    const n1 = outwardNormal(startSide);
    const n2 = outwardNormal(endSide);
    const reach = Math.max(LOOP_REACH, Math.min(box.width, box.height) * 0.42);
    const c1 = { x: p1.x + n1.x * reach, y: p1.y + n1.y * reach };
    const c2 = { x: p2.x + n2.x * reach, y: p2.y + n2.y * reach };
    const tip = vertical === "top" ? Math.min(p1.y, p2.y) : Math.max(p1.y, p2.y);
    const leaf: LoopWords = { side: vertical, x: (p1.x + p2.x) / 2 + (horizontal === "right" ? reach : -reach) * 0.35, y: tip };
    if (squared) return { ...polylineGeometry([p1, c1, { x: c1.x, y: c2.y }, c2, p2], labelT, ORTH_CORNER_RADIUS), loop: leaf };
    return { ...cubicGeometry([{ a: p1, c1, c2, b: p2 }], labelT), loop: leaf };
  }

  const p1 = onOutline(box, startSide, rawP1, shape);
  const p2 = onOutline(box, endSide, rawP2, shape);
  if (squared) {
    const n1 = outwardNormal(startSide);
    const n2 = outwardNormal(endSide);
    const o1 = { x: rawP1.x + n1.x * b, y: rawP1.y + n1.y * b };
    const o2 = { x: rawP2.x + n2.x * a, y: rawP2.y + n2.y * a };
    const far = { x: corner.x + n1.x * b + n2.x * a, y: corner.y + n1.y * b + n2.y * a };
    return { ...polylineGeometry([p1, o1, far, o2, p2], labelT, ORTH_CORNER_RADIUS), loop: words };
  }
  // Three quarters of an ellipse about the corner: it leaves square to one
  // side and arrives square to the other by construction. A quarter at a time,
  // each a cubic with the circular-arc constant.
  const at = (phi: number): Pt => ({
    x: corner.x + a * Math.cos(phi) * u.x - b * Math.sin(phi) * v.x,
    y: corner.y + a * Math.cos(phi) * u.y - b * Math.sin(phi) * v.y,
  });
  const tangent = (phi: number): Pt => ({
    x: -a * Math.sin(phi) * u.x - b * Math.cos(phi) * v.x,
    y: -a * Math.sin(phi) * u.y - b * Math.cos(phi) * v.y,
  });
  const segments: CubicSegment[] = [];
  for (let q = 0; q < 3; q++) {
    const from = (q * Math.PI) / 2;
    const to = ((q + 1) * Math.PI) / 2;
    const p = q === 0 ? p1 : at(from);
    const e = q === 2 ? p2 : at(to);
    const t0 = tangent(from);
    const t1 = tangent(to);
    segments.push({
      a: p,
      c1: { x: p.x + t0.x * ARC_KAPPA, y: p.y + t0.y * ARC_KAPPA },
      c2: { x: e.x - t1.x * ARC_KAPPA, y: e.y - t1.y * ARC_KAPPA },
      b: e,
    });
  }
  return { ...cubicGeometry(segments, labelT), loop: words };
}

type CubicSegment = { a: Pt; c1: Pt; c2: Pt; b: Pt };

/** The geometry of a run of cubic Béziers, end to end. */
function cubicGeometry(segments: readonly CubicSegment[], labelT: number): EdgeGeometry {
  const first = segments[0];
  const last = segments[segments.length - 1];
  const path =
    `M ${first.a.x} ${first.a.y} ` +
    segments.map((s) => `C ${s.c1.x} ${s.c1.y}, ${s.c2.x} ${s.c2.y}, ${s.b.x} ${s.b.y}`).join(" ");
  const flat: Pt[] = [first.a];
  for (const s of segments) {
    for (let k = 1; k <= SPLINE_SAMPLES; k++) {
      const t = k / SPLINE_SAMPLES;
      const w = 1 - t;
      flat.push({
        x: w * w * w * s.a.x + 3 * w * w * t * s.c1.x + 3 * w * t * t * s.c2.x + t * t * t * s.b.x,
        y: w * w * w * s.a.y + 3 * w * w * t * s.c1.y + 3 * w * t * t * s.c2.y + t * t * t * s.b.y,
      });
    }
  }
  const at = arcLengthAt(flat);
  return {
    path,
    label: at(clampLabelT(labelT)),
    tip: last.b,
    angle: Math.atan2(last.b.y - last.c2.y, last.b.x - last.c2.x),
    at,
  };
}

/** Where the line from the middle of `box` to the middle of `other` leaves `box`: on its circle, or on the box round anything else. */
function toward(box: Box, other: Box, shape: NodeShape | undefined): Pt {
  const [rx, ry] = [box.width / 2, box.height / 2];
  const [cx, cy] = [box.x + rx, box.y + ry];
  const [dx, dy] = [other.x + other.width / 2 - cx, other.y + other.height / 2 - cy];
  if (!(rx > 0) || !(ry > 0) || (!dx && !dy)) return { x: cx, y: cy };
  const round = shape === "ellipse" || isCircleShape(shape);
  const k = round ? 1 / Math.hypot(dx / rx, dy / ry) : 1 / Math.max(Math.abs(dx) / rx, Math.abs(dy) / ry);
  // Boxes over each other: the line stops halfway rather than coming out of the far side.
  return { x: cx + dx * Math.min(k, 0.5), y: cy + dy * Math.min(k, 0.5) };
}

/**
 * One entry point for both routings, so the on-screen edge and the exporters
 * can never disagree about which router an edge uses. Pass the edge's stored
 * path spec (anchors/waypoints) as the fifth argument; with no spec the
 * output is identical to what this function always produced.
 */
export function edgeGeometryFor(
  routing: "curved" | "orthogonal" | "straight" | undefined,
  source: Box,
  target: Box,
  labelT = 0.5,
  spec?: EdgePathSpec,
): EdgeGeometry {
  const waypoints: Pt[] = (spec?.points ?? []).map(([x, y]) => ({ x, y }));

  // A self-loop: both ends on the same box. Every point-to-point router
  // degenerates here (zero-length chord), so the loop is its own case.
  if (
    source.x === target.x &&
    source.y === target.y &&
    source.width === target.width &&
    source.height === target.height
  ) {
    return selfLoopGeometry(source, routing, labelT, spec, waypoints);
  }

  if (spec?.aimed && routing === "straight" && !waypoints.length) {
    return { ...polylineGeometry([toward(source, target, spec.startShape), toward(target, source, spec.endShape)], labelT), sides: floatingSides(source, target) };
  }
  const out = throughGeometry(routing, source, target, labelT, spec);
  if (out) return out;
  const sides = endSides(source, target, spec);
  if (!spec?.start && !spec?.end && !waypoints.length) {
    const floating =
      routing === "orthogonal"
        ? orthogonalEdgeGeometry(source, target, labelT, spec)
        : routing === "straight"
          ? straightEdgeGeometry(source, target, labelT, spec)
          : floatingEdgeGeometry(source, target, labelT, spec);
    return { ...floating, sides };
  }

  const free = !waypoints.length;
  const { start: startSide, end: endSide } = sides;
  let p1 = anchorPoint(source, startSide, spec?.start?.t);
  let p2 = anchorPoint(target, endSide, spec?.end?.t);
  // An unpinned end facing a pinned one lines up with it where its side
  // reaches, so pinning one end of a straight line keeps it straight.
  if (free && isHorizontal(startSide) === isHorizontal(endSide) && startSide !== endSide) {
    if (!spec?.end) p2 = lineUp(target, endSide, p1) ?? p2;
    else if (!spec?.start) p1 = lineUp(source, startSide, p2) ?? p1;
  }
  p1 = onOutline(source, startSide, p1, spec?.startShape);
  p2 = onOutline(target, endSide, p2, spec?.endShape);

  const routed =
    routing === "orthogonal"
      ? orthogonalSpecGeometry(p1, startSide, waypoints, p2, endSide, labelT, spec?.bend)
      : routing === "straight"
        ? polylineGeometry([p1, ...waypoints, p2], labelT)
        : curvedSpecGeometry(p1, startSide, waypoints, p2, endSide, labelT);
  return { ...routed, sides };
}

/** How much of a line's `t` its straight run out of a group takes: short of where a label can go, so none is ever put on it. */
const THROUGH_T = 0.1;

/** A line one or both of whose ends run straight out of a group: the runs, and the line proper between them. */
function throughGeometry(
  routing: "curved" | "orthogonal" | "straight" | undefined,
  source: Box,
  target: Box,
  labelT: number,
  spec: EdgePathSpec | undefined,
): EdgeGeometry | undefined {
  const run = (box: Box, anchor: EdgeAnchorSpec | undefined, shape: NodeShape | undefined, border: number | undefined): [Pt, Pt] | undefined => {
    if (!anchor || border === undefined) return undefined;
    const from = onOutline(box, anchor.side, anchorPoint(box, anchor.side, anchor.t), shape);
    const to = isHorizontal(anchor.side) ? { x: border, y: from.y } : { x: from.x, y: border };
    const ahead = anchor.side === "right" || anchor.side === "bottom" ? to.x - from.x + to.y - from.y : from.x - to.x + from.y - to.y;
    return ahead > 0.5 ? [from, to] : undefined;
  };
  const first = run(source, spec?.start, spec?.startShape, spec?.startThrough);
  const last = run(target, spec?.end, spec?.endShape, spec?.endThrough);
  if (!spec || (!first && !last)) return undefined;
  const spot = (p: Pt): Box => ({ x: p.x, y: p.y, width: 0, height: 0 });
  const { startThrough: _startThrough, endThrough: _endThrough, start, end, startShape, endShape, ...rest } = spec;
  // An end that only has a side is where the line comes straight at it, if the side reaches that far.
  const facing = (box: Box, anchor: EdgeAnchorSpec | undefined, at: Pt | undefined): EdgeAnchorSpec | undefined => {
    if (!anchor || anchor.t !== undefined || !at || spec.points?.length) return anchor;
    const level = lineUp(box, anchor.side, at);
    if (!level) return anchor;
    return { side: anchor.side, t: isHorizontal(anchor.side) ? (level.y - box.y) / box.height : (level.x - box.x) / box.width };
  };
  const between = edgeGeometryFor(routing, first ? spot(first[1]) : source, last ? spot(last[1]) : target, labelT, {
    ...rest,
    start: first ? { side: start!.side } : facing(source, start, last?.[1]),
    end: last ? { side: end!.side } : facing(target, end, first?.[1]),
    ...(first ? {} : { startShape }),
    ...(last ? {} : { endShape }),
  });
  const before = first ? THROUGH_T : 0;
  const after = last ? THROUGH_T : 0;
  const mix = ([a, b]: [Pt, Pt], f: number): Pt => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  const at = (t: number): Pt => {
    if (first && t < before) return mix(first, Math.max(0, t / before));
    if (last && t > 1 - after) return mix([last[1], last[0]], Math.min(1, (t - 1 + after) / after));
    return between.at((t - before) / (1 - before - after));
  };
  const lead = first ? `M ${first[0].x} ${first[0].y} L ${first[1].x} ${first[1].y}${between.path.replace(/^M\s*\S+\s+\S+/, "")}` : between.path;
  return {
    path: last ? `${lead} L ${last[0].x} ${last[0].y}` : lead,
    label: at(clampLabelT(labelT)),
    tip: last ? last[0] : between.tip,
    angle: last ? Math.atan2(last[0].y - last[1].y, last[0].x - last[1].x) : between.angle,
    at,
    sides: { start: start?.side ?? between.sides!.start, end: end?.side ?? between.sides!.end },
    out: { path: between.path, ...(first ? { start: { ...first[1], t: before } } : {}), ...(last ? { end: { ...last[1], t: 1 - after } } : {}) },
  };
}

// ─── Un-crossing endpoints that share a side ─────────────────────────────────

/** The fraction each end of an edge moved to, for the ends that moved. */
export interface EndSlots {
  start?: number;
  end?: number;
  /**
   * The side a bundled end sits on (`bundleSideEnds`). An end with no anchor
   * of its own floats, so its slot carries the side the fraction is along.
   */
  startSide?: EdgeAnchorSpec["side"];
  endSide?: EdgeAnchorSpec["side"];
  /** Where an end that goes straight out of its group comes out of it: `EdgePathSpec`. */
  startThrough?: number;
  endThrough?: number;
  /** Where its elbow is, among the lines it leaves the group with: `EdgePathSpec`. */
  bend?: number;
}

/** One edge as the un-crossing pass sees it: its boxes, its resolved spec, and which ends it may move. */
export interface SideSlotEdge {
  id: string;
  source: string;
  target: string;
  /** Anchors already resolved — rows applied — plus any waypoints. */
  spec: EdgePathSpec;
  /**
   * Which ends sit where a ROW put them rather than where a hand did. Only
   * those are traded: a fraction the user dragged into place is theirs, and
   * a floating end has no slot of its own to trade.
   */
  autoStart?: boolean;
  autoEnd?: boolean;
}

/** How many sweeps the pass makes before it stops chasing a moving target. */
const UNCROSS_SWEEPS = 4;

/**
 * Trade the slots of endpoints that share a side of a box so their lines
 * leave it in the order their destinations lie.
 *
 * Two foreign keys on neighbouring rows, the upper one pointing at a table
 * BELOW the one the lower points at, cross each other the moment they leave
 * the box. Swapping which row each line leaves from removes the crossing
 * while every line still leaves through the same face — the rows are the
 * same slots, handed out in a different order. This is that swap, in
 * general form: per (box, side), the group's slots are sorted along the
 * face and handed to its lines sorted by where each heads next (the first
 * waypoint, or the other end's own attachment point), the axis being the
 * one the face runs along. Ties keep their original order, so a group whose
 * lines already fan out in destination order is byte-identical.
 *
 * A line's destination can itself be a slot the pass is trading, so groups
 * are visited in document order with LIVE positions — the far end's slot as
 * already traded, not as stored — and swept again while anything moved.
 * Every edge links exactly two groups, so a group visited after its
 * neighbour reads that neighbour's final order and the pair agree; a group
 * visited before a neighbour that then moved is what the extra sweeps are
 * for. The sweep count is fixed, so the result is deterministic and a drag
 * never sees the assignment dither.
 *
 * Returns the ends that moved, as the fraction each now sits at. Nothing
 * else about an anchor changes — never the side.
 */
export function uncrossSideSlots(
  edges: readonly SideSlotEdge[],
  boxOf: (id: string) => Box | undefined,
): Map<string, EndSlots> {
  type End = { edge: SideSlotEdge; which: "start" | "end"; side: EdgeAnchorSpec["side"]; t: number };
  const groups = new Map<string, End[]>();
  for (const edge of edges) {
    if (edge.source === edge.target || !boxOf(edge.source) || !boxOf(edge.target)) continue;
    const consider = (which: "start" | "end", auto: boolean | undefined) => {
      const anchor = edge.spec[which];
      if (!auto || !anchor) return;
      const node = which === "start" ? edge.source : edge.target;
      const key = `${node}|${anchor.side}`;
      const end: End = { edge, which, side: anchor.side, t: anchor.t ?? 0.5 };
      const group = groups.get(key);
      if (group) group.push(end);
      else groups.set(key, [end]);
    };
    consider("start", edge.autoStart);
    consider("end", edge.autoEnd);
  }

  const moved = new Map<string, EndSlots>();
  const liveT = (edge: SideSlotEdge, which: "start" | "end") =>
    moved.get(edge.id)?.[which] ?? edge.spec[which]?.t;
  const centerOf = (b: Box): Pt => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

  /**
   * Where this end's line travels to first — the same point `edgeGeometryFor`
   * aims the launch at: the nearest waypoint, else the other end's attachment,
   * which for an unanchored end is the centre of whichever face looks back.
   */
  const farPoint = (edge: SideSlotEdge, which: "start" | "end"): Pt => {
    const points = edge.spec.points ?? [];
    if (points.length) {
      const [x, y] = which === "start" ? points[0] : points[points.length - 1];
      return { x, y };
    }
    const other = which === "start" ? "end" : "start";
    const otherBox = boxOf(which === "start" ? edge.target : edge.source)!;
    const ownBox = boxOf(which === "start" ? edge.source : edge.target)!;
    const anchor = edge.spec[other];
    return anchor
      ? anchorPoint(otherBox, anchor.side, liveT(edge, other) ?? anchor.t)
      : anchorPoint(otherBox, autoSide(otherBox, centerOf(ownBox)), 0.5);
  };

  for (let sweep = 0; sweep < UNCROSS_SWEEPS; sweep++) {
    let changed = false;
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const axis = isHorizontal(group[0].side) ? "y" : "x";
      const slots = group.map((end) => end.t).sort((a, b) => a - b);
      const order = group
        .map((end, index) => ({ end, index, far: farPoint(end.edge, end.which)[axis] }))
        // Stable on the original slot order: a tie is not a reason to move.
        .sort((a, b) => a.far - b.far || a.end.t - b.end.t || a.index - b.index);
      order.forEach(({ end }, i) => {
        const t = slots[i];
        if ((liveT(end.edge, end.which) ?? end.t) === t) return;
        changed = true;
        const entry = moved.get(end.edge.id) ?? {};
        // Back on its own row: no longer a move.
        if (t === end.t) delete entry[end.which];
        else entry[end.which] = t;
        if (entry.start === undefined && entry.end === undefined) moved.delete(end.edge.id);
        else moved.set(end.edge.id, entry);
      });
    }
    if (!changed) break;
  }
  return moved;
}

// ─── Bundling the ends that share a side ─────────────────────────────────────

/** One end of a line as `bundleSideEnds` sees it. */
export interface BundleEnd {
  /** The edge's id. */
  id: string;
  which: "start" | "end";
  /** The node this end attaches to, and the side of it. */
  node: string;
  side: EdgeAnchorSpec["side"];
  /** How wide the end is across its line: its glyph, or the bare stroke (`endGlyphSpan`). */
  span: number;
  /**
   * The room it takes either way along the side, when that isn't half its
   * glyph: a badge, or words that stand on the line there (`endRoom` in
   * line-ends.ts). `gap` is the clear space it wants past that.
   */
  room?: { before: number; after: number; gap: number };
  /** Where the line heads first, along the axis the side runs — the bundle's order. */
  far: number;
  /** Nobody has said where on the box it goes, so on a wide side it is where the line is heading. */
  floats?: boolean;
}

/**
 * A side this long is no longer one place: a line meets it where it is heading.
 * Twenty lines to the middle of a frame a screen wide all cross each other on
 * the way there, and whatever stands in front of it.
 */
export const WIDE_SIDE = 340;
/** Clear space between neighbouring ends there. */
const WIDE_GAP = 10;

/** Clear space between neighbouring ends of a bundle. */
const BUNDLE_GAP = 1;

/** A bare line's width at its end: the stroke. */
const LINE_SPAN = 1.8;

/**
 * Each end glyph's width across its line, stroke included: the filled shapes
 * are exactly their outline, a stroked one adds the 1.8 stroke. Read off the
 * paths `edgeHeadPath` and `crowsFootPath` draw.
 */
const HEAD_SPAN: Record<EdgeHeadSpec, number> = {
  arrow: 9,
  open: 10.8,
  diamond: 10.2,
  "diamond-filled": 8.4,
  triangle: 13.8,
  circle: 8.8,
  "circle-filled": 8,
  bar: 11.8,
  slash: 11.8,
};
const MARKER_SPAN = 13.8;

/** How wide an end is across its line: its crow's foot, else its head, else the stroke. */
export function endGlyphSpan(head: EdgeHeadSpec | undefined, marker: CardinalityMarker | undefined): number {
  if (marker) return MARKER_SPAN;
  return head ? (HEAD_SPAN[head] ?? HEAD_SPAN.arrow) : LINE_SPAN;
}

/**
 * Lines that meet one side of a box enter it side by side, as if zip-tied:
 * per (box, side), every end placed there is laid out along the side with
 * a pixel between neighbouring glyphs — arrowhead beside arrowhead, or
 * further where an end carries a badge or words — the whole bundle
 * centred on the side, and ordered by where each line heads
 * (`far`), so lines arriving from the left take the left of the bundle and
 * none cross on the way in. Ties keep document order.
 *
 * Where the ends sit depends only on the box, how many share the side and
 * their order — not on where the far ends are. Dragging the nodes at the
 * other ends leaves the bundle where it is until two of them trade places
 * along the side. A bundle wider than the side is squeezed to fit it.
 *
 * Only sides two or more ends share are bundled; a lone end keeps floating.
 * A side too wide to be one place (`WIDE_SIDE`) is the exception: the ends
 * nobody has placed stand along it where their lines are heading, clear of
 * what hangs from the left of a bottom side (`hangsOf`, how far in it reaches):
 * an arrowhead behind a name tag can't be seen.
 * Returns each bundled end's fraction along its side, and the side.
 */
export function bundleSideEnds(
  ends: readonly BundleEnd[],
  boxOf: (id: string) => Box | undefined,
  hangsOf?: (id: string) => number | undefined,
): Map<string, EndSlots> {
  const groups = new Map<string, Array<{ end: BundleEnd; index: number }>>();
  ends.forEach((end, index) => {
    const key = `${end.node}|${end.side}`;
    const group = groups.get(key);
    if (group) group.push({ end, index });
    else groups.set(key, [{ end, index }]);
  });

  const out = new Map<string, EndSlots>();
  for (const group of groups.values()) {
    const { node, side } = group[0].end;
    const box = boxOf(node);
    const [start, size] = !box ? [0, 0] : isHorizontal(side) ? [box.y, box.height] : [box.x, box.width];
    const wide = size >= WIDE_SIDE && group.some(({ end }) => end.floats);
    if (!(size > 0) || (group.length < 2 && !wide)) continue;
    const wish = ({ far, floats }: BundleEnd) => (wide && !floats ? start + size / 2 : far);
    const order = [...group].sort((a, b) => wish(a.end) - wish(b.end) || a.end.far - b.end.far || a.index - b.index);
    // Centre to centre, each neighbour sits half of each glyph plus the gap apart.
    const roomOf = ({ span, room }: BundleEnd) => room ?? { before: span / 2, after: span / 2, gap: BUNDLE_GAP };
    const offsets = [0];
    for (let i = 1; i < order.length; i++) {
      const a = roomOf(order[i - 1].end);
      const b = roomOf(order[i].end);
      offsets.push(offsets[i - 1] + a.after + b.before + Math.max(a.gap, b.gap, wide ? WIDE_GAP : 0));
    }
    const total = offsets[offsets.length - 1];
    const [first0, hi] = usableSpan(start, size);
    const hangs = wide && side === "bottom" ? (hangsOf?.(node) ?? 0) : 0;
    const lo = hangs && start + hangs + WIDE_GAP + total <= hi ? Math.max(first0, start + hangs + WIDE_GAP) : first0;
    const squeeze = total > hi - lo ? (hi - lo) / total : 1;
    const middle = start + size / 2 - (total * squeeze) / 2;
    const slid = wide ? isotonic(order.map(({ end }, i) => wish(end) - offsets[i] * squeeze), order.map(() => 1)) : [];
    order.forEach(({ end }, i) => {
      const first = wide ? Math.min(hi - total * squeeze, Math.max(lo, slid[i])) : middle;
      const entry = out.get(end.id) ?? {};
      entry[end.which] = (first + offsets[i] * squeeze - start) / size;
      entry[end.which === "start" ? "startSide" : "endSide"] = side;
      out.set(end.id, entry);
    });
  }
  return out;
}

// ─── Crow's-foot cardinality markers ─────────────────────────────────────────

/**
 * The four cardinalities crow's-foot (IE) notation can draw. Derived from an
 * edge's end label rather than stored separately: the cardinality IS the
 * marker, and a second field would let the symbol and the text disagree.
 */
export type CardinalityMarker = "one" | "zero-one" | "one-many" | "zero-many";

/**
 * Read an end label as a cardinality, or nothing.
 *
 * Deliberately strict: only text that genuinely reads as a cardinality earns a
 * symbol. An end label saying "owns" is role text and keeps the plain line it
 * has always had — a lenient parser would draw "exactly one" on every labelled
 * architecture edge in every existing document.
 */
export function cardinalityMarker(text: string | undefined): CardinalityMarker | undefined {
  const t = (text ?? "").trim().toLowerCase();
  if (!t) return undefined;
  const many = /\*|\+|\bn\b|\bmany\b/.test(t);
  const zero = /^0|\?|\bzero\b|\boptional\b/.test(t);
  const one = /^1|\bone\b/.test(t);
  if (many) return zero ? "zero-many" : one ? "one-many" : "zero-many";
  if (zero) return "zero-one";
  if (one) return "one";
  return undefined;
}

/** Structural twin of the schema's `Notation` — geometry stays import-free. */
export type NotationSpec = "both" | "uml" | "crowsfoot";

/**
 * What one END shows under a notation: the crow's-foot symbol to draw at the
 * box (if any) and the text to print further in (if any). One resolver for
 * the canvas and the exporters, so a PNG's ends are the screen's.
 *
 *   both       symbol when the text reads as a cardinality, and the text
 *   crowsfoot  the symbol alone for such text; role text still prints
 *   uml        never a symbol — the text is the multiplicity, and the end
 *              glyphs (a composition's diamond, a generalization's triangle)
 *              get their point back
 */
export function endNotation(
  text: string | undefined,
  notation: NotationSpec = "both",
): { marker?: CardinalityMarker; text?: string } {
  const marker = notation === "uml" ? undefined : cardinalityMarker(text);
  const shown = notation === "crowsfoot" && marker ? undefined : text || undefined;
  return { ...(marker ? { marker } : {}), ...(shown ? { text: shown } : {}) };
}

/** Structural twin of the schema's `EdgeHead` — geometry stays import-free. */
export type EdgeHeadSpec = "arrow" | "open" | "diamond" | "diamond-filled" | "triangle" | "circle" | "circle-filled" | "bar" | "slash";

/**
 * One path for an end glyph at `point`, where `angleIntoBox` is the direction
 * of travel INTO that endpoint (`geo.angle` at the target, `startAngle(geo)`
 * at the source). Every glyph is drawn BACKWARD from the point — apex at the
 * attachment, body reaching back along the line — because the canvas paints
 * nodes over edges: anything past the attachment disappears under the box.
 *
 * `filled` says how to render: the classic arrow is a filled shape, the rest
 * are strokes. One function for both renderers, like `crowsFootPath`, so the
 * PNG's arrowheads are the screen's.
 */
export function edgeHeadPath(
  head: EdgeHeadSpec,
  point: { x: number; y: number },
  angleIntoBox: number,
): { d: string; filled: boolean } {
  // Back along the line; `n` is perpendicular to that.
  const dx = -Math.cos(angleIntoBox);
  const dy = -Math.sin(angleIntoBox);
  const nx = -dy;
  const ny = dx;
  const at = (along: number, across = 0) =>
    `${point.x + dx * along + nx * across} ${point.y + dy * along + ny * across}`;

  switch (head) {
    case "open":
      // A chevron: two strokes meeting at the point, never closed.
      return { d: `M ${at(9, 4.5)} L ${at(0)} L ${at(9, -4.5)}`, filled: false };
    case "diamond":
      // UML aggregation: a hollow rhombus, nose at the attachment.
      return {
        d: `M ${at(0)} L ${at(6, 4.2)} L ${at(12)} L ${at(6, -4.2)} Z`,
        filled: false,
      };
    case "diamond-filled":
      // UML composition: the same rhombus, solid — the whole owns the part.
      return {
        d: `M ${at(0)} L ${at(6, 4.2)} L ${at(12)} L ${at(6, -4.2)} Z`,
        filled: true,
      };
    case "triangle":
      // UML generalization: a hollow triangle, apex at the parent. A touch
      // larger than the arrow so the outline reads as a shape, not a stroke.
      return { d: `M ${at(0)} L ${at(11, 6)} L ${at(11, -6)} Z`, filled: false };
    case "circle":
      // A hollow ring touching the attachment point.
      return {
        d:
          `M ${at(0)} A 3.5 3.5 0 1 0 ${at(7)} ` +
          `A 3.5 3.5 0 1 0 ${at(0)}`,
        filled: false,
      };
    case "circle-filled":
      // A solid dot: ArchiMate's assignment, a node in a wiring diagram.
      return { d: `M ${at(0)} A 4 4 0 1 0 ${at(8)} A 4 4 0 1 0 ${at(0)} Z`, filled: true };
    case "bar":
      // A tee: one perpendicular tick right at the attachment.
      return { d: `M ${at(1, 5)} L ${at(1, -5)}`, filled: false };
    case "slash":
      // A stroke across the line a little way out: BPMN's default flow.
      return { d: `M ${at(13, 5)} L ${at(7, -5)}`, filled: false };
    default:
      // The classic solid triangle, apex at the attachment.
      return { d: `M ${at(0)} L ${at(9, 4.5)} L ${at(9, -4.5)} Z`, filled: true };
  }
}

// ─── Where the stroke stops at an end glyph ──────────────────────────────────

/**
 * How far short of the attachment point the line's own stroke stops, per end
 * glyph. A stroke run to the point of a filled arrow is wider than the point
 * is: the point is buried and a stub of line shows past the head. One run
 * through a hollow glyph shows inside it. So the stroke ends inside a filled
 * glyph, where the glyph is wider than any line and a round cap, and under the
 * back of a hollow one's outline. A chevron and a tee are drawn ON the line,
 * which still runs to the box.
 */
const HEAD_INSET: Record<EdgeHeadSpec, number> = {
  arrow: 7,
  "diamond-filled": 6,
  diamond: 12,
  triangle: 11.5,
  circle: 7.5,
  "circle-filled": 4,
  open: 0,
  bar: 0,
  slash: 0,
};

/**
 * How far back from its attachment point a line's stroke stops at an end that
 * draws this glyph: see `strokePath`. A crow's foot is drawn on the line, like
 * no glyph at all, so both keep the stroke to the box.
 */
export function endGlyphInset(head: EdgeHeadSpec | undefined, marker?: CardinalityMarker): number {
  if (marker || !head) return 0;
  return HEAD_INSET[head] ?? HEAD_INSET.arrow;
}

/** One stretch of a path: the control points of a Bézier of degree one to three. */
type Stretch = Pt[];

/** The stretches of a path made of one `M` and then `L`, `Q` and `C`, which is every path a router builds. */
function pathStretches(d: string): { start: Pt; stretches: Stretch[] } | undefined {
  const tokens = d.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?|[a-zA-Z]/g);
  if (!tokens || tokens[0] !== "M") return undefined;
  const takes: Record<string, number> = { M: 2, L: 2, Q: 4, C: 6 };
  const stretches: Stretch[] = [];
  let start: Pt | undefined;
  let at: Pt | undefined;
  let command = "";
  let numbers: number[] = [];
  for (const token of tokens) {
    if (/^[a-zA-Z]$/.test(token)) {
      // A second `M` is a second line, and anything else is not ours to cut.
      if (!(token in takes) || numbers.length || (token === "M" && start)) return undefined;
      command = token;
      continue;
    }
    numbers.push(Number(token));
    if (numbers.length < takes[command]) continue;
    const points: Pt[] = [];
    for (let i = 0; i < numbers.length; i += 2) points.push({ x: numbers[i], y: numbers[i + 1] });
    numbers = [];
    if (command === "M") {
      if (start) return undefined;
      start = points[0];
    } else if (at) {
      stretches.push([at, ...points]);
    }
    at = points[points.length - 1];
  }
  return start && !numbers.length ? { start, stretches } : undefined;
}

/** The two halves of a stretch cut at `t`, by de Casteljau. */
function splitStretch(stretch: Stretch, t: number): [Stretch, Stretch] {
  const left: Pt[] = [];
  const right: Pt[] = [];
  let level = stretch;
  while (level.length) {
    left.push(level[0]);
    right.unshift(level[level.length - 1]);
    const next: Pt[] = [];
    for (let i = 0; i + 1 < level.length; i++) {
      next.push({ x: level[i].x + (level[i + 1].x - level[i].x) * t, y: level[i].y + (level[i + 1].y - level[i].y) * t });
    }
    level = next;
  }
  return [left, right];
}

/** A piece whose control points stray this little from its chord has the chord's length, near enough. */
const FLAT_PIECE = 0.001;
/** A piece of curve this short runs evenly in `t`, near enough: a place inside it is read off in proportion. */
const SHORT_PIECE = 0.25;
/** Halvings after which a piece is taken as it is: a cusp never goes flat. */
const DEEPEST_PIECE = 40;

/**
 * Where a stretch has run `length` from its start: the `t`, or, when the
 * stretch is shorter than that, how much of `length` is `left` at its end.
 *
 * A curve does not run evenly in `t`, and chords sampled along it miss most of
 * a tight turn, so the stretch is halved until a piece is flat: its length is
 * then known, between its chord and the polygon of its control points. The
 * pieces are walked from the start and only made as far as the place, so a
 * length near the start costs the same on a short stretch and a very long
 * one, and is as exact. Measure from the end being cut (see `cutFarEnd`).
 */
function runAlong(stretch: Stretch, length: number): { t: number } | { left: number } {
  let left = length;
  const walk = (piece: Stretch, from: number, to: number, depth: number): number | undefined => {
    const chord = Math.hypot(piece[piece.length - 1].x - piece[0].x, piece[piece.length - 1].y - piece[0].y);
    let polygon = 0;
    for (let i = 0; i + 1 < piece.length; i++) polygon += Math.hypot(piece[i + 1].x - piece[i].x, piece[i + 1].y - piece[i].y);
    const deepest = depth >= DEEPEST_PIECE;
    if (polygon - chord <= FLAT_PIECE || deepest) {
      const run = (chord + polygon) / 2;
      if (run <= left) {
        left -= run;
        return undefined;
      }
      // A straight line runs evenly whatever its length, a curve only over a short piece.
      if (piece.length === 2 || polygon <= SHORT_PIECE || deepest) return from + ((to - from) * left) / run;
    }
    const [near, far] = splitStretch(piece, 0.5);
    const mid = (from + to) / 2;
    return walk(near, from, mid, depth + 1) ?? walk(far, mid, to, depth + 1);
  };
  const t = walk(stretch, 0, 1, 0);
  return t === undefined ? { left } : { t };
}

/** The stretches with `distance` along the line cut off their far end. */
function cutFarEnd(stretches: readonly Stretch[], distance: number): Stretch[] {
  const out = [...stretches];
  let left = distance;
  while (out.length && left > 0) {
    const last = out[out.length - 1];
    // Walked back from the end being cut, not out from the far start: what is
    // measured is the few pixels cut, never the length of the line.
    const reached = runAlong([...last].reverse(), left);
    if ("left" in reached) {
      out.pop();
      left = reached.left;
      continue;
    }
    out[out.length - 1] = splitStretch(last, 1 - reached.t)[0];
    left = 0;
  }
  return out;
}

const turnedRound = (stretches: readonly Stretch[]): Stretch[] => stretches.map((s) => [...s].reverse()).reverse();

/**
 * The line as it is stroked: `geo.path`, stopped `startInset` short of its
 * first point and `endInset` short of its last, measured along the line. Pass
 * each end's `endGlyphInset`, and the stroke ends where its glyph takes over
 * instead of showing past an arrow's point or through a hollow diamond.
 *
 * Only the visible stroke is cut. `geo.path`, `geo.tip` and `geo.at` still
 * describe the whole line, box to box: that is what a pointer grabs, where the
 * glyph is drawn and what a label rides. A line shorter than its glyphs has no
 * stroke left to draw.
 */
export function strokePath(geo: EdgeGeometry, startInset: number, endInset: number): string {
  if (!(startInset > 0) && !(endInset > 0)) return geo.path;
  const parsed = pathStretches(geo.path);
  if (!parsed) return geo.path;
  let stretches = cutFarEnd(parsed.stretches, Math.max(0, endInset));
  if (startInset > 0) stretches = turnedRound(cutFarEnd(turnedRound(stretches), startInset));
  const first = stretches[0]?.[0] ?? parsed.start;
  const num = (value: number) => Math.round(value * 1000) / 1000;
  const put = (p: Pt) => `${num(p.x)} ${num(p.y)}`;
  return [
    `M ${put(first)}`,
    ...stretches.map((s) => `${"LQC"[s.length - 2]} ${s.slice(1).map(put).join(s.length === 4 ? ", " : " ")}`),
  ].join(" ");
}

/** Distance from the box to the crow's foot's apex. */
const FOOT_LEN = 12;
/** Half-width of the foot where it meets the box. */
const FOOT_SPREAD = 6;
/** Half-length of a "one" tick. */
const TICK_HALF = 6;
/** Radius of the "zero" ring. */
const RING_R = 4;

/**
 * One stroked path for a cardinality marker at `point`, where `angleIntoBox`
 * is the direction of travel INTO that box (`geo.angle` at the target,
 * `startAngle(geo)` at the source).
 *
 * Returned as a single `d` string of subpaths so both renderers draw it the
 * same way with one stroke: the canvas as an SVG `<path>`, the exporters as a
 * `path` draw command. Nothing here is filled — a filled ring would read as a
 * dot, which in this notation means the opposite of what it says.
 */
export function crowsFootPath(
  marker: CardinalityMarker,
  point: { x: number; y: number },
  angleIntoBox: number,
): string {
  // Away from the box, back along the line; `n` is perpendicular to that.
  const dx = -Math.cos(angleIntoBox);
  const dy = -Math.sin(angleIntoBox);
  const nx = -dy;
  const ny = dx;
  const at = (along: number, across = 0) =>
    `${point.x + dx * along + nx * across} ${point.y + dy * along + ny * across}`;

  const parts: string[] = [];
  const many = marker === "one-many" || marker === "zero-many";
  if (many) {
    // Three prongs converging away from the entity, splayed against it.
    parts.push(`M ${at(FOOT_LEN)} L ${at(0, FOOT_SPREAD)}`);
    parts.push(`M ${at(FOOT_LEN)} L ${at(0, -FOOT_SPREAD)}`);
    parts.push(`M ${at(FOOT_LEN)} L ${at(0)}`);
  }
  const tick = many ? 17 : 11;
  if (marker === "one" || marker === "one-many" || marker === "zero-one") {
    parts.push(`M ${at(tick, TICK_HALF)} L ${at(tick, -TICK_HALF)}`);
  }
  // "Exactly one" is two bars — the second is what distinguishes it from the
  // mandatory half of "one or more".
  if (marker === "one") {
    parts.push(`M ${at(tick + 5, TICK_HALF)} L ${at(tick + 5, -TICK_HALF)}`);
  }
  if (marker === "zero-one" || marker === "zero-many") {
    const c = many ? 23 : 17;
    parts.push(
      `M ${at(c - RING_R)} A ${RING_R} ${RING_R} 0 1 0 ${at(c + RING_R)} ` +
        `A ${RING_R} ${RING_R} 0 1 0 ${at(c - RING_R)}`,
    );
  }
  return parts.join(" ");
}

/**
 * How far in from each box an end label (cardinality) sits. Shared by the
 * on-screen edge and the export emitter so the two place it identically — and
 * pushed clear of a marker when one is drawn, since the symbol occupies the
 * span the text would otherwise sit in.
 */
export const END_LABEL_INSET = 24;

export const endLabelInset = (marker: CardinalityMarker | undefined) => (marker ? 38 : END_LABEL_INSET);

/**
 * Approximate path length, by flattening `at`. Every geometry here is
 * arc-length parameterised, so this is all that's needed to convert a distance
 * in pixels into a `t`.
 */
export function approxLength(geo: EdgeGeometry, samples = 24): number {
  let total = 0;
  let prev = geo.at(0);
  for (let i = 1; i <= samples; i++) {
    const next = geo.at(i / samples);
    total += Math.hypot(next.x - prev.x, next.y - prev.y);
    prev = next;
  }
  return total;
}

/**
 * `strokePath` for a line in dashes, and the dashes for it at that length. On
 * one too short to show two of them they are a dash, a gap and a dash of a
 * third of it each: one dash with a gap after it reads as a solid line that
 * stops early. A curve between two boxes nearly touching runs back over itself
 * on its way, which fills its gaps in, so it is stroked straight.
 */
export function dashedStroke(geo: EdgeGeometry, startInset: number, endInset: number, dash: readonly number[]): { path: string; dash: number[] } {
  const [on = 0, off = 0] = dash;
  const whole = { path: strokePath(geo, startInset, endInset), dash: [...dash] };
  if (!on) return whole;
  const from = geo.at(0);
  const to = geo.at(1);
  const chord = Math.hypot(to.x - from.x, to.y - from.y);
  const run = approxLength(geo);
  if (!(chord > 0) || Math.min(chord, run) - startInset - endInset >= on * 2 + off) return whole;
  const ux = (to.x - from.x) / chord;
  const uy = (to.y - from.y) / chord;
  const straight = Array.from({ length: 9 }, (_, i) => geo.at(i / 8)).every((p) => Math.abs((p.x - from.x) * uy - (p.y - from.y) * ux) < 0.5);
  const length = (straight ? chord : run) - startInset - endInset;
  if (length <= 0 || length >= on * 2 + off) return whole;
  const third = Math.round((length * 10) / 3) / 10;
  const num = (value: number) => Math.round(value * 1000) / 1000;
  const put = (along: number) => `${num(from.x + ux * along)} ${num(from.y + uy * along)}`;
  return { path: straight ? `M ${put(startInset)} L ${put(chord - endInset)}` : whole.path, dash: [third, third] };
}

/**
 * The `t` at a distance along the drawn line from its start. A curve between
 * two boxes hurries through its middle, so its `t` is no measure of length.
 */
function tAlong(geo: EdgeGeometry, distance: number, samples = 32): number {
  let walked = 0;
  let prev = geo.at(0);
  for (let i = 1; i <= samples; i++) {
    const next = geo.at(i / samples);
    const step = Math.hypot(next.x - prev.x, next.y - prev.y);
    if (walked + step >= distance) return (i - 1 + (step > 0 ? (distance - walked) / step : 0)) / samples;
    walked += step;
    prev = next;
  }
  return 1;
}

/**
 * The `t` a fixed distance in from one end — where an end label (cardinality)
 * sits, so it stays the same distance from its box whether the edge is 60px or
 * 600px long. Clamped to the middle third at worst, so the two ends of a very
 * short edge cannot swap places or collide with the centre label.
 */
export function tAtDistance(geo: EdgeGeometry, distance: number, fromEnd = false): number {
  const length = approxLength(geo);
  const out = fromEnd ? geo.out?.end : geo.out?.start;
  if (out) {
    // From where it comes out of its group: under what it passed behind, nobody would see it.
    const seen = fromEnd ? out.t : 1 - out.t;
    const fraction = Math.min(0.33, distance / Math.max(1, length - Math.hypot(out.x - geo.at(fromEnd ? 1 : 0).x, out.y - geo.at(fromEnd ? 1 : 0).y)));
    return fromEnd ? out.t - fraction * seen : out.t + fraction * seen;
  }
  if (!(length > 0)) return fromEnd ? 0.85 : 0.15;
  const inward = Math.min(0.33 * length, distance);
  return tAlong(geo, fromEnd ? length - inward : inward);
}

/**
 * Direction of travel at the source attachment, for a start arrowhead
 * (`direction: "both"`). Works for any geometry — it only samples `at`.
 */
export function startAngle(geo: EdgeGeometry): number {
  const a = geo.at(0);
  const b = geo.at(0.04);
  // Reversed: the start arrowhead points AWAY from the path, back into source.
  return Math.atan2(a.y - b.y, a.x - b.x);
}

/**
 * Find the t along the curve nearest a point — used when dragging an edge
 * label. Coarse sampling then a local refinement; plenty accurate for a
 * pointer and far cheaper than solving the cubic.
 */
export function nearestTOnCurve(
  geo: EdgeGeometry,
  point: { x: number; y: number },
  samples = 24,
): number {
  let bestT = 0.5;
  let bestDist = Infinity;
  for (let i = 0; i <= samples; i++) {
    const t = 0.15 + (0.7 * i) / samples;
    const q = geo.at(t);
    const d = (q.x - point.x) ** 2 + (q.y - point.y) ** 2;
    if (d < bestDist) {
      bestDist = d;
      bestT = t;
    }
  }
  // Refine within one sample step for a smoother drag.
  const step = 0.7 / samples;
  for (let i = -4; i <= 4; i++) {
    const t = Math.min(0.85, Math.max(0.15, bestT + (step * i) / 4));
    const q = geo.at(t);
    const d = (q.x - point.x) ** 2 + (q.y - point.y) ** 2;
    if (d < bestDist) {
      bestDist = d;
      bestT = t;
    }
  }
  return bestT;
}
