/**
 * fit-labels.ts — boxes that show their whole name (`settings.nodeLabels`).
 *
 * "Payment reconcili…" tells a reader nothing, and an author (or a model)
 * who gave a box a name longer than its size wanted the name. So unless a
 * document says `nodeLabels: "truncate"`, validation runs this pass last:
 *
 *  1. GROW. Each box widens until its name shows on one line — measured for
 *     the larger of the two presentation modes (marketing sets titles at
 *     16px with a 36px icon chip, technical at 13px with 28px), so the size
 *     holds whichever the reader picks, and by `titleWidthBound`, which
 *     never under-measures the way a mean character width does. Past a
 *     widest width the name wraps instead (`wrap`), and the box grows down.
 *     A diamond grows about its middle; everything else grows right and down.
 *     A box with rows (a table, a class) only widens: its rows are under its
 *     name, so a name past the widest width is cut.
 *
 *  2. MAKE ROOM. What a grown box would now cover moves along: everything
 *     wholly to its right moves right by as much as the boxes to its left
 *     grew, and everything wholly below it moves down the same way. That
 *     keeps every gap the author left and every row and column lined up —
 *     the layout opens out rather than being re-laid. It runs one level at a
 *     time from the innermost: a group grows to keep holding what it holds
 *     (keeping its own padding), and then makes room among its siblings. At
 *     the top level, zones stretch over what they held and line waypoints
 *     move with what they ran between.
 *
 * Only ever grows, and only what is too small: a document that already fits
 * comes back unchanged, so validation stays idempotent and a drag (which
 * never changes a size) never moves anything. A locked box keeps its size.
 * A box without a position grows too, but nothing makes room for it: it only
 * stands at the origin until it is placed, so what it covers there is chance.
 *
 * Cycle-free: schema.ts calls this, so what it needs from schema.ts arrives
 * in a `FitContext` rather than an import.
 */
import { isOperation } from "./operations";
import { shapeInsets, type NodeShape } from "./shapes";
import { lengthenedForMeasure, titleWidthBound } from "./text";
import { metricText } from "./metric";
import type { DiagramEdge, DiagramNode } from "./schema";
import type { DiagramZone } from "./zones";

/** A box: its top-left, relative to its parent's box (or the canvas), and its size. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What the pass needs to know about kinds and wrapping — supplied by validation. */
export interface FitContext {
  /** A box that wraps at the width it has rather than widening: one in a chart. */
  keepsWidth?: (node: DiagramNode) => boolean;
  /** The silhouette a kind draws (`kindShapes`, else "card"). */
  shapeOf(kind: string): NodeShape;
  /** A kind with a name the fit doesn't size by: a frame (it grows from what it holds), a note, a glyph, a point. */
  skips(node: DiagramNode): boolean;
  /** A frame kind: its children are drawn inside it. */
  isContainer(kind: string): boolean;
  /** A flowchart step, set at 13px in both modes (`.as-node--flowtext`). */
  isProcess(kind: string): boolean;
  /** The box a WRAPPED node needs — validation's own measurement (`wrappedBoxSize`), so the next validation agrees. */
  wrapped(node: DiagramNode, box: Box, hasIcon: boolean, shape: NodeShape): Box;
  /** How wide the column is that a wrapped diamond's name is set in, in this box (`wrappedTextBox`). */
  diamondColumn(node: DiagramNode, box: Box, hasIcon: boolean): number;
  /** How tall a box whose description is shown whole has to be at a width, or null for any other. */
  textHeight?(node: DiagramNode, w: number): number | null;
  /** `settings.groupContents: "hide"`: every frame with contents is drawn as a chip. */
  foldAll: boolean;
}

/** The widest a card grows for a one-line name; past it the name wraps. */
export const FIT_WIDEST = 320;
/** The widest a class grows for its longest row; past it the row is cut. */
export const FIT_WIDEST_ROW = 460;
/** A flowchart step's widest: a process is many small boxes. */
const FIT_WIDEST_STEP = 240;
/** A diamond widens to this many times its height, then wraps and grows about its middle. */
const DIAMOND_STRETCH = 1.6;
/** The padding a frame keeps round what it holds — Tidy's. */
const FRAME_PAD = 24;
/** The room a frame keeps over what it holds, for its name. */
const FRAME_HEADER = 48;
/** The default title size, and marketing's (`.as-root--marketing .as-node__title`). */
const TECH_TITLE = 13;
const MARKETING_TITLE = 16;

/**
 * Whether a box `w` wide shows a node's whole name on one line, in both modes:
 * what the title row is left once the card's padding, the shape's corners,
 * the icon chip and a task's corner check are taken — technical (12px
 * padding, 28px chip, 10px gap, 13px type) and marketing (14px, 36px, 12px,
 * 16px; the ↗ badge on its corner takes 4px). A node's own font size, or a
 * step's, is the size in both.
 */
/** What sizing a node's one-line name reads of it. */
type TitledNode = Pick<DiagramNode, "label" | "icon" | "kind" | "fontSize" | "url" | "h" | "data" | "fields">;

/** The sizes a metric's value line is set at: its value large and bold, its target small beside it. */
const METRIC_VALUE_SIZE = 22;
const METRIC_TARGET_SIZE = 11;

/** How wide a metric's value line draws ("$12.4  target $20"), or 0 for anything else. */
function metricLineWidth(node: TitledNode): number {
  if (node.kind !== "metric") return 0;
  const shown = metricText(node.data);
  if (!shown) return 0;
  // Bold runs a little wider than the title measure's weight.
  const value = titleWidthBound(shown.value, METRIC_VALUE_SIZE) * 1.06;
  return shown.target ? value + 8 + titleWidthBound(`target ${shown.target}`, METRIC_TARGET_SIZE) : value;
}

function oneLineFits(node: TitledNode, shape: NodeShape, isProcess: boolean): (w: number) => boolean {
  const hasIcon = !!node.icon && node.icon !== "none";
  const task = node.kind === "task";
  const own = node.fontSize && node.fontSize !== TECH_TITLE ? node.fontSize : undefined;
  // A metric's value line sits under its name, as wide as either needs.
  const line = metricLineWidth(node);
  const techText = Math.max(line, titleWidthBound(node.label, own ?? TECH_TITLE));
  const marketingText = Math.max(line, titleWidthBound(node.label, own ?? (isProcess ? TECH_TITLE : MARKETING_TITLE)));
  return (w) => {
    const inline = shapeInsets(shape, w, node.h).inline;
    const tech = w - 2 * (12 + inline) - (hasIcon ? 38 : 0) - (task ? 14 : 0);
    const marketing = w - 2 * (14 + inline) - (hasIcon ? 48 : 0) - (task ? 14 : 0) - (node.url ? 4 : 0);
    return tech >= techText && marketing >= marketingText;
  };
}

/** Kinds whose rows are read as sentences ("+ renew(until: Date)"), rather than as a table's columns. */
const isClassLike = (node: TitledNode) => !!node.fields?.length && (/^(uml|sysml)-/.test(node.kind as string) || node.fields.some(isOperation));

/**
 * How wide a class has to be to show its longest row, in both modes, up to the
 * widest it should go; 0 for anything else. Technical sets a row in mono, its
 * type after it and its marks between; marketing the name alone.
 */
function rowsWidth(node: TitledNode): number {
  if (!isClassLike(node)) return 0;
  const chip = !!node.icon && node.icon !== "none";
  const mono = (text: string, size: number) => text.length * size * 0.62;
  const widths = node.fields!.map((f) => {
    const badges = [...(f.key ? [f.key] : []), ...(f.unique ? ["UQ"] : []), ...(f.tags ?? [])];
    const technical =
      mono(`${f.derived ? "/" : ""}${f.name}${f.required ? "*" : ""}`, 10.5) + (f.type ? 8 + mono(f.type, 10) : 0) + badges.reduce((sum, b) => sum + 14 + mono(b, 9), 0);
    const marketing = titleWidthBound(`${f.derived ? "/" : ""}${f.name}`, 11.5) + (f.key ? 30 : 0);
    return Math.max(technical + 26 + (chip ? 38 : 0), marketing + 30 + (chip ? 48 : 0));
  });
  return Math.min(FIT_WIDEST_ROW, Math.ceil(Math.max(...widths)));
}

/** The widest a node grows for a one-line name before it wraps instead. */
const widestFor = (node: TitledNode, shape: NodeShape, isProcess: boolean) =>
  shape === "diamond" || shape.startsWith("diamond-")
    ? Math.round(node.h * DIAMOND_STRETCH)
    : isProcess
      ? FIT_WIDEST_STEP
      : FIT_WIDEST;

/**
 * The narrowest a box can be and still show its whole name on one line — the
 * floor the editor's resize handle stops at while a document fits its names,
 * so a box dragged narrower is never grown straight back (moving everything
 * beside it). Null when one line can't hold the name at any width a box
 * should go, or `from` already can't be gone below.
 */
export function titleFitWidth(node: TitledNode, shape: NodeShape, isProcess: boolean, from = 40): number | null {
  if (!node.label.trim()) return null;
  const fits = oneLineFits(node, shape, isProcess);
  const forRows = rowsWidth(node);
  const widest = Math.max(widestFor(node, shape, isProcess), forRows);
  for (let w = Math.max(from, forRows); w <= widest; w += 2) if (fits(w)) return w;
  return forRows || null;
}

/**
 * The size a node's box needs to show its whole name, or null when it already
 * does (or isn't the fit's to size). A one-line fit changes `w` only; a
 * wrapped one sets `wrap` and takes the box validation's wrap measures.
 */
export function fittedBox(node: DiagramNode, ctx: FitContext): (Box & { wrap?: true }) | null {
  if (node.locked || ctx.skips(node) || !node.label.trim()) return null;
  const shape = ctx.shapeOf(node.kind as string);
  const hasIcon = !!node.icon && node.icon !== "none";
  // The title's size: the node's own, else each mode's. A step keeps the
  // technical size in marketing too, as its stylesheet does.
  const own = node.fontSize && node.fontSize !== TECH_TITLE ? node.fontSize : undefined;
  const diamond = shape === "diamond" || shape.startsWith("diamond-");
  /**
   * The box a WRAPPED name needs, from `start`: validation's own wrap
   * measurement, with every word as wide as it draws (a wrapped title is set
   * at the technical size in both modes) — that measurement counts mean
   * characters, and a word wider than its column breaks mid-word on the
   * canvas, which wraps by what it draws. A diamond goes on growing, in
   * proportion and about its middle, until the column the canvas will set
   * the name in holds its longest word whole: the shared measurement lets a
   * diamond break a word sooner than grow much. Only ever roomier than that
   * measurement needs, so the next validation keeps it.
   */
  const wrappedFrom = (start: Box): Box => {
    const size = own ?? TECH_TITLE;
    let box = ctx.wrapped({ ...node, wrap: true, label: lengthenedForMeasure(node.label, size) }, start, hasIcon, shape);
    if (shape !== "diamond") return box;
    const longest = Math.max(0, ...node.label.split(/\s+/).filter(Boolean).map((word) => titleWidthBound(word, size)));
    for (let i = 0; i < 60 && ctx.diamondColumn({ ...node, wrap: true }, box, hasIcon) < longest; i++) {
      const w = Math.ceil(box.w * 1.04);
      const h = Math.ceil(box.h * 1.04);
      box = { x: box.x - Math.round((w - box.w) / 2), y: box.y - Math.round((h - box.h) / 2), w, h };
    }
    return box;
  };
  const rows = !!node.fields?.length;
  if (node.wrap && !rows) {
    // Already wrapping, as its author asked: grown only if a word would break.
    const box = wrappedFrom(boxOf(node));
    return sameBox(box, boxOf(node)) ? null : box;
  }
  const isProcess = ctx.isProcess(node.kind as string);
  const fits = oneLineFits(node, shape, isProcess);
  const forRows = rowsWidth(node);
  if (ctx.textHeight) {
    // A requirement shows all of its text, under the rows it has or on a card of its own.
    const w = Math.max(node.w, forRows, fits(node.w) ? 0 : (titleFitWidth(node, shape, isProcess, node.w) ?? 0));
    const need = ctx.textHeight(node, w);
    if (need !== null) return w > node.w || need > node.h ? { x: node.x, y: node.y, w, h: Math.max(node.h, need), ...(rows ? {} : { wrap: true as const }) } : null;
  }
  if (fits(node.w)) return node.w < forRows ? { x: node.x, y: node.y, w: forRows, h: node.h } : null;
  // One whose column says how wide it is wraps, and grows down.
  if (!rows && ctx.keepsWidth?.(node)) return { ...wrappedFrom(boxOf(node)), wrap: true };
  const widest = Math.max(node.w, widestFor(node, shape, isProcess));
  let w = Math.max(node.w, forRows);
  while (w < widest && !fits(w)) w += 2;
  if (fits(w)) {
    // A diamond widens about its middle, so the line through it stays level.
    const dx = diamond ? -Math.round((w - node.w) / 2) : 0;
    return { x: node.x + dx, y: node.y, w, h: node.h };
  }
  if (rows) return w > node.w ? { x: node.x, y: node.y, w, h: node.h } : null;
  // Too long for one line at the widest a box should go: show it all by
  // wrapping, which grows the box down (a diamond in proportion, about its
  // middle).
  return { ...wrappedFrom({ x: node.x, y: node.y, w: diamond ? node.w : widest, h: node.h }), wrap: true };
}

// ─── Making room ─────────────────────────────────────────────────────────────

/** One element of a level: where it was, and where it is once its own growth is in. */
interface Placed {
  id: string;
  before: Box;
  after: Box;
}

/** How far each side of a box moved out, once grown. */
const growth = (p: Placed) => ({
  left: Math.max(0, p.before.x - p.after.x),
  right: Math.max(0, p.after.x + p.after.w - (p.before.x + p.before.w)),
  top: Math.max(0, p.before.y - p.after.y),
  bottom: Math.max(0, p.after.y + p.after.h - (p.before.y + p.before.h)),
});

/**
 * The shifts that make room on one level. Along x, an element moves right by
 * the most that anything wholly left of it moved its right side out (its own
 * shift and its growth together), and left by the most anything wholly right
 * of it moved its left side out — longest paths over "wholly left of", so
 * growth in two columns adds up and growth in one column counts once.
 * Likewise along y. Returns each element's shift, and the same for any point.
 */
function roomMaker(items: readonly Placed[]) {
  const grown = items.map(growth);
  const axis = (lo: (b: Box) => number, size: (b: Box) => number, out: "right" | "bottom", inn: "left" | "top") => {
    const hi = (b: Box) => lo(b) + size(b);
    // Forward, by the near side: everything wholly before an element is
    // settled by the time it is.
    const fwd = new Array<number>(items.length).fill(0);
    const ascending = items.map((_, i) => i).sort((a, b) => lo(items[a]!.before) - lo(items[b]!.before));
    for (const i of ascending) {
      let most = 0;
      for (let j = 0; j < items.length; j++) {
        if (j !== i && hi(items[j]!.before) <= lo(items[i]!.before)) most = Math.max(most, fwd[j]! + grown[j]![out]);
      }
      fwd[i] = most;
    }
    // Backward: by the near side, from the far end.
    const back = new Array<number>(items.length).fill(0);
    const descending = items.map((_, i) => i).sort((a, b) => hi(items[b]!.before) - hi(items[a]!.before));
    for (const i of descending) {
      let most = 0;
      for (let j = 0; j < items.length; j++) {
        if (j !== i && hi(items[i]!.before) <= lo(items[j]!.before)) most = Math.max(most, back[j]! + grown[j]![inn]);
      }
      back[i] = most;
    }
    const shift = items.map((_, i) => fwd[i]! - back[i]!);
    /** How far a point at `v` moves: as far as what lies wholly before it pushes, less what lies wholly after. */
    const at = (v: number) => {
      let push = 0;
      let pull = 0;
      items.forEach((it, j) => {
        if (hi(it.before) <= v) push = Math.max(push, fwd[j]! + grown[j]![out]);
        if (v <= lo(it.before)) pull = Math.max(pull, back[j]! + grown[j]![inn]);
      });
      return push - pull;
    };
    return { shift, at };
  };
  const x = axis((b) => b.x, (b) => b.w, "right", "left");
  const y = axis((b) => b.y, (b) => b.h, "bottom", "top");
  return {
    /** Each element's box, grown and moved along. */
    boxes: items.map((it, i): Box => ({ ...it.after, x: it.after.x + x.shift[i]!, y: it.after.y + y.shift[i]! })),
    point: (px: number, py: number): [number, number] => [px + x.at(px), py + y.at(py)],
  };
}

/** A frame's box grown to keep holding its children as they now sit, with the room it kept them in before. */
function holdChildren(frame: Box, before: readonly Box[], after: Box[]): Box {
  if (!before.length) return frame;
  const ext = (bs: readonly Box[]) => ({
    left: Math.min(...bs.map((b) => b.x)),
    top: Math.min(...bs.map((b) => b.y)),
    right: Math.max(...bs.map((b) => b.x + b.w)),
    bottom: Math.max(...bs.map((b) => b.y + b.h)),
  });
  const was = ext(before);
  const now = ext(after);
  // A gap up to twice the usual padding WAS the padding, and is kept to the
  // pixel; a wider one is empty room the children may grow into, down to it.
  const keep = (room: number, pad: number) => Math.max(0, room <= pad * 2 ? room : pad);
  // Children that now reach further left or up than the frame's padding
  // allows: the frame grows that way, its origin moves, and the children
  // move back by as much, so nothing moves on screen.
  const keepLeft = keep(was.left, FRAME_PAD);
  const keepTop = keep(was.top, FRAME_HEADER);
  const dx = now.left < keepLeft ? keepLeft - now.left : 0;
  const dy = now.top < keepTop ? keepTop - now.top : 0;
  if (dx || dy) for (const b of after) (b.x += dx), (b.y += dy);
  const w = now.right > was.right ? Math.max(frame.w, now.right + keep(frame.w - was.right, FRAME_PAD)) : frame.w;
  const h = now.bottom > was.bottom ? Math.max(frame.h, now.bottom + keep(frame.h - was.bottom, FRAME_PAD)) : frame.h;
  return { x: frame.x - dx, y: frame.y - dy, w: w + dx, h: h + dy };
}

const sameBox = (a: Box, b: Box) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const boxOf = (n: { x: number; y: number; w: number; h: number }): Box => ({ x: n.x, y: n.y, w: n.w, h: n.h });

/**
 * The fit, over a whole document: every box grown to show its name, and the
 * layout opened out round what grew. Null when every box already fits —
 * the caller keeps what it has, untouched.
 */
export function fitNodeLabels(
  doc: { nodes: readonly DiagramNode[]; edges: readonly DiagramEdge[]; zones?: readonly DiagramZone[] },
  ctx: FitContext,
  given?: ReadonlyMap<string, Box>,
  unplaced?: ReadonlySet<string>,
): { nodes: DiagramNode[]; edges: DiagramEdge[]; zones?: DiagramZone[] } | null {
  const fitted = new Map<string, Box & { wrap?: true }>();
  for (const n of doc.nodes) {
    const box = fittedBox(n, ctx);
    if (box) fitted.set(n.id, box);
  }
  // A box validation already grew — a wrapped name's lines, a table's rows —
  // grew from the size it was GIVEN, and makes room the same as one grown here.
  const givenOf = (n: DiagramNode) => given?.get(n.id) ?? boxOf(n);
  if (!fitted.size && !doc.nodes.some((n) => !sameBox(givenOf(n), boxOf(n)))) return null;
  // Boxes stacked on one spot are one box drawn several ways — a provider's
  // alternates, swapped in place by the zone's toggle. They grow together,
  // to the biggest any of them needs, so a switch never changes the size.
  // One without a position is only at the origin by default, not another
  // drawing of the box that is really there.
  // Nor has one standing outside its parent: its level places it when it is drawn.
  const adrift = (n: DiagramNode) => !!n.outside || !!unplaced?.has(n.id);
  // With nothing placed every box is at the origin, and boxes of one kind keep
  // one size; but how long one's rows or its text are says nothing of the next.
  const nowhere = !unplaced && doc.nodes.every((n) => n.x === 0 && n.y === 0);
  const spots = new Map<string, DiagramNode[]>();
  for (const n of doc.nodes) {
    if (adrift(n) || (nowhere && (rowsWidth(n) > 0 || ctx.textHeight?.(n, n.w) != null))) continue;
    const key = `${n.parentId ?? ""}|${n.x}|${n.y}|${n.w}|${n.h}`;
    const list = spots.get(key);
    if (list) list.push(n);
    else spots.set(key, [n]);
  }
  for (const stack of spots.values()) {
    if (stack.length < 2 || !stack.some((n) => fitted.has(n.id))) continue;
    const boxes = stack.map((n) => fitted.get(n.id) ?? boxOf(n));
    const left = Math.min(...boxes.map((b) => b.x));
    const top = Math.min(...boxes.map((b) => b.y));
    const union = {
      x: left,
      y: top,
      w: Math.max(...boxes.map((b) => b.x + b.w)) - left,
      h: Math.max(...boxes.map((b) => b.y + b.h)) - top,
    };
    for (const n of stack) if (!n.locked) fitted.set(n.id, { ...union, ...(fitted.get(n.id)?.wrap ? { wrap: true as const } : {}) });
  }

  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  // Without a position it is beside nothing and inside nothing yet: neither
  // its neighbours nor its frame are opened out for it.
  const childrenOf = new Map<string | null, string[]>();
  for (const n of doc.nodes) {
    if (adrift(n)) continue;
    const parent = n.parentId && byId.has(n.parentId) ? n.parentId : null;
    const list = childrenOf.get(parent);
    if (list) list.push(n.id);
    else childrenOf.set(parent, [n.id]);
  }
  const depthOf = (id: string) => {
    let d = 0;
    for (let p = byId.get(id)?.parentId; p && byId.has(p) && d < doc.nodes.length; p = byId.get(p)?.parentId) d++;
    return d;
  };
  /** Where each box ends up, and where it began. */
  const now = new Map<string, Box>();
  const was = new Map<string, Box>();
  for (const n of doc.nodes) {
    was.set(n.id, givenOf(n));
    now.set(n.id, fitted.get(n.id) ?? boxOf(n));
  }
  const openFrame = (n: DiagramNode) => ctx.isContainer(n.kind as string) && !n.collapsed && !ctx.foldAll;

  // Innermost level first: a frame's own size is settled before its siblings make room for it.
  const parents = [...childrenOf.keys()]
    .filter((p): p is string => p !== null)
    .sort((a, b) => depthOf(b) - depthOf(a));
  for (const parentId of parents) {
    const kids = childrenOf.get(parentId)!;
    if (!kids.some((id) => !sameBox(was.get(id)!, now.get(id)!))) continue;
    const room = roomMaker(kids.map((id) => ({ id, before: was.get(id)!, after: now.get(id)! })));
    room.boxes.forEach((b, i) => now.set(kids[i]!, b));
    const parent = byId.get(parentId)!;
    // A frame grows round what it holds. A chip, or a card whose children
    // live on its own drill-in canvas, is drawn its own size whatever they do.
    if (openFrame(parent)) {
      const after = kids.map((id) => now.get(id)!);
      const grownFrame = holdChildren(now.get(parentId)!, kids.map((id) => was.get(id)!), after);
      after.forEach((b, i) => now.set(kids[i]!, b));
      now.set(parentId, grownFrame);
    }
  }

  // The top level, where zones and waypoints live too.
  const roots = childrenOf.get(null) ?? [];
  let point = (x: number, y: number): [number, number] => [x, y];
  if (roots.some((id) => !sameBox(was.get(id)!, now.get(id)!))) {
    const room = roomMaker(roots.map((id) => ({ id, before: was.get(id)!, after: now.get(id)! })));
    room.boxes.forEach((b, i) => now.set(roots[i]!, b));
    point = room.point;
  }

  const nodes = doc.nodes.map((n): DiagramNode => {
    const b = now.get(n.id)!;
    const wrap = fitted.get(n.id)?.wrap;
    if (n.outside && b.w === n.w && b.h === n.h && !wrap) return n;
    if (n.outside) return { ...n, w: Math.round(b.w), h: Math.round(b.h), ...(wrap ? { wrap } : {}) };
    if (sameBox(b, boxOf(n)) && !wrap) return n;
    return { ...n, x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h), ...(wrap ? { wrap } : {}) };
  });
  const zones = doc.zones?.map((z): DiagramZone => {
    const [x1, y1] = point(z.x, z.y);
    const [x2, y2] = point(z.x + z.w, z.y + z.h);
    if (x1 === z.x && y1 === z.y && x2 === z.x + z.w && y2 === z.y + z.h) return z;
    return { ...z, x: Math.round(x1), y: Math.round(y1), w: Math.round(x2 - x1), h: Math.round(y2 - y1) };
  });
  const edges = doc.edges.map((e): DiagramEdge => {
    if (!e.points?.length) return e;
    const points = e.points.map(([x, y]) => point(x, y).map(Math.round) as [number, number]);
    return points.every(([x, y], i) => x === e.points![i]![0] && y === e.points![i]![1]) ? e : { ...e, points };
  });
  return { nodes, edges, ...(zones ? { zones } : {}) };
}
