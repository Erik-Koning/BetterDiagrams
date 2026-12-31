/**
 * line-ends.ts — what a line wears where it meets a box, and how much room
 * that takes.
 *
 * An end can carry an arrowhead, a crow's foot, a cardinality, and a badge: a
 * small shape with a word in it ("S", "CF", "ACL"), as a context map marks who
 * supplies and who conforms. The badge stands against the box, upright however
 * the line arrives, and whatever else the end draws comes behind it.
 *
 * A line's words can stand at one of its ends too (`labelAlign`). Both take
 * room along the side of the box they share with other lines, so the same
 * measures place them and space the lines (`endRoom`): the canvas, the
 * exporters, the linter and every arrangement read them from here.
 */
import {
  endGlyphInset,
  endGlyphSpan,
  endLabelInset,
  endNotation,
  startAngle,
  tAtDistance,
  type CardinalityMarker,
  type EdgeAnchorSpec,
  type EdgeGeometry,
  type EdgeHeadSpec,
  type NotationSpec,
} from "./geometry";
import { approxTextWidth, wrapText, type TextFont } from "./text";
import { dependencyText } from "./tasks";

type Side = EdgeAnchorSpec["side"];
type Pt = { x: number; y: number };

// ─── The vocabulary ──────────────────────────────────────────────────────────

/** The shapes a badge at a line's end is drawn in. */
export const END_BADGE_SHAPES = ["squircle", "circle", "oval", "square", "rectangle", "triangle"] as const;
export type EndBadgeShape = (typeof END_BADGE_SHAPES)[number];

/** Whether a badge is an outline on the page's own colour, or filled with the line's. */
export const END_BADGE_FILLS = ["outline", "solid"] as const;
export type EndBadgeFill = (typeof END_BADGE_FILLS)[number];

/** The longest word a badge holds: it is a mark to look up, not a sentence. */
export const MAX_END_BADGE_TEXT = 24;

/** A shape at a line's end, with a word in it. */
export interface EndBadge {
  /** What it says: "S", "CF", "ACL". Absent draws the shape alone, small. */
  text?: string;
  /** Default "squircle", a box with soft corners as wide as its word. */
  shape?: EndBadgeShape;
  /** Default "outline". */
  fill?: EndBadgeFill;
}

export const END_BADGE_KEYS: readonly string[] = ["text", "shape", "fill"];

/** Which end of its line a label stands at. Absent, it rides the line at `labelT`. */
export const LABEL_ALIGNS = ["start", "end"] as const;
export type LabelAlign = (typeof LABEL_ALIGNS)[number];

/**
 * A badge as a document may hold it, or nothing. A bare word is one in the
 * default shape; one that says nothing and names no shape is no badge. The
 * defaults are never stored.
 */
export function validateEndBadge(raw: unknown): EndBadge | undefined {
  const given = typeof raw === "string" ? { text: raw } : raw;
  if (!given || typeof given !== "object" || Array.isArray(given)) return undefined;
  const { text: word, shape: outline, fill } = given as Record<string, unknown>;
  const said = typeof word === "string" || typeof word === "number" ? String(word).replace(/\s+/g, " ").trim() : "";
  // Cut by characters, never in half of one (an emoji is two code units).
  const text = [...said].slice(0, MAX_END_BADGE_TEXT).join("").trim();
  const shape = (END_BADGE_SHAPES as readonly unknown[]).includes(outline) ? (outline as EndBadgeShape) : undefined;
  if (!text && !shape) return undefined;
  return {
    ...(text ? { text } : {}),
    // A shape with no word in it has to be named, or there is nothing to draw.
    ...(shape && (shape !== "squircle" || !text) ? { shape } : {}),
    ...(fill === "solid" ? { fill } : {}),
  };
}

// ─── A badge, measured and placed ────────────────────────────────────────────

/** The size a badge's word is drawn in. */
export const END_BADGE_FONT = 10;
/** How much wider bold runs than the measure. */
const BOLD = 1.08;
/** Clear space between the badges of two lines side by side. */
const BADGE_GAP = 6;

/** How big a badge is. It grows to its word, whatever its shape. */
export function endBadgeSize(badge: EndBadge): { w: number; h: number } {
  const word = badge.text ? Math.ceil(approxTextWidth(badge.text, END_BADGE_FONT, "sans") * BOLD) : 0;
  switch (badge.shape ?? "squircle") {
    case "circle": {
      const d = word ? Math.max(22, word + 10) : 14;
      return { w: d, h: d };
    }
    case "oval":
      return word ? { w: Math.max(34, word + 18), h: 22 } : { w: 20, h: 12 };
    case "square": {
      const s = word ? Math.max(20, word + 10) : 12;
      return { w: s, h: s };
    }
    case "rectangle":
      return word ? { w: Math.max(30, word + 14), h: 20 } : { w: 18, h: 12 };
    case "triangle": {
      // The word sits near the foot, where the triangle is wide enough for it.
      const w = word ? Math.max(28, word + 22) : 14;
      return { w, h: Math.round(w * 0.87) };
    }
    default:
      return word ? { w: Math.max(22, word + 14), h: 22 } : { w: 14, h: 14 };
  }
}

/** A badge ready to draw. */
export interface PlacedBadge {
  /** Its outline, for an SVG path or a `Path2D`. */
  d: string;
  /** Whether it is filled with the line's colour, its word in the ink that reads on it. */
  solid: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Its word, centred on `x`; `y` is the baseline. */
  text?: { value: string; x: number; y: number; size: number };
}

/** A badge's outline in a box: drawn as a card's is, so PowerPoint knows it for a rounded rectangle of its own. */
export function endBadgePath(shape: EndBadgeShape | undefined, x: number, y: number, w: number, h: number): string {
  const right = x + w;
  const foot = y + h;
  switch (shape ?? "squircle") {
    case "circle":
    case "oval":
      return `M ${x} ${y + h / 2} A ${w / 2} ${h / 2} 0 1 1 ${right} ${y + h / 2} A ${w / 2} ${h / 2} 0 1 1 ${x} ${y + h / 2} Z`;
    case "square":
    case "rectangle":
      return `M ${x} ${y} H ${right} V ${foot} H ${x} V ${y} Z`;
    case "triangle":
      return `M ${x + w / 2} ${y} L ${right} ${foot} L ${x} ${foot} Z`;
    default: {
      const r = Math.min(7, h * 0.36);
      const turn = (toX: number, toY: number) => `A ${r} ${r} 0 0 1 ${toX} ${toY}`;
      return (
        `M ${x + r} ${y} H ${right - r} ${turn(right, y + r)} V ${foot - r} ${turn(right - r, foot)} ` +
        `H ${x + r} ${turn(x, foot - r)} V ${y + r} ${turn(x + r, y)} Z`
      );
    }
  }
}

/** Where the word stands in a badge: the baseline, down from its top. */
export function endBadgeBaseline(shape: EndBadgeShape | undefined, h: number): number {
  return shape === "triangle" ? h - 4.5 : h / 2 + END_BADGE_FONT * 0.36;
}

/** The side of the box a line meets, read off the way it is travelling when it gets there. */
function sideOfAngle(angleIntoBox: number): Side {
  const cos = Math.cos(angleIntoBox);
  const sin = Math.sin(angleIntoBox);
  if (Math.abs(cos) >= Math.abs(sin)) return cos > 0 ? "left" : "right";
  return sin > 0 ? "top" : "bottom";
}

/** The side of its box an end of a drawn line is on. */
export function sideOfEnd(geo: EdgeGeometry, which: "start" | "end"): Side {
  return geo.sides?.[which] ?? sideOfAngle(which === "start" ? startAngle(geo) : geo.angle);
}

/** Where what is said at an end of a line stands: against its box, or where the line comes out of its box's group. */
function standsAt(geo: EdgeGeometry, which: "start" | "end"): Pt {
  return geo.out?.[which] ?? (which === "start" ? geo.at(0) : geo.tip);
}

/** A badge standing against its box, where this end of the line meets it. */
export function placeEndBadge(badge: EndBadge, geo: EdgeGeometry, which: "start" | "end"): PlacedBadge {
  const { w, h } = endBadgeSize(badge);
  const at = standsAt(geo, which);
  const side = sideOfEnd(geo, which);
  const x = side === "left" ? at.x - w : side === "right" ? at.x : at.x - w / 2;
  const y = side === "top" ? at.y - h : side === "bottom" ? at.y : at.y - h / 2;
  return {
    d: endBadgePath(badge.shape, x, y, w, h),
    solid: badge.fill === "solid",
    x,
    y,
    w,
    h,
    ...(badge.text ? { text: { value: badge.text, x: x + w / 2, y: y + endBadgeBaseline(badge.shape, h), size: END_BADGE_FONT } } : {}),
  };
}

/** A small badge for a legend row: 14px tall, its left edge at `x`. */
export function endBadgeSwatch(badge: EndBadge, x: number, y: number): PlacedBadge {
  const triangle = badge.shape === "triangle";
  const size = triangle ? 7 : 9;
  const word = badge.text ? Math.ceil(approxTextWidth(badge.text, size, "sans") * BOLD) : 0;
  const h = 14;
  const w = Math.max(badge.shape === "rectangle" || badge.shape === "oval" ? 20 : triangle ? 16 : h, word ? word + (triangle ? 10 : 7) : 0);
  return {
    d: endBadgePath(badge.shape, x, y, w, h),
    solid: badge.fill === "solid",
    x,
    y,
    w,
    h,
    ...(badge.text ? { text: { value: badge.text, x: x + w / 2, y: triangle ? y + h - 2.5 : y + h / 2 + size * 0.36, size } } : {}),
  };
}

// ─── What an end draws ───────────────────────────────────────────────────────

/** The parts of an edge that say what its ends draw. */
export interface LineEndsSpec {
  direction?: "forward" | "both" | "none";
  startHead?: EdgeHeadSpec;
  endHead?: EdgeHeadSpec;
  startLabel?: string;
  endLabel?: string;
  startBadge?: EndBadge;
  endBadge?: EndBadge;
  /** What kind of line it is: UML's and SysML's have no crow's feet. */
  relation?: string;
}

/** Everything one end draws, with the rules between them settled. */
export interface EndMarks {
  badge?: EndBadge;
  /** The arrowhead or glyph. Never beside a crow's foot, which says more about the same end. */
  head?: EdgeHeadSpec;
  marker?: CardinalityMarker;
  /** Cardinality or role text. */
  text?: string;
}

/**
 * What each end of a line draws.
 *
 * `direction` gives an end the classic arrow, and `startHead`/`endHead` choose
 * another glyph. A recognisable cardinality draws its crow's foot instead. An
 * end with a badge draws no arrow by default, since the badge is its mark; one
 * whose head is named draws both, the head pointing into the badge.
 *
 * A UML or SysML line prints its multiplicities unless the document asks for
 * crow's feet alone: neither notation has them, and one drawn over a
 * composition's diamond would hide what the line is.
 */
export function lineEndMarks(edge: LineEndsSpec, notation: NotationSpec | undefined): { start: EndMarks; end: EndMarks } {
  const direction = edge.direction ?? "forward";
  const inWords = notation !== "crowsfoot" && /^(uml|sysml)-/.test(edge.relation ?? "");
  const marks = (named: EdgeHeadSpec | undefined, arrow: boolean, label: string | undefined, badge: EndBadge | undefined): EndMarks => {
    const { marker, text } = endNotation(label, inWords ? "uml" : notation);
    const head = marker ? undefined : (named ?? (arrow && !badge ? "arrow" : undefined));
    return { ...(badge ? { badge } : {}), ...(head ? { head } : {}), ...(marker ? { marker } : {}), ...(text ? { text } : {}) };
  };
  return {
    start: marks(edge.startHead, direction === "both", edge.startLabel, edge.startBadge),
    end: marks(edge.endHead, direction !== "none", edge.endLabel, edge.endBadge),
  };
}

/** The size the cardinality or the role at an end is set at. */
export const END_TEXT_FONT = 10;

/** Where the cardinality or the role at an end stands: over the line, a fixed way in from its box. */
export function endTextPlace(geo: EdgeGeometry, which: "start" | "end", marks: EndMarks): { x: number; baseline: number; rect: { x: number; y: number; w: number; h: number } } | null {
  if (!marks.text) return null;
  const { x, y } = geo.at(tAtDistance(geo, endLabelInset(marks.marker) + badgeDepth(marks.badge, sideOfEnd(geo, which)), which === "end"));
  const w = approxTextWidth(marks.text, END_TEXT_FONT, "mono");
  return { x, baseline: y - 4, rect: { x: x - w / 2, y: y - 4 - END_TEXT_FONT, w, h: END_TEXT_FONT + 2 } };
}

const sideways = (side: Side) => side === "left" || side === "right";

/**
 * Whether a bare arrow end (`point`) is one whose line marks the spot itself,
 * with a badge: the ring at the end of a line into empty space is the mark,
 * and a dot beside it would be a second one.
 */
export function pointIsMarked(
  id: string,
  edges: Iterable<{ source: string; target: string; startBadge?: EndBadge; endBadge?: EndBadge }>,
): boolean {
  for (const edge of edges) if ((edge.endBadge && edge.target === id) || (edge.startBadge && edge.source === id)) return true;
  return false;
}

/** How far along its line a badge reaches from the box. */
export function badgeDepth(badge: EndBadge | undefined, side: Side): number {
  if (!badge) return 0;
  const { w, h } = endBadgeSize(badge);
  return sideways(side) ? w : h;
}

/** How far short of the box the line's own stroke stops: under a head, past the badge it points into. */
export function endInset(geo: EdgeGeometry, which: "start" | "end", marks: EndMarks): number {
  const own = endGlyphInset(marks.head, marks.marker);
  // A badge covers the line behind it, so alone it needs no gap.
  return own > 0 ? own + badgeBefore(geo, which, marks) : 0;
}

/** How far a badge keeps an end's glyph from the box: not at all when it stands where the line leaves the group instead. */
export function badgeBefore(geo: EdgeGeometry, which: "start" | "end", marks: EndMarks): number {
  return geo.out?.[which] ? 0 : badgeDepth(marks.badge, sideOfEnd(geo, which));
}

/** How far along its line everything an end draws reaches: where a label at that end can begin. */
export function endReach(marks: EndMarks, side: Side): number {
  const glyph = marks.marker ? 27 : marks.head ? 12 : 0;
  const text = marks.text && sideways(side) ? approxTextWidth(marks.text, 10, "sans") + 12 : marks.text ? 16 : 0;
  return badgeDepth(marks.badge, side) + glyph + text;
}

/** Where an end's arrowhead or crow's foot is drawn, and the way it points: at the box, or into the badge before it. */
export function glyphPlace(geo: EdgeGeometry, which: "start" | "end", marks: EndMarks): { point: Pt; angle: number } {
  return alongLine(geo, which, badgeBefore(geo, which, marks));
}

/** The point a distance along the line from one end, and the way the line is heading there, toward that end. */
export function alongLine(geo: EdgeGeometry, which: "start" | "end", distance: number): { point: Pt; angle: number } {
  const fromStart = which === "start";
  if (!(distance > 0)) return { point: fromStart ? geo.at(0) : geo.tip, angle: fromStart ? startAngle(geo) : geo.angle };
  const STEPS = 64;
  const at = (i: number) => geo.at(fromStart ? i / STEPS : 1 - i / STEPS);
  let before = at(0);
  let gone = 0;
  // At most to the middle: past it, it is the other end's.
  for (let i = 1; i <= STEPS / 2; i += 1) {
    const next = at(i);
    const step = Math.hypot(next.x - before.x, next.y - before.y);
    if (gone + step >= distance && step > 0) {
      const f = (distance - gone) / step;
      return {
        point: { x: before.x + (next.x - before.x) * f, y: before.y + (next.y - before.y) * f },
        angle: Math.atan2(before.y - next.y, before.x - next.x),
      };
    }
    gone += step;
    before = next;
  }
  const last = at(STEPS / 2 - 1);
  return { point: before, angle: Math.atan2(last.y - before.y, last.x - before.x) };
}

// ─── Words at an end ─────────────────────────────────────────────────────────

/** Between what an end draws and the words that stand past it. */
const WORDS_CLEAR = 8;
/** Between the line and the foot of the words on it. */
const WORDS_RISE = 6;
const WORDS_SUB_PITCH = 11;
const WORDS_MIN_WRAP = 72;
/** The widest words at an end run before they wrap, however long the line. */
const WORDS_MAX_WRAP = 160;
const WORDS_MAX_LINES = 4;
/** A line that climbs less than this over its words lifts them; one that climbs more puts them under it. */
const WORDS_CLIMB = 40;

/** What a line says, as its words are laid out. */
export interface LineWords {
  label?: string;
  /** The technology, or just that there is one. */
  tech?: string | boolean;
  date?: string | boolean;
  seq?: number | boolean;
}

const pitchOf = (size: number) => Math.round(size * 1.25);
const alignedLines = (label: string | undefined, run: number, size: number, font: TextFont) =>
  label ? wrapText(label, size, font, Math.min(WORDS_MAX_WRAP, Math.max(WORDS_MIN_WRAP, run - 48)), WORDS_MAX_LINES) : [];
const subLines = (words: LineWords) => (words.tech ? 1 : 0) + (words.date ? 1 : 0);
const stackHeight = (lines: number, subs: number, size: number) => (lines ? size + (lines - 1) * pitchOf(size) : 0) + subs * WORDS_SUB_PITCH;

function widestOf(lines: readonly string[], words: LineWords, size: number, font: TextFont): number {
  const sub = (value: string | boolean | undefined, wrap: (s: string) => string) =>
    typeof value === "string" && value ? approxTextWidth(wrap(value), 9, "mono") : 0;
  return Math.max(0, ...lines.map((l) => approxTextWidth(l, size, font)), sub(words.tech, (s) => `[${s}]`), sub(words.date, (s) => s));
}

/** Where a label at a line's end goes. The shape `edgeLabelLayout` answers in, and the rectangle it fills. */
export interface AlignedWords {
  lines: string[];
  x: number;
  baselines: number[];
  anchor: "start" | "end";
  beside: boolean;
  techY: number;
  dateY: number;
  seq: { cx: number; cy: number };
  rect: { x: number; y: number; w: number; h: number };
}

/** Points along a line from the place its words stand at, to its other end. */
function stretchOf(geo: EdgeGeometry, which: LabelAlign): Pt[] {
  const [t0, t1] = which === "start" ? [geo.out?.start?.t ?? 0, 1] : [geo.out?.end?.t ?? 1, 0];
  return Array.from({ length: 32 }, (_, i) => geo.at(t0 + ((t1 - t0) * (i + 1)) / 32));
}

/**
 * The words of a line that keeps them at one end (`labelAlign`): past
 * whatever the end draws, reading away from the box. On a line that leaves
 * sideways they stand on it, the technology and the date with them, so the
 * line under them stays bare; on one that leaves up or down, beside it.
 */
export function alignedWords(
  geo: EdgeGeometry,
  which: LabelAlign,
  marks: EndMarks,
  words: LineWords,
  size: number,
  font: TextFont,
): AlignedWords {
  const side = sideOfEnd(geo, which);
  const at = standsAt(geo, which);
  const far = standsAt(geo, which === "start" ? "end" : "start");
  const lines = alignedLines(words.label, sideways(side) ? Math.abs(far.x - at.x) : Infinity, size, font);
  const subs = subLines(words);
  const pitch = pitchOf(size);
  const height = stackHeight(lines.length, subs, size);
  const wide = widestOf(lines, words, size, font);
  // The arrowhead and the crow's foot are at the box, wherever the words are.
  const reach = (geo.out?.[which] ? badgeDepth(marks.badge, side) : endReach(marks, side)) + WORDS_CLEAR;
  const step = words.seq ? 22 : 0;

  if (!sideways(side)) {
    const down = side === "bottom" ? 1 : -1;
    const top = down > 0 ? at.y + reach : at.y - reach - height;
    const clear = WORDS_CLEAR + (words.seq ? 10 : 0);
    /** Whether the line comes round through the words, on this side of it. */
    const struck = (way: 1 | -1) =>
      stretchOf(geo, which).some((p) => (p.x - at.x) * way > clear - 2 && (p.x - at.x) * way < clear + wide + 2 && p.y > top - 2 && p.y < top + height + 2);
    const way = struck(1) && !struck(-1) ? -1 : 1;
    const x = at.x + way * clear;
    const baselines = lines.map((_, i) => top + size - 1 + i * pitch);
    const under = lines.length ? baselines[baselines.length - 1]! : top - 2;
    const techY = under + WORDS_SUB_PITCH;
    return {
      lines,
      x,
      baselines,
      anchor: way > 0 ? "start" : "end",
      beside: true,
      techY,
      dateY: words.tech ? techY + WORDS_SUB_PITCH : techY,
      seq: { cx: at.x, cy: top + height / 2 },
      rect: { x: way > 0 ? x : x - wide, y: top, w: wide, h: Math.max(height, words.seq ? 16 : 0) },
    };
  }

  const away = side === "right" ? 1 : -1;
  const near = at.x + away * reach;
  const x = near + away * step;
  // Clear of the line all the way along: a curve that climbs out of its box
  // would otherwise run up through the last word.
  let highest = at.y;
  let lowest = at.y;
  for (const p of stretchOf(geo, which)) {
    const gone = (p.x - at.x) * away;
    if (gone > reach + step + wide || gone < 0) break;
    highest = Math.min(highest, p.y);
    lowest = Math.max(lowest, p.y);
  }
  const under = at.y - highest > WORDS_CLIMB && lowest - at.y <= WORDS_CLIMB;
  const foot = under ? lowest + WORDS_RISE + height : (at.y - highest > WORDS_CLIMB ? at.y : highest) - WORDS_RISE;
  const labelFoot = foot - subs * WORDS_SUB_PITCH;
  const baselines = lines.map((_, i) => labelFoot - (lines.length - 1 - i) * pitch);
  const techY = foot - (words.date ? WORDS_SUB_PITCH : 0);
  const wholeW = wide + step;
  const tall = Math.max(height, words.seq ? 16 : 0);
  return {
    lines,
    x,
    baselines,
    anchor: away > 0 ? "start" : "end",
    beside: false,
    techY,
    dateY: foot,
    seq: { cx: near + away * 8, cy: foot - height / 2 },
    rect: { x: away > 0 ? near : near - wholeW, y: foot - tall, w: wholeW, h: tall },
  };
}

// ─── The room an end takes along its side ────────────────────────────────────

/** The room one end takes along the side it shares, either way from its line. */
export interface EndRoom {
  /** Toward the top of a side, or the left of a top or bottom. */
  before: number;
  after: number;
  /** Clear space it wants before its neighbour's room begins. */
  gap: number;
  /** Whether it draws more than a glyph, so that lines beside it are spaced by it. */
  roomy: boolean;
}

/**
 * How much of its side an end needs: its glyph, its badge, and the words it
 * keeps there. Lines that share a side are spaced by this, so "Client and
 * Account" on one line never runs into the line above it. `run` is how far
 * the line goes, which is what its words wrap to.
 */
export function endRoom(
  marks: EndMarks,
  side: Side,
  words?: LineWords & { run: number },
): EndRoom {
  const glyph = endGlyphSpan(marks.head, marks.marker) / 2;
  const badge = marks.badge ? endBadgeSize(marks.badge) : undefined;
  const half = Math.max(glyph, badge ? (sideways(side) ? badge.h : badge.w) / 2 : 0);
  const room: EndRoom = { before: half, after: half, gap: badge ? BADGE_GAP : 1, roomy: !!badge };
  if (!words || !(words.label || words.tech || words.date)) return room;
  const lines = alignedLines(words.label, sideways(side) ? words.run : Infinity, 11, "mono");
  if (sideways(side)) room.before = Math.max(half, WORDS_RISE + stackHeight(lines.length, subLines(words), 11));
  else room.after = Math.max(half, WORDS_CLEAR + widestOf(lines, words, 11, "mono"));
  // Nearer their own line than the next one, or a reader can't tell whose they are.
  room.gap = (sideways(side) ? WORDS_RISE : WORDS_CLEAR) + 5;
  room.roomy = true;
  return room;
}

/**
 * Places for ends that share a side, in order, as distances from the first:
 * `pitch` apart, and further where a badge or words need it. Too long for the
 * side, they close up evenly.
 */
export function endOffsets(rooms: ReadonlyArray<EndRoom>, pitch: number, usable: number): number[] {
  const steps = rooms.slice(1).map((room, i) => Math.max(pitch, stepBetween(rooms[i]!, room)));
  const total = steps.reduce((sum, step) => sum + step, 0);
  const squeeze = total > usable && total > 0 ? usable / total : 1;
  const offsets = [0];
  for (const step of steps) offsets.push(offsets[offsets.length - 1]! + step * squeeze);
  return offsets.slice(0, rooms.length);
}

/** How far apart two neighbours' lines have to be for a badge or words at either; 0 where neither has any. */
export function stepBetween(upper: EndRoom, lower: EndRoom): number {
  return upper.roomy || lower.roomy ? upper.after + lower.before + Math.max(upper.gap, lower.gap) : 0;
}

/**
 * How much room a line wants between its boxes: across (`labelW`) and up and
 * down (`labelH`), for its words and whatever stands at its ends.
 */
export function lineWordsRoom(edge: LineEndsSpec & LineWords & { labelAlign?: LabelAlign; dependency?: string; lag?: number }): { labelW?: number; labelH?: number } {
  // How one task waits on another stands with the words, on the row the date has.
  const timing = dependencyText(edge);
  const worded = !!(edge.label || edge.tech || edge.seq || timing);
  const { startBadge, endBadge } = edge;
  if (!worded && !startBadge && !endBadge) return {};
  const wide = worded ? Math.min(176, widestOf(edge.label ? [edge.label] : [], { tech: edge.tech, date: timing }, 11, "mono")) : 0;
  const clear = worded ? WORDS_CLEAR : 12;
  const across = [startBadge, endBadge].reduce((sum, badge) => sum + (badge ? badgeDepth(badge, "left") + clear : 0), 0);
  const down = [startBadge, endBadge].reduce((sum, badge) => sum + (badge ? badgeDepth(badge, "top") + clear : 0), 0);
  // A name in the middle and a number at an end keep clear of each other: the
  // room is shared about the middle, so the wider end's is wanted at both.
  const marks = worded && !edge.labelAlign && (edge.startLabel || edge.endLabel) ? lineEndMarks(edge, undefined) : undefined;
  const ends = marks
    ? 2 * Math.max(...[marks.start, marks.end].map((m) => (m.text ? endLabelInset(m.marker) + approxTextWidth(m.text, END_TEXT_FONT, "mono") / 2 + WORDS_CLEAR : 0)))
    : 0;
  return { labelW: wide + across + ends + (edge.labelAlign && worded ? WORDS_CLEAR * 2 : 0), labelH: (worded ? 44 : 12) + down };
}

/** How far along its line the words at an end reach, the marks before them included; 0 for a line with none. */
export function alignedReach(marks: EndMarks, side: Side, words: LineWords): number {
  if (!(words.label || words.tech || words.date || words.seq)) return 0;
  const lines = alignedLines(words.label, Infinity, 11, "mono");
  const along = sideways(side)
    ? (words.seq ? 22 : 0) + widestOf(lines, words, 11, "mono")
    : Math.max(stackHeight(lines.length, subLines(words), 11), words.seq ? 16 : 0);
  return endReach(marks, side) + WORDS_CLEAR * 2 + along;
}
