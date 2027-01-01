/**
 * lineage-lines.ts — column lineage as a picture draws it: a line from the row
 * a value comes from to the row it is written to, over everything else, in
 * dashes of its own. Lineage is not a relationship, so these are never edges.
 *
 * One curve for the canvas, the exports and the exported page, so a trace
 * looks the same wherever it is read.
 */
import type { FieldRef } from "./fields";
import type { LineageLink } from "./lineage-links";
import type { StyleLegendEntry } from "./style-rules";

export const LINEAGE_DISPLAYS = ["show", "hide"] as const;
export type LineageDisplay = (typeof LINEAGE_DISPLAYS)[number];

export const LINEAGE_COLOR = "#8b5cf6";
export const LINEAGE_DASH = [6, 4] as const;
export const LINEAGE_WIDTH = 1.75;

/** Past this many lines a picture is a scribble: the first are drawn, and the trace of one column says the rest. */
export const MAX_LINEAGE_DRAWN = 400;

/** Where a column sits: its row's height, and its card's left edge and width. */
export interface LineagePoint {
  x: number;
  y: number;
  w: number;
}

export interface LineageCurve {
  /** From row to row, to the arrow's point. */
  d: string;
  /** The same stopped inside the arrow, for a picture that draws the head itself. */
  stroke: string;
  tip: { x: number; y: number };
  /** The way it runs in, in radians. */
  angle: number;
  /** How far left and right it reaches. */
  minX: number;
  maxX: number;
}

/** How far inside its arrow a line stops. */
const HEAD = 7;

/** How far out a line goes round when its two cards stand one over the other. */
const ROUND = 44;

/**
 * The curve between two rows. It leaves by the side facing the other card and
 * arrives at the side facing back; between cards that stand one over the other
 * it goes round by the right, since across it would run through both.
 */
export function lineageCurve(a: LineagePoint, b: LineagePoint): LineageCurve {
  const stacked = a.x < b.x + b.w && b.x < a.x + a.w;
  const right = b.x + b.w / 2 >= a.x + a.w / 2;
  const x1 = stacked || right ? a.x + a.w : a.x;
  const x2 = stacked || !right ? b.x + b.w : b.x;
  const out = stacked ? Math.max(x1, x2) + ROUND : 0;
  const bend = Math.max(40, Math.abs(x2 - x1) / 2) * (right ? 1 : -1);
  const c1 = stacked ? out : x1 + bend;
  const c2 = stacked ? out : x2 - bend;
  const to = (x: number) => `M ${x1} ${a.y} C ${c1} ${a.y}, ${c2} ${b.y}, ${x} ${b.y}`;
  return {
    d: to(x2),
    stroke: to(x2 + (c2 > x2 ? HEAD : -HEAD)),
    tip: { x: x2, y: b.y },
    angle: c2 > x2 ? Math.PI : 0,
    minX: Math.min(x1, x2),
    // A curve comes three quarters of the way to where its two handles are.
    maxX: stacked ? Math.max(x1, x2) + ROUND * 0.75 : Math.max(x1, x2),
  };
}

/** What a document's pictures draw of its lineage: all of it when it says so, else nothing. */
export function drawnLineage(doc: { settings?: { lineage?: string }; lineage?: readonly LineageLink[] }): readonly LineageLink[] {
  return doc.settings?.lineage === "show" ? (doc.lineage ?? []) : [];
}

/** The legend's row for them, which picking keeps bright. */
export const LINEAGE_ROW = "lineage:lines";

export const lineageLegend = (count: number): StyleLegendEntry[] =>
  count
    ? [{ id: LINEAGE_ROW, label: "Column lineage", description: "Which column's values a column is made from", target: "edge", count, swatch: { border: LINEAGE_COLOR, borderStyle: "dashed" } }]
    : [];

/** The tables a list of links runs between. */
export const lineageTables = (links: ReadonlyArray<{ from: FieldRef; to: FieldRef }>): Set<string> => new Set(links.flatMap((l) => [l.from.nodeId, l.to.nodeId]));
