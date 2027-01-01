/**
 * presets.ts — which of PowerPoint's own shapes each node draws as, and where
 * that shape lets a connector attach.
 *
 * A node is exported as a PRESET (`a:prstGeom`), not as a trace of its
 * outline: a preset is what PowerPoint's Format pane, its "Change Shape" and
 * its connectors understand. A connector names the shape it is glued to and
 * one of the preset's connection sites by INDEX (`a:stCxn idx`), and each
 * preset numbers its sites in its own order — a rectangle's run top, left,
 * bottom, right; an ellipse has eight going round from the top; a can puts
 * its lid's front edge first. The tables below are those orders, as
 * presetShapeDefinitions.xml (ECMA-376 Part 1) gives them, with each site's
 * position as a fraction of the shape's box so the nearest one can be picked.
 */
import type { NodeShape } from "../contract/shapes";
import { cubeDepth, cylinderLidRadius, pipeEndRadius, roundedRadius } from "../contract/shapes";
import type { Primitive } from "./path";

export interface Preset {
  /** `prst` — the preset geometry's name. */
  prst: string;
  /** Adjust values, in the preset's own units (`<a:gd name fmla="val …">`). */
  adj?: Record<string, number>;
  /**
   * Draw the picture's own outline (`a:custGeom`) with a connection site at
   * the middle of each side: for a shape PowerPoint has no preset of, or only
   * one a connector can't meet where the picture's line does. `prst` is then
   * the box it is laid out as.
   */
  outline?: boolean;
}

/** A connection site: its position as fractions of the box (0..1 across, 0..1 down). */
export type Site = readonly [number, number];

const TLBR: Site[] = [
  [0.5, 0],
  [0, 0.5],
  [0.5, 1],
  [1, 0.5],
];

/** cos 45° — where an ellipse's diagonal sites sit (`cos wd2 2700000`). */
const D = 0.5 - 0.5 * Math.SQRT1_2;
const ELLIPSE: Site[] = [
  [0.5, 0],
  [D, D],
  [0, 0.5],
  [D, 1 - D],
  [0.5, 1],
  [1 - D, 1 - D],
  [1, 0.5],
  [1 - D, D],
];

/** Each preset's connection sites, in its own index order. */
export function presetSites(prst: string, w: number, h: number, adj?: Record<string, number>): Site[] {
  switch (prst) {
    case "ellipse":
    case "flowChartConnector":
      return ELLIPSE;
    case "can": {
      // Site 0 is the lid's front edge (hc, y2), then the very top.
      const ss = Math.min(w, h);
      const y2 = h > 0 ? (2 * ss * (adj?.adj ?? 25000)) / 200000 / h : 0;
      return [[0.5, y2], [0.5, 0], [0, 0.5], [0.5, 1], [1, 0.5]];
    }
    case "flowChartInputOutput":
      // Two on the top edge, the skewed left side, two on the bottom, the right.
      return [[0.6, 0], [0.5, 0], [0.1, 0.5], [0.4, 1], [0.5, 1], [0.9, 0.5]];
    case "flowChartMagneticDrum":
      // The drum's end-face seam (x2, vc) comes before its right edge.
      return [[0.5, 0], [0, 0.5], [0.5, 1], [2 / 3, 0.5], [1, 0.5]];
    case "flowChartDocument":
      return [[0.5, 0], [0, 0.5], [0.5, 20172 / 21600], [1, 0.5]];
    case "cube": {
      // The top's back edge, the front's top edge, then left, bottom, the front's right, the right.
      const d = ((adj?.adj ?? 25000) / 100000) * Math.min(w, h);
      const x = w > 0 ? d / w : 0;
      const y = h > 0 ? d / h : 0;
      return [[(1 + x) / 2, 0], [(1 - x) / 2, y], [0, (1 + y) / 2], [(1 - x) / 2, 1], [1 - x, (1 + y) / 2], [1, (1 - y) / 2]];
    }
    default:
      // rect, roundRect, diamond, flowChartProcess / AlternateProcess /
      // Decision / Terminator / PredefinedProcess: top, left, bottom, right.
      return TLBR;
  }
}

/**
 * A preset's text rectangle, as insets from its box (in the box's own
 * units). A text body's `lIns`/`tIns`/… are measured from THIS, not from the
 * box: a can's text starts under its lid, a diamond's in its middle half, a
 * rounded rectangle's a little in from each corner. So an inset meant from
 * the box has these taken off it first, or every card's words sit low and
 * narrow by exactly this much. The guides are presetShapeDefinitions.xml's.
 */
export function presetTextRect(preset: Preset, w: number, h: number): { l: number; t: number; r: number; b: number } {
  const ss = Math.min(w, h);
  const pin = (lo: number, v: number, hi: number) => Math.min(hi, Math.max(lo, v));
  switch (preset.prst) {
    case "roundRect": {
      // il = x1 · (1 − cos 45°), x1 = ss · adj / 100000.
      const il = ((ss * pin(0, preset.adj?.adj ?? 16667, 50000)) / 100000) * 0.29289;
      return { l: il, t: il, r: il, b: il };
    }
    case "flowChartAlternateProcess": {
      const il = (ss / 6) * 0.29289;
      return { l: il, t: il, r: il, b: il };
    }
    case "ellipse":
    case "flowChartConnector":
      return { l: w * D, t: h * D, r: w * D, b: h * D };
    case "diamond":
    case "flowChartDecision":
      return { l: w / 4, t: h / 4, r: w / 4, b: h / 4 };
    case "can": {
      const maxAdj = ss > 0 ? (50000 * h) / ss : 0;
      const y1 = (ss * pin(0, preset.adj?.adj ?? 25000, maxAdj)) / 200000;
      return { l: 0, t: 2 * y1, r: 0, b: y1 };
    }
    case "flowChartTerminator":
      return { l: (w * 1018) / 21600, t: (h * 3163) / 21600, r: (w * 1018) / 21600, b: (h * 3163) / 21600 };
    case "flowChartInputOutput":
      return { l: w / 5, t: 0, r: w / 5, b: 0 };
    case "flowChartDocument":
      return { l: 0, t: 0, r: 0, b: h * (1 - 17322 / 21600) };
    case "flowChartPredefinedProcess":
      return { l: w / 8, t: 0, r: w / 8, b: 0 };
    case "cube": {
      const d = (ss * pin(0, preset.adj?.adj ?? 25000, 100000)) / 100000;
      return { l: 0, t: d, r: d, b: 0 };
    }
    default:
      return { l: 0, t: 0, r: 0, b: 0 };
  }
}

/** The index of the site nearest a point given as fractions of the box. */
export function nearestSite(sites: readonly Site[], fx: number, fy: number, aspect: number): number {
  let best = 0;
  let bestD = Infinity;
  sites.forEach(([sx, sy], i) => {
    // Measured in the box's own proportions, so a wide card's side site is
    // not out-voted by a top site that is nearer only in fractions.
    const d = ((sx - fx) * aspect) ** 2 + (sy - fy) ** 2;
    if (d < bestD - 1e-12) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** roundRect's corner: adj is the radius over the shorter side, ×100000 (its `x1` guide), at most 50000. */
export function roundRectAdj(radius: number, w: number, h: number): number {
  const ss = Math.min(w, h);
  return ss > 0 ? Math.round(Math.min(50000, (Math.max(0, radius) / ss) * 100000)) : 0;
}

/**
 * The preset a node draws as, from its kind's silhouette — and for the plain
 * card, from its kind, so a flow chart's step is PowerPoint's process box.
 * `radius` is the card corner the picture rounds this mode's cards to.
 */
export function nodePreset(kind: string, shape: NodeShape | undefined, w: number, h: number, radius: number): Preset {
  switch (shape) {
    case "cylinder":
      // `can`'s lid half-height is ss·adj/200000; the silhouette's is cylinderLidRadius.
      return { prst: "can", adj: { adj: Math.round((cylinderLidRadius(h) / Math.max(1, Math.min(w, h))) * 200000) } };
    case "pipe":
      // A stadium: a flow chart's start/end is PowerPoint's terminator; a
      // queue keeps the screen's capsule, a rounded rectangle whose corner is
      // the pipe's end radius.
      return kind === "terminator"
        ? { prst: "flowChartTerminator" }
        : { prst: "roundRect", adj: { adj: roundRectAdj(pipeEndRadius(w, h), w, h) } };
    case "diamond":
      return kind === "decision" ? { prst: "flowChartDecision" } : { prst: "diamond" };
    case "diamond-cross":
    case "diamond-plus":
    case "diamond-ring":
    case "diamond-event":
    case "diamond-star":
      return { prst: "diamond" };
    case "parallelogram":
      return { prst: "flowChartInputOutput" };
    case "rounded":
      return { prst: "roundRect", adj: { adj: roundRectAdj(roundedRadius(w, h), w, h) } };
    case "document":
      return { prst: "flowChartDocument" };
    case "subroutine":
      return { prst: "flowChartPredefinedProcess" };
    case "circle":
    case "circle-bold":
    case "circle-double":
    case "circle-heavy":
    case "dot":
    case "ellipse":
      return { prst: "ellipse" };
    case "heavy":
      return { prst: "roundRect", adj: { adj: roundRectAdj(radius, w, h) } };
    case "store":
    case "bracket":
    case "square":
      return { prst: "rect" };
    case "cube":
      return { prst: "cube", adj: { adj: Math.round((cubeDepth(w, h) / Math.max(1, Math.min(w, h))) * 100000) } };
    case "folder":
    case "octagon":
    case "note":
    case "gate-and":
    case "gate-or":
      return { prst: "rect", outline: true };
    case "icon":
      // The icon IS the mark; the box under it is an invisible rectangle a
      // connector can still be glued to.
      return { prst: "rect" };
    default:
      // A flow chart's step is PowerPoint's process box; every other card a
      // rounded rectangle at this mode's corner.
      return kind === "process"
        ? { prst: "flowChartProcess" }
        : { prst: "roundRect", adj: { adj: roundRectAdj(radius, w, h) } };
  }
}

/**
 * The preset for one of the picture's primitives (`primitiveOf`), or null
 * when its corners are a mix no preset rounds. A chip on a frame's corner
 * rounds its top-left and bottom-right (`round2DiagRect`); an assignee tab
 * its foot (`round2SameRect`, which rounds its top pair, turned over).
 */
export function primitivePreset(p: Primitive): (Preset & { flipH?: boolean; flipV?: boolean }) | null {
  if (p.kind === "line") return { prst: "line" };
  if (p.kind === "ellipse") return { prst: "ellipse" };
  const { w, h, tl, tr, br, bl } = p;
  const a = (r: number) => roundRectAdj(r, w, h);
  const same = (m: number, n: number) => Math.abs(m - n) < 0.01;
  if (same(tl, tr) && same(tr, br) && same(br, bl)) return tl > 0.01 ? { prst: "roundRect", adj: { adj: a(tl) } } : { prst: "rect" };
  if (same(tl, br) && same(tr, bl)) return { prst: "round2DiagRect", adj: { adj1: a(tl), adj2: a(tr) } };
  if (same(tl, tr) && same(bl, br)) {
    return bl > tl
      ? { prst: "round2SameRect", adj: { adj1: a(bl), adj2: a(tl) }, flipV: true }
      : { prst: "round2SameRect", adj: { adj1: a(tl), adj2: a(bl) } };
  }
  return null;
}

/** `<a:prstGeom>` with its adjust values. */
export function prstGeomXml(preset: Preset): string {
  const gd = Object.entries(preset.adj ?? {})
    .map(([name, value]) => `<a:gd name="${name}" fmla="val ${Math.round(value)}"/>`)
    .join("");
  return `<a:prstGeom prst="${preset.prst}"><a:avLst>${gd}</a:avLst></a:prstGeom>`;
}
