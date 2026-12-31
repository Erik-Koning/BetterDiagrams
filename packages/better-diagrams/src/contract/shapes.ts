/**
 * shapes.ts — how far each node silhouette eats into its box.
 *
 * The outlines themselves are SVG paths drawn by `react/shapes.ts`. What lives
 * here is the part validation needs as well: the room each shape leaves for
 * text. A wrapped card's height is measured inside that room
 * (`wrappedNodeHeight`), so validation, the canvas and the exporters must all
 * read the same numbers — and the contract may not import from `react/`.
 */

import { approxTextWidth, wrapText } from "./text";

/**
 * Every node silhouette: shape conveys the element's nature at a glance.
 * C4's first, then a flow chart's and a process model's:
 *
 *   rounded        — a state: a box with well-rounded corners
 *   document       — a document: a box with a wavy foot
 *   subroutine     — a step that is a process of its own: a box with doubled sides
 *   circle         — where a flow starts: a ring
 *   circle-bold    — where it ends: a heavy ring round a dot
 *   circle-double  — something that happens on the way: two rings
 *   diamond-cross / -plus / -ring — a gateway: one path, every path, any of them
 *   circle-heavy   — a process model's end: a heavy ring, empty, or round an icon
 *   diamond-event / -star — a gateway: whichever happens first, a rule of its own
 *   heavy          — a step defined elsewhere and called: a box with a heavy border
 *   bracket        — a remark: words beside a bracket, and no box
 *   dot            — a solid ring: a junction that waits for every line into it
 *   square         — a small box on a bigger one's edge: a port
 *
 * and the ones the methods of methods.ts draw with:
 *
 *   ellipse        — a use case, a data flow's process: an oval with its name inside
 *   store          — a data flow's store: a box whose top and bottom are ruled
 *   folder         — a package: a box with a tab
 *   cube           — a node something is deployed to: a box with a depth
 *   octagon        — a box with its corners cut off
 *   note           — a sheet with one corner folded over
 *   gate-and / -or — a fault tree's gates
 *
 * The circles, the marked diamonds and the gates are GLYPHS (`isGlyphShape`):
 * small, with the node's name under them instead of inside.
 */
export const NODE_SHAPES = [
  "card",
  "person",
  "cylinder",
  "pipe",
  "diamond",
  "parallelogram",
  "rounded",
  "document",
  "subroutine",
  "circle",
  "circle-bold",
  "circle-double",
  "diamond-cross",
  "diamond-plus",
  "diamond-ring",
  "circle-heavy",
  "diamond-event",
  "diamond-star",
  "heavy",
  "bracket",
  "dot",
  "square",
  "ellipse",
  "store",
  "folder",
  "cube",
  "octagon",
  "note",
  "gate-and",
  "gate-or",
  // Not an outline at all: the node's icon, standing on its own.
  "icon",
] as const;
/** Node silhouette — what a kind draws as (`NodeKindDef.shape`); `card` is the plain box. */
export type NodeShape = (typeof NODE_SHAPES)[number];

/** A diamond, marked or not: a line meets it at one of its four points. */
export function isDiamondShape(shape: NodeShape | undefined): boolean {
  return shape === "diamond" || shape === "diamond-cross" || shape === "diamond-plus" || shape === "diamond-ring" || shape === "diamond-event" || shape === "diamond-star";
}

/** A ring of any weight. */
export function isCircleShape(shape: NodeShape | undefined): boolean {
  return shape === "circle" || shape === "circle-bold" || shape === "circle-double" || shape === "circle-heavy" || shape === "dot";
}

/** A fault tree's gate. */
export function isGateShape(shape: NodeShape | undefined): boolean {
  return shape === "gate-and" || shape === "gate-or";
}

/**
 * A shape a line meets only at the middle of a side: a diamond's four points,
 * a circle's four quarters, a gate's one output and one input. Two lines onto one side share that point; spread
 * along the side, as on a box, they would end in thin air.
 */
export function isPointedShape(shape: NodeShape | undefined): boolean {
  return isDiamondShape(shape) || isCircleShape(shape) || isGateShape(shape) || shape === "square";
}

/**
 * A glyph: a small mark with its name under it, the way a process model draws
 * an event or a gateway. The box is the mark; the name hangs below it
 * (`captionLines`) and is never made to fit inside.
 */
export function isGlyphShape(shape: NodeShape | undefined): boolean {
  return isCircleShape(shape) || isGateShape(shape) || (isDiamondShape(shape) && shape !== "diamond") || shape === "icon" || shape === "square";
}

/**
 * The glyph that is nothing but its icon: no ring, no card, the icon drawn
 * as large as the box and the name beside it. A person, a device, a
 * building — whatever is on the diagram without being a box of software.
 * Resizing the box scales the icon.
 */
export function isIconShape(shape: NodeShape | undefined): boolean {
  return shape === "icon";
}

/** How much of an icon-shaped node's box its icon fills. */
export const ICON_SHAPE_FILL = 0.92;

/** The widest a glyph's name runs under it before it wraps. */
export const CAPTION_WIDTH = 132;
/** Type size and line pitch of a glyph's name. */
export const CAPTION_FONT = 12;
export const CAPTION_PITCH = 15;
/** Gap between a glyph and the first line of its name. */
export const CAPTION_GAP = 5;
/** Gap between a glyph and a name stood beside it (`captionSide` right or left). The stylesheet's is the same. */
export const CAPTION_SIDE_GAP = 7;
/** The most lines of a name shown under a glyph. */
export const CAPTION_MAX_LINES = 3;

/** A glyph's name as it is drawn under it: wrapped, a few lines at most. */
export function captionLines(label: string): string[] {
  const text = label.trim();
  return text ? wrapText(text, CAPTION_FONT, "sans", CAPTION_WIDTH, CAPTION_MAX_LINES) : [];
}

/**
 * The room a glyph's name takes under it, and how wide it runs: what a
 * layout has to keep clear below the box, the way it does a task's tabs.
 * Nothing for a glyph with no name (a state machine's start and end).
 */
export function captionSize(label: string): { w: number; h: number } {
  const lines = captionLines(label);
  if (!lines.length) return { w: 0, h: 0 };
  return {
    w: lines.reduce((m, l) => Math.max(m, approxTextWidth(l, CAPTION_FONT, "sans")), 0),
    h: CAPTION_GAP + lines.length * CAPTION_PITCH,
  };
}

/** How far a document's wavy foot rises and falls about its bottom edge. */
export function documentWave(h: number): number {
  return Math.min(9, h * 0.12);
}

/** How far in from each side a subroutine's second line stands. */
export const SUBROUTINE_BAR = 9;

/** The corner of a rounded box: a state's. */
export function roundedRadius(w: number, h: number): number {
  return Math.min(18, h / 2, w / 2);
}

/** A folder's tab: how far it rises above the box, and how wide it is. */
export function folderTab(w: number, h: number): { w: number; h: number } {
  return { w: Math.min(72, w * 0.42), h: Math.min(12, h * 0.16) };
}

/** How far a cube's back stands up and to the right of its front. */
export function cubeDepth(w: number, h: number): number {
  return Math.min(12, h * 0.16, w * 0.1);
}

/** How much of each corner an octagon is without. */
export function octagonCut(w: number, h: number): number {
  return Math.min(16, h * 0.24, w * 0.12);
}

/** The folded corner of a note. */
export function noteFold(w: number, h: number): number {
  return Math.min(14, h * 0.2, w * 0.12);
}

/** How far an OR gate's foot is hollowed out. */
export function gateHollow(h: number): number {
  return h * 0.2;
}

/** Room a shape's outline takes from its box, on top of the card's own padding. */
export interface ShapeInsets {
  /** Extra top inset the node content needs to clear the shape. */
  top: number;
  /**
   * Extra bottom inset, for a shape that narrows at the foot as well as the
   * head. Centred text sits midway between the two insets, so a shape that
   * set only `top` would centre its label below its middle.
   */
  bottom: number;
  /** Extra horizontal inset, each side (a pipe's rounded ends eat into the box). */
  inline: number;
}

/** The actor's head, sized against both axes so squat or narrow nodes stay plausible. */
export function personHeadRadius(w: number, h: number): number {
  return Math.min(13, h * 0.24, w * 0.16);
}

/** A cylinder's lid: the half-height of its elliptical top. */
export function cylinderLidRadius(h: number): number {
  return Math.min(9, h * 0.14);
}

/**
 * A pipe's rounded ends: a half-circle on a box of an ordinary height. Held
 * to 40px, so a pipe grown tall for its text keeps straight sides rather than
 * becoming a capsule whose ends eat ever more of the text's width — and to
 * half the width, so the ends never pass each other.
 */
export function pipeEndRadius(w: number, h: number): number {
  return Math.min(h / 2, w / 2, 40);
}

/** How far a parallelogram's top edge is pushed right of its bottom one. */
export function parallelogramSkew(w: number): number {
  return Math.min(18, w * 0.16);
}

/**
 * The insets for a silhouette drawn at `w` × `h` — the outline's own size,
 * which the renderers draw 0.75px inside the node's box so the stroke stays
 * on it. Anything that is not a known shape is a card, with none.
 */
export function shapeInsets(shape: NodeShape, w: number, h: number): ShapeInsets {
  switch (shape) {
    case "person":
      return { top: personHeadRadius(w, h) * 1.1, bottom: 0, inline: 0 };
    case "cylinder":
      return { top: cylinderLidRadius(h) * 1.6, bottom: 0, inline: 0 };
    case "pipe":
      return { top: 0, bottom: 0, inline: pipeEndRadius(w, h) * 0.55 };
    case "diamond":
      // The corners are gone: keep the text in the middle band — inset the
      // same at the foot as at the head, or a centred label sits low.
      return { top: h * 0.16, bottom: h * 0.16, inline: w * 0.18 };
    case "parallelogram":
      return { top: 0, bottom: 0, inline: parallelogramSkew(w) * 0.7 };
    case "diamond-cross":
    case "diamond-plus":
    case "diamond-ring":
    case "diamond-event":
    case "diamond-star":
      return { top: h * 0.16, bottom: h * 0.16, inline: w * 0.18 };
    case "document":
      // The wave dips into the box on one side of its foot.
      return { top: 0, bottom: documentWave(h) * 1.4, inline: 0 };
    case "subroutine":
      return { top: 0, bottom: 0, inline: SUBROUTINE_BAR - 2 };
    case "rounded":
      return { top: 0, bottom: 0, inline: roundedRadius(w, h) * 0.25 };
    case "ellipse":
      // The box an ellipse holds, less the card's own padding, which already
      // keeps text off the outline at the middle of each side.
      return { top: h * 0.12, bottom: h * 0.12, inline: w * 0.1 };
    case "folder":
      return { top: folderTab(w, h).h, bottom: 0, inline: 0 };
    case "cube": {
      const d = cubeDepth(w, h);
      return { top: d, bottom: 0, inline: d * 0.8 };
    }
    case "octagon":
      return { top: 0, bottom: 0, inline: octagonCut(w, h) * 0.4 };
    case "note":
      return { top: 0, bottom: 0, inline: noteFold(w, h) * 0.3 };
    default:
      return { top: 0, bottom: 0, inline: 0 };
  }
}

// ─── Swimlanes ───────────────────────────────────────────────────────────────

/**
 * The band a swimlane's name runs along, in px: down the left end of a lane
 * that runs across the page, along the top of one that runs down it. The
 * canvas and the exports draw it, a layout starts the lane's steps past it,
 * and a line is routed clear of it.
 */
export const LANE_BAND = 30;

/**
 * Which way a lane runs, from its own box: across the page (a row, its name
 * read up the left end) when it is at least as wide as it is tall, down it (a
 * column, its name along the top) otherwise. From the box and not from a
 * setting, so a lane dragged from long to tall turns its name with it, and a
 * layout that sets lanes side by side has said so by sizing them.
 */
export function laneRuns(box: { w: number; h: number }): "across" | "down" {
  return box.w >= box.h ? "across" : "down";
}

/** The band's own box, inside the lane's. */
export function laneBandRect(box: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } {
  return laneRuns(box) === "across"
    ? { x: box.x, y: box.y, w: Math.min(LANE_BAND, box.w), h: box.h }
    : { x: box.x, y: box.y, w: box.w, h: Math.min(LANE_BAND, box.h) };
}
