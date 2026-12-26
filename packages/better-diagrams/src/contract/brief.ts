/**
 * brief.ts — a box drawn as its icon and its name, with no box round them.
 *
 * What stands round the frame of a level need not be drawn as large as what is
 * in it: in the Focus and Summary views of a boundary map (see
 * boundary-views.ts) a neighbour is an icon, its name and, if there is
 * something to say, one line under that. How big that is and where its parts
 * go is worked out here, once, for the canvas and every picture.
 */
import { approxTextWidth, ellipsise, titleWidthBound, wrapText } from "./text";

/** How a node is drawn when it is drawn briefly. A view's say, never a document's: nothing here is saved. */
export interface NodeBrief {
  /** Where the icon stands from the words. The end of a line meets the box on the icon's side of it. */
  icon: "left" | "right" | "top";
  /** One line under the name: what the line to it would have said. */
  note?: string;
  /** As wide as this, the name cut to fit: a row in a list. Absent, as wide as the words want. */
  w?: number;
}

/** The icon's tile. */
export const BRIEF_ICON = 26;
export const BRIEF_NAME_SIZE = 13;
export const BRIEF_NOTE_SIZE = 11;
const PAD = 3;
const GAP = 8;
const NAME_LINE = 16;
const NOTE_LINE = 14;
const TOP_GAP = 3;
/** Past this a name wraps, once, and a note is cut. */
const WIDEST = { beside: 196, under: 132 };

export interface BriefText {
  /** The name, a line at a time. */
  lines: string[];
  note?: string;
  w: number;
  h: number;
}

/** The words of a brief node as they are set, and how big the whole of it is. */
export function briefText(label: string, brief: NodeBrief): BriefText {
  const under = brief.icon === "top";
  const widest = brief.w !== undefined ? Math.max(24, brief.w - PAD * 2 - BRIEF_ICON - GAP) : under ? WIDEST.under : WIDEST.beside;
  const name = label.trim();
  const lines = brief.w !== undefined ? (name ? [cut(name, BRIEF_NAME_SIZE, widest)] : []) : wrapText(name, BRIEF_NAME_SIZE, "sans", widest, 2, true);
  const note = brief.note?.trim() ? cut(brief.note.trim(), BRIEF_NOTE_SIZE, widest) : undefined;
  const wide = Math.max(0, ...lines.map((line) => titleWidthBound(line, BRIEF_NAME_SIZE)), note ? titleWidthBound(note, BRIEF_NOTE_SIZE) : 0);
  const tall = lines.length * NAME_LINE + (note ? NOTE_LINE : 0);
  return {
    lines,
    ...(note ? { note } : {}),
    w: brief.w ?? (under ? PAD * 2 + Math.max(BRIEF_ICON, wide) : PAD * 2 + BRIEF_ICON + (wide ? GAP + wide : 0)),
    h: under ? PAD * 2 + BRIEF_ICON + (tall ? TOP_GAP + tall : 0) : PAD * 2 + Math.max(BRIEF_ICON, tall),
  };
}

export interface BriefParts {
  /** The icon's tile, its corner. */
  icon: { x: number; y: number };
  x: number;
  anchor: "start" | "middle" | "end";
  lines: Array<{ text: string; y: number }>;
  note?: { text: string; y: number };
}

/** Where the parts of a brief node go in the box it was given. */
export function briefParts(label: string, brief: NodeBrief, box: { x: number; y: number; width: number; height: number }): BriefParts {
  const { lines, note } = briefText(label, brief);
  const tall = lines.length * NAME_LINE + (note ? NOTE_LINE : 0);
  const under = brief.icon === "top";
  const top = under ? box.y + PAD + BRIEF_ICON + TOP_GAP : box.y + (box.height - tall) / 2;
  const icon = under
    ? { x: box.x + (box.width - BRIEF_ICON) / 2, y: box.y + PAD }
    : { x: brief.icon === "left" ? box.x + PAD : box.x + box.width - PAD - BRIEF_ICON, y: box.y + (box.height - BRIEF_ICON) / 2 };
  return {
    icon,
    x: under ? box.x + box.width / 2 : brief.icon === "left" ? icon.x + BRIEF_ICON + GAP : icon.x - GAP,
    anchor: under ? "middle" : brief.icon === "left" ? "start" : "end",
    // A line's baseline is where text centred in its height draws from.
    lines: lines.map((text, i) => ({ text, y: top + i * NAME_LINE + NAME_LINE / 2 + BRIEF_NAME_SIZE * 0.35 })),
    ...(note ? { note: { text: note, y: top + lines.length * NAME_LINE + NOTE_LINE / 2 + BRIEF_NOTE_SIZE * 0.35 } } : {}),
  };
}

/** Text cut to a width, by the wider of how it measures and how it draws. */
function cut(text: string, size: number, widest: number): string {
  if (approxTextWidth(text, size, "sans") <= widest && titleWidthBound(text, size) <= widest + 8) return text;
  let kept = ellipsise(text, size, "sans", widest);
  while (kept.length > 2 && titleWidthBound(kept, size) > widest + 8) kept = `${kept.replace(/…$/, "").slice(0, -1).trimEnd()}…`;
  return kept;
}
