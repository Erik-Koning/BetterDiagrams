/**
 * tiers.ts — a system of groups set out in rows.
 *
 * The picture people draw of a large system is a few rows of frames: what
 * comes in at the top, what it goes to under that, what is kept at the bottom,
 * each frame holding rows of its own. Ranking the boxes by their lines gives
 * something else (one long run, or a column per hop), because most of what puts
 * two groups in one row is not a line between them.
 *
 * So the rows are found by trying. A frame holds rows, a row holds cells, a
 * cell one member or a few stacked. A quick model of the picture (lines drawn
 * straight, middle to middle) says what an arrangement costs: how far its lines
 * run, how often they cross, what they pass through, whether they run on down
 * and across the page, and how small it all has to be drawn to fit a window.
 * Members are moved about for as long as that pays, every frame at once, so a
 * box in one group stands on the side its lines leave by. Then the rows are
 * given their real sizes and the lines their real routes.
 *
 * The same document always gives the same rows: nothing here is left to chance.
 */
import { canvasModel, layoutGaps, roomForWords, type ArrangeOptions, type CanvasModel, type Cluster, type Member } from "./arrange";
import { acyclicOrder, type PlacedBox } from "./autoplace";
import { LEGIBILITY_WEIGHT, ILLEGIBLE_WEIGHT, READABLE_ZOOM, fitZoom, lintLayout } from "./layout-lint";
import { WIDE_SIDE } from "./geometry";
import { isotonic } from "./isotonic";
import { hasLanes } from "./lanes";
import { cardParentIdsOf, variantGroups } from "./layout-frames";
import { lineWordsRoom } from "./line-ends";
import { besideOutside, standsAside } from "./outside";
import { withHeldSides } from "./relations";
import { END_INSET, settleLines } from "./route-lines";
import { COLLAPSED_SIZE, CONTAINER_KINDS, DEFAULT_FONT_SIZE, levelOnlyEdges, captionReach, hangAbove, hangBelow, type DiagramEdge, type DiagramTemplate } from "./schema";
import type { LayoutSketch } from "./sketch";
import { DEPENDENCY_RELATION } from "./tasks";
import { approxTextWidth } from "./text";

/** Fewer groups than this on a canvas and there are no rows of them to find. */
const LEAST_GROUPS = 2;
/** Boxes and lines past which finding rows takes longer than anybody waits. */
const MOST = 420;

// ─── What a frame holds ──────────────────────────────────────────────────────

interface Item {
  member: Member;
  /** Its size, with the words that hang round it. A frame's is worked out from what it holds. */
  w: number;
  h: number;
  frame?: Frame;
  /** Its top left, in from the frame it is in; and on the canvas. */
  x: number;
  y: number;
  left: number;
  top: number;
  /** No line touches it or anything in it, so nothing but the order it was written in says where it goes. */
  loose?: number;
}

interface Frame {
  cluster: Cluster;
  rows: Item[][][];
  /** How wide each row is, once measured; and all of it, until something in it changes. */
  widths: number[];
  size?: { w: number; h: number };
  /** Everything in it is loose: a list, read in the order it was written. */
  list?: boolean;
  /** The frame this one is in. */
  up?: Frame;
  /** The least width its name needs. */
  name: number;
  inset: { side: number; top: number; bottom: number };
  /** Room above each row but the first, and before each cell but the first, over the usual: for the real sizes only. */
  gapAbove?: number[];
  gapBefore?: number[][];
}

const PADDING = 32;
const HEADER = 56;
/** What a gap is taken to be while rows are being tried. */
const ACROSS = 74;
const DOWN = 74;
const STACK = 34;
/** A cell stacks no more than this. */
const TALLEST_STACK = 3;

/** A line as the model draws it: from the middle of one box to the middle of another. */
interface Link {
  from: Item;
  to: Item;
  /** What it may run through without a word: its own ends, and the frames they are in. */
  own: ReadonlySet<Item>;
  /** It says which way the picture reads. */
  leads: boolean;
  /** An end of it is inside a box that is shut here, so it can't be led round what is in its way. */
  fixed: boolean;
}

/** One canvas's boxes and frames, and the lines between them. */
interface Board {
  root: Frame;
  frames: Frame[];
  /** Every member at every level, frames before what is in them. */
  items: Item[];
  links: Link[];
  /** Room for each line's two ends: see `costOf`. */
  ends: Float64Array;
  /** The usual size of a box: what a line's length is counted in. */
  unit: number;
  /** What somebody said about who stands above or left of whom, for a search that keeps to it. */
  said?: readonly Said[];
}

/** `first` was said to stand over `then`, or before it in a row. */
interface Said {
  first: Item;
  then: Item;
  across: boolean;
  /** Somebody asked for just this, so it isn't given up for anything. */
  held: boolean;
}

function boardOf(doc: DiagramTemplate, model: CanvasModel, containerKinds: readonly string[]): Board | null {
  const frames: Frame[] = [];
  const items: Item[] = [];
  const byMember = new Map<string, Item>();
  const holder = new Map<Item, Item>();
  const containers = new Set(containerKinds);
  const build = (cluster: Cluster, owner?: Item, up?: Frame): Frame => {
    const name = cluster.node?.label ?? cluster.zone?.label ?? "";
    const root = cluster.kind === "root";
    const frame: Frame = {
      cluster,
      rows: [],
      widths: [],
      ...(up ? { up } : {}),
      name: root ? 0 : Math.max(160, Math.min(420, approxTextWidth(name, DEFAULT_FONT_SIZE, "sans") + PADDING * 2)),
      inset: root ? { side: 0, top: 0, bottom: 0 } : { side: PADDING, top: HEADER, bottom: PADDING },
    };
    frames.push(frame);
    for (const m of cluster.members) {
      const n = m.node;
      const folded = !!n?.collapsed && containers.has(n.kind as string);
      const open = !!m.cluster?.members.length && !folded;
      const size = folded
        ? COLLAPSED_SIZE
        : n && !m.cluster
          ? { w: n.w + captionReach(n).left + captionReach(n).right, h: n.h + hangAbove(n) + hangBelow(n) }
          : { w: n?.w ?? m.cluster!.zone!.w, h: n?.h ?? m.cluster!.zone!.h };
      const item: Item = { member: m, w: size.w, h: size.h, x: 0, y: 0, left: 0, top: 0 };
      items.push(item);
      byMember.set(m.id, item);
      if (owner) holder.set(item, owner);
      if (open) item.frame = build(m.cluster!, item, frame);
    }
    return frame;
  };
  const root = build(model.root);
  const leaves = items.filter((i) => !i.frame);
  if (!leaves.length) return null;

  const parentOf = new Map(doc.nodes.map((n) => [n.id, n.parentId]));
  /** The box an end is drawn to: on another canvas, inside a card on this one, it is the card. */
  const itemOf = (id: string): Item | undefined => {
    const guard = new Set<string>();
    for (let at: string | null | undefined = id; at && !guard.has(at); at = parentOf.get(at)) {
      const item = byMember.get(model.leadOf(at));
      if (item) return item;
      guard.add(at);
    }
    return undefined;
  };
  const inside = (id: string): Item | undefined => {
    // A box in a folded group is drawn as that group.
    let at = itemOf(id);
    for (let up = at && holder.get(at); up; up = holder.get(up)) if (!up.frame) at = up;
    return at;
  };
  const links: Link[] = [];
  const levelOnly = levelOnlyEdges(doc);
  const rolledUp = new Set<string>();
  for (const e of doc.edges) {
    // A dependency, and a line only a box's own level shows, isn't drawn here.
    if (e.relation === DEPENDENCY_RELATION || levelOnly.has(e.id)) continue;
    const from = inside(e.source);
    const to = inside(e.target);
    if (!from || !to || from === to) continue;
    const fixed = from.member.id !== e.source || to.member.id !== e.target;
    if (fixed) {
      // Every such line between the same two is drawn as one.
      const pair = `${from.member.id}\u0000${to.member.id}`;
      if (rolledUp.has(pair)) continue;
      rolledUp.add(pair);
    }
    const own = new Set<Item>([from, to]);
    for (const end of [from, to]) for (let up = holder.get(end); up; up = holder.get(up)) own.add(up);
    links.push({ from, to, own, leads: !e.secondary && (e.direction ?? "forward") === "forward", fixed });
  }
  const touched = new Set(links.flatMap((l) => [...l.own]));
  for (const frame of frames) {
    const held = frame.cluster.members.map((m) => byMember.get(m.id)!);
    held.forEach((item, at) => {
      if (!touched.has(item)) item.loose = at;
    });
    frame.list = frame.cluster.kind !== "root" && held.every((i) => i.loose !== undefined && !i.frame);
  }
  const unit = leaves.reduce((sum, i) => sum + (i.w + i.h) / 2, 0) / leaves.length + 30;
  return { root, frames, items, links, ends: new Float64Array(links.length * 4), unit };
}

// ─── Where rows put things ───────────────────────────────────────────────────

// Worked out thousands of times over, so in plain loops.
function heightOf(cell: readonly Item[]): number {
  let h = STACK * (cell.length - 1);
  for (let i = 0; i < cell.length; i += 1) h += cell[i]!.h;
  return h;
}
function widthOf(cell: readonly Item[]): number {
  let w = 0;
  for (let i = 0; i < cell.length; i += 1) if (cell[i]!.w > w) w = cell[i]!.w;
  return w;
}

/** A frame's own size and where in it everything stands, from the inside out. */
function measure(frame: Frame): { w: number; h: number } {
  if (frame.size) return frame.size;
  const { side, top, bottom } = frame.inset;
  const { rows, gapBefore, gapAbove } = frame;
  let wide = 0;
  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r]!;
    let w = 0;
    for (let c = 0; c < row.length; c += 1) {
      const cell = row[c]!;
      for (let i = 0; i < cell.length; i += 1) {
        const item = cell[i]!;
        if (!item.frame) continue;
        const size = measure(item.frame);
        item.w = size.w;
        item.h = size.h;
      }
      w += widthOf(cell) + (c ? (gapBefore?.[r]?.[c] ?? ACROSS) : 0);
    }
    frame.widths[r] = w;
    if (w > wide) wide = w;
  }
  const inner = Math.max(wide, frame.name - side * 2);
  let y = top;
  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r]!;
    if (r) y += gapAbove?.[r] ?? DOWN;
    let tall = 0;
    for (let c = 0; c < row.length; c += 1) tall = Math.max(tall, heightOf(row[c]!));
    let x = side + (inner - (frame.list ? wide : frame.widths[r]!)) / 2;
    for (let c = 0; c < row.length; c += 1) {
      const cell = row[c]!;
      if (c) x += gapBefore?.[r]?.[c] ?? ACROSS;
      const w = widthOf(cell);
      let at = y + (tall - heightOf(cell)) / 2;
      for (let i = 0; i < cell.length; i += 1) {
        const item = cell[i]!;
        item.x = x + (w - item.w) / 2;
        item.y = at;
        at += item.h + STACK;
      }
      x += w;
    }
    y += tall;
  }
  return (frame.size = { w: inner + side * 2, h: Math.max(y + bottom, side ? 120 : 0) });
}

/** Say that a frame's rows are not what they were when it was measured. */
function changed(frame: Frame): void {
  for (let at: Frame | undefined = frame; at; at = at.up) delete at.size;
}

function settle(frame: Frame, left: number, top: number): void {
  for (const row of frame.rows)
    for (const cell of row)
      for (const item of cell) {
        item.left = left + item.x;
        item.top = top + item.y;
        if (item.frame) settle(item.frame, item.left, item.top);
      }
}

// ─── What it costs ───────────────────────────────────────────────────────────

const CROSSING = 9;
const THROUGH_BOX = 26;
/** The same for a line that can't be led round it. */
const THROUGH_FOR_GOOD = 70;
/** A line that passes through a group neither of its ends is in says something that isn't so. */
const THROUGH_GROUP = 14;
const LENGTH = 1.1;
const BACK_UP = 9;
const BACK_LEFT = 4;
const BEND = 0.8;
/** A row with fewer cells than the fullest one in its frame, and a cell with one thing on another: each a little less plain. */
const RAGGED = 0.6;
const STACKED = 1.2;
/** Things no line touches, read in another order than they were written in. */
const OUT_OF_ORDER = 1.6;

/** Each line's two ends, read once: they are gone through for every other line. */
function readEnds({ links, ends }: Board): void {
  for (let i = 0; i < links.length; i += 1) {
    const { from, to } = links[i]!;
    const ax = from.left + from.w / 2;
    const ay = from.top + from.h / 2;
    const bx = to.left + to.w / 2;
    const by = to.top + to.h / 2;
    ends[i * 4] = toward(ax, bx, from.left, from.w);
    ends[i * 4 + 1] = toward(ay, by, from.top, from.h);
    ends[i * 4 + 2] = toward(bx, ax, to.left, to.w);
    ends[i * 4 + 3] = toward(by, ay, to.top, to.h);
  }
}

/** What lines run behind, as `costOf` counts it. */
function throughs(board: Board): number {
  readEnds(board);
  const { links, ends, items } = board;
  let cost = 0;
  links.forEach((l, i) => {
    for (const item of items) {
      if (l.own.has(item) || !passes(ends[i * 4]!, ends[i * 4 + 1]!, ends[i * 4 + 2]!, ends[i * 4 + 3]!, item.left, item.top, item.left + item.w, item.top + item.h)) continue;
      cost += throughCost(l, item);
    }
  });
  return cost;
}

const throughCost = (l: Link, item: Item) => (item.frame ? THROUGH_GROUP : l.fixed ? THROUGH_FOR_GOOD : THROUGH_BOX);

/** Move boxes along their rows, unless that puts a line behind one that it was clear of. */
function keepingClear(board: Board, move: () => void): void {
  const was = board.items.map((i) => i.x);
  const before = throughs(board);
  move();
  settle(board.root, 0, 0);
  if (throughs(board) <= before) return;
  board.items.forEach((i, at) => (i.x = was[at]!));
  settle(board.root, 0, 0);
}

function costOf(board: Board): number {
  const size = measure(board.root);
  settle(board.root, 0, 0);
  const { links, items, unit } = board;
  let cost = 0;
  const zoom = fitZoom(size.w, size.h);
  cost += -Math.log2(zoom) * LEGIBILITY_WEIGHT * 2 + Math.max(0, READABLE_ZOOM - zoom) * ILLEGIBLE_WEIGHT * 0.3;
  cost += Math.sqrt(size.w * size.h) / unit;
  for (const frame of board.frames) {
    let most = 0;
    for (const row of frame.rows) most = Math.max(most, row.length);
    let last = -1;
    for (const row of frame.rows) {
      cost += (most - row.length) * RAGGED;
      for (const cell of row) {
        cost += (cell.length - 1) * STACKED;
        for (const { loose } of cell) {
          if (loose === undefined) continue;
          if (loose < last) cost += OUT_OF_ORDER;
          last = loose;
        }
      }
    }
  }
  if (board.said) cost += departures(board.said);
  const n = links.length;
  const { ends } = board;
  readEnds(board);
  for (let i = 0; i < n; i += 1) {
    const l = links[i]!;
    const { from, to, own } = l;
    const ax = ends[i * 4]!;
    const ay = ends[i * 4 + 1]!;
    const bx = ends[i * 4 + 2]!;
    const by = ends[i * 4 + 3]!;
    // From side to side, not from middle to middle: a big frame's lines are no longer for it.
    const gapX = Math.max(0, from.left - to.left - to.w, to.left - from.left - from.w);
    const gapY = Math.max(0, from.top - to.top - to.h, to.top - from.top - from.h);
    cost += ((gapX + gapY) / unit) * LENGTH;
    // A step sideways as well as along bends the line.
    if (gapX > 0 && gapY > 0) cost += BEND;
    if (l.leads) {
      if (to.top + to.h <= from.top) cost += BACK_UP;
      else if (gapY === 0 && bx < ax) cost += BACK_LEFT;
    }
    const minX = ax < bx ? ax : bx;
    const maxX = ax < bx ? bx : ax;
    const minY = ay < by ? ay : by;
    const maxY = ay < by ? by : ay;
    for (let k = 0; k < items.length; k += 1) {
      const item = items[k]!;
      if (item.left > maxX || item.top > maxY || item.left + item.w < minX || item.top + item.h < minY) continue;
      if (own.has(item) || !passes(ax, ay, bx, by, item.left, item.top, item.left + item.w, item.top + item.h)) continue;
      cost += throughCost(l, item);
    }
    for (let j = i + 1; j < n; j += 1) {
      const cx = ends[j * 4]!;
      const dx = ends[j * 4 + 2]!;
      if ((cx < minX && dx < minX) || (cx > maxX && dx > maxX)) continue;
      const cy = ends[j * 4 + 1]!;
      const dy = ends[j * 4 + 3]!;
      if ((cy < minY && dy < minY) || (cy > maxY && dy > maxY)) continue;
      const o = links[j]!;
      if (o.from === from || o.from === to || o.to === from || o.to === to) continue;
      const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
      if (d1 > 0 === d2 > 0) continue;
      const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
      const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
      if (d3 > 0 !== d4 > 0) cost += CROSSING;
    }
  }
  return cost;
}

/** More than any number of crossings. */
const HELD = 400;
/** Two that were said to be over one another and have changed places; and two that now stand side by side. */
const TURNED_OVER = 26;
const LEVELLED = 9;
/** Two in one row that have changed places, where nothing was said about their order: only ever a tie-break. */
const CHANGED_PLACES = 0.4;
/** Two in one row that no longer are. */
const PARTED = 2;

function departures(said: readonly Said[]): number {
  let cost = 0;
  for (const { first, then, across, held } of said) {
    // Asked for: to the left stays to the left, and over stays over, so that leaving the row is no way round it.
    if (held && (across ? first.left + first.w > then.left : first.top + first.h / 2 >= then.top + then.h / 2)) cost += HELD;
    // Where the groups stand is the shape of the picture, and that is what was asked for.
    const firm = first.frame && then.frame ? TURNED_OVER : 0;
    if (across) {
      if (then.left + then.w <= first.left) cost += firm || CHANGED_PLACES;
      if (first.top + first.h <= then.top || then.top + then.h <= first.top) cost += firm || PARTED;
    } else if (then.top + then.h <= first.top) cost += TURNED_OVER;
    else if (first.top + first.h > then.top) cost += firm || LEVELLED;
  }
  return cost;
}

/** Where along a side a line stands: at its middle, or on a wide one across from what it goes to. */
function toward(middle: number, other: number, low: number, length: number): number {
  if (length < WIDE_SIDE) return middle;
  return Math.min(low + length - END_INSET, Math.max(low + END_INSET, other));
}

/** Whether a straight line passes through a rectangle. */
function passes(ax: number, ay: number, bx: number, by: number, left: number, top: number, right: number, foot: number): boolean {
  const dx = bx - ax;
  const dy = by - ay;
  let from = 0;
  let to = 1;
  if (dx === 0) {
    if (left >= ax || right <= ax) return false;
  } else {
    const a = (left - ax) / dx;
    const b = (right - ax) / dx;
    from = Math.max(from, Math.min(a, b));
    to = Math.min(to, Math.max(a, b));
  }
  if (dy === 0) return top < ay && foot > ay && from < to;
  const a = (top - ay) / dy;
  const b = (foot - ay) / dy;
  return Math.max(from, Math.min(a, b)) < Math.min(to, Math.max(a, b));
}

// ─── Finding the rows ────────────────────────────────────────────────────────

function random(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

/** Which member of a frame stands for each end of a line, for the lines between two of them. */
function linksIn(frame: Frame, board: Board): Array<{ source: string; target: string }> {
  const items = new Map(frame.cluster.members.map((m) => [m.id, m.id]));
  const all = board.items.filter((i) => items.has(i.member.id));
  return board.links.flatMap((l) => {
    const from = all.find((i) => i === l.from || (l.own.has(i) && holds(i, l.from)));
    const to = all.find((i) => i === l.to || (l.own.has(i) && holds(i, l.to)));
    return from && to && from !== to ? [{ source: from.member.id, target: to.member.id }] : [];
  });
}

function holds(item: Item, what: Item): boolean {
  return !!item.frame && item.frame.rows.some((row) => row.some((cell) => cell.some((i) => i === what || holds(i, what))));
}

/** A list in rows of so many, with the words that head it over the rest. */
function inColumns(items: readonly Item[], columns: number): Item[][][] {
  const heads = items.findIndex((i) => i.member.node?.kind !== "text");
  const rows: Item[][][] = items.slice(0, Math.max(0, heads)).map((i) => [[i]]);
  const rest = items.slice(Math.max(0, heads));
  for (let i = 0; i < rest.length; i += columns) rows.push(rest.slice(i, i + columns).map((item) => [item]));
  return rows;
}

/** Where the search starts: each frame's members by how far along the flow they are, `wide` to a row. */
function begin(board: Board, wide: number): void {
  const itemOf = new Map(board.items.map((i) => [i.member.id, i]));
  for (const frame of board.frames) frame.rows = [frame.cluster.members.map((m) => [itemOf.get(m.id)!])];
  for (const frame of board.frames) {
    const ids = frame.cluster.members.map((m) => m.id);
    if (frame.list) {
      frame.rows = inColumns(ids.map((id) => itemOf.get(id)!), Math.min(wide, Math.ceil(Math.sqrt(ids.length))));
      changed(frame);
      continue;
    }
    const links = linksIn(frame, board);
    const order = acyclicOrder(ids, links);
    const rank = new Map(ids.map((id) => [id, 0]));
    for (const id of [...ids].sort((a, b) => order.get(a)! - order.get(b)!)) {
      for (const l of links) if (l.source === id && order.get(l.target)! > order.get(id)!) rank.set(l.target, Math.max(rank.get(l.target)!, rank.get(id)! + 1));
    }
    const rows: Item[][][] = [];
    for (let r = 0; r <= Math.max(0, ...rank.values()); r += 1) {
      const row = ids.filter((id) => rank.get(id) === r);
      for (let i = 0; i < row.length; i += wide) rows.push(row.slice(i, i + wide).map((id) => [itemOf.get(id)!]));
    }
    frame.rows = rows;
    changed(frame);
  }
}

const copyRows = (rows: Item[][][]) => rows.map((row) => row.map((cell) => [...cell]));

/** Take an item out of its frame's rows, closing up the cell and the row it leaves empty. */
function lift(rows: Item[][][], item: Item): void {
  for (let r = 0; r < rows.length; r += 1)
    for (let c = 0; c < rows[r]!.length; c += 1) {
      const at = rows[r]![c]!.indexOf(item);
      if (at < 0) continue;
      rows[r]![c]!.splice(at, 1);
      if (!rows[r]![c]!.length) rows[r]!.splice(c, 1);
      if (!rows[r]!.length) rows.splice(r, 1);
      return;
    }
}

/** One change to one frame's rows. */
function change(rows: Item[][][], next: () => number): void {
  const pick = (n: number) => Math.min(n - 1, Math.floor(next() * n));
  const all = rows.flat(2);
  const kind = next();
  if (kind < 0.5) {
    const item = all[pick(all.length)]!;
    lift(rows, item);
    const how = next();
    if (!rows.length || how < 0.2) rows.splice(pick(rows.length + 1), 0, [[item]]);
    else {
      const row = rows[pick(rows.length)]!;
      const cell = row[pick(row.length)]!;
      if (how < 0.35 && cell.length < TALLEST_STACK && !item.frame && !cell.some((i) => i.frame)) cell.splice(pick(cell.length + 1), 0, item);
      else row.splice(pick(row.length + 1), 0, [item]);
    }
  } else if (kind < 0.85) {
    const a = all[pick(all.length)]!;
    const b = all[pick(all.length)]!;
    for (const row of rows) for (const cell of row) cell.forEach((i, at) => (cell[at] = i === a ? b : i === b ? a : i));
  } else if (kind < 0.93 && rows.length > 1) {
    const [a, b] = [pick(rows.length), pick(rows.length)];
    [rows[a], rows[b]] = [rows[b]!, rows[a]!];
  } else {
    rows[pick(rows.length)]!.reverse();
  }
}

/** Move things about for as long as it pays; what is found is left on the board. */
function search(board: Board, tries: number, seed: number, hot = 14): number {
  const next = random(seed);
  const open = board.frames.filter((f) => f.cluster.members.length > 1);
  // A frame with more in it has more ways to be: it is tried as much oftener.
  const turns = open.flatMap((f) => f.cluster.members.map(() => f));
  let now = costOf(board);
  let best = now;
  let kept = board.frames.map((f) => copyRows(f.rows));
  if (!turns.length) return best;
  const cold = 0.25;
  for (let i = 0; i < tries; i += 1) {
    const heat = hot * (cold / hot) ** (i / tries);
    const frame = turns[Math.floor(next() * turns.length)]!;
    const was = frame.rows;
    if (frame.list) frame.rows = inColumns(was.flat(2), 1 + Math.floor(next() * Math.min(6, frame.cluster.members.length)));
    else change((frame.rows = copyRows(was)), next);
    changed(frame);
    const cost = costOf(board);
    if (cost <= now || next() < Math.exp((now - cost) / heat)) {
      now = cost;
      if (now < best - 1e-9) {
        best = now;
        kept = board.frames.map((f) => copyRows(f.rows));
      }
    } else {
      frame.rows = was;
      changed(frame);
    }
  }
  board.frames.forEach((f, i) => {
    f.rows = kept[i]!;
    changed(f);
  });
  return best;
}

// ─── The real thing ──────────────────────────────────────────────────────────

/** The least a line runs between two boxes side by side, and one over the other; and room for one more line along a gap. */
const LINE_ACROSS = 64;
const LINE_DOWN = 72;
const WORDS_ENDS = 40;
const LANE = 14;
const LANES = 6;

/** The gaps the lines and their words need, for the rows found. */
function roomForLines(board: Board, doc: DiagramTemplate, model: CanvasModel, gap: number): void {
  for (const frame of board.frames) {
    const at = new Map<string, { r: number; c: number; of: number }>();
    frame.rows.forEach((row, r) => row.forEach((cell, c) => cell.forEach((i, s) => at.set(i.member.id, { r, c, of: s }))));
    frame.gapAbove = frame.rows.map(() => gap);
    frame.gapBefore = frame.rows.map((row) => row.map(() => gap));
    const turning = frame.rows.map(() => 0);
    for (const e of doc.edges) {
      const [from, to] = [model.ownerAt(frame.cluster, e.source), model.ownerAt(frame.cluster, e.target)];
      const a = from === null ? undefined : at.get(from);
      const b = to === null ? undefined : at.get(to);
      if (!a || !b || from === to) continue;
      const words = lineWordsRoom(e);
      if (a.r === b.r) {
        const [west, east] = a.c <= b.c ? [a, b] : [b, a];
        if (east.c === west.c + 1) frame.gapBefore[a.r]![east.c] = Math.max(frame.gapBefore[a.r]![east.c]!, LINE_ACROSS, (words.labelW ?? 0) + WORDS_ENDS);
        else if (east.c > west.c) turning[a.r > 0 ? a.r : Math.min(1, frame.rows.length - 1)]! += 1;
        continue;
      }
      const [north, south] = a.r < b.r ? [a, b] : [b, a];
      for (let r = north.r + 1; r <= south.r; r += 1) turning[r]! += 1;
      frame.gapAbove[south.r] = Math.max(frame.gapAbove[south.r]!, LINE_DOWN, (words.labelH ?? 0) + WORDS_ENDS);
    }
    frame.gapAbove = frame.gapAbove.map((g, r) => g + Math.min(LANES, Math.max(0, turning[r]! - 2)) * LANE);
  }
}

/** Frames in one row as tall as each other, and a row of frames as wide as the widest row, unless that leaves one mostly empty. */
const STRETCH = 1.45;

/**
 * Slide each row's cells along it toward what they are joined to, in the room
 * the row has over: a box under the one thing it answers to stands under it.
 */
function straighten(board: Board): void {
  const joined = new Map<Item, Item[]>();
  for (const l of board.links) {
    joined.set(l.from, [...(joined.get(l.from) ?? []), l.to]);
    joined.set(l.to, [...(joined.get(l.to) ?? []), l.from]);
  }
  const leavesOf = (item: Item): Item[] => (item.frame ? [item, ...item.frame.rows.flat(2).flatMap(leavesOf)] : [item]);
  const width = (frame: Frame, item?: Item) => (item ? item.w : Math.max(...frame.rows.flat(2).map((i) => i.x + i.w)));
  const owner = new Map<Frame, Item>();
  for (const i of board.items) if (i.frame) owner.set(i.frame, i);
  for (let pass = 0; pass < 6; pass += 1) {
    for (const frame of pass % 2 ? [...board.frames].reverse() : board.frames) {
      const own = owner.get(frame);
      const [from, to] = [frame.inset.side, width(frame, own) - frame.inset.side];
      const base = own?.left ?? 0;
      for (const [r, row] of (pass % 2 ? [...frame.rows.entries()].reverse() : [...frame.rows.entries()])) {
        const widths = row.map(widthOf);
        const gaps = row.map((_, c) => (c ? (frame.gapBefore?.[r]?.[c] ?? ACROSS) : 0));
        const lead: number[] = [];
        let used = 0;
        row.forEach((_, c) => {
          used += gaps[c]!;
          lead.push(used);
          used += widths[c]!;
        });
        const slack = to - from - used;
        if (slack < 1) continue;
        const wish: number[] = [];
        const weight: number[] = [];
        row.forEach((cell, c) => {
          const here = new Set(cell.flatMap(leavesOf));
          const pulls: number[] = [];
          for (const leaf of here) {
            for (const other of joined.get(leaf) ?? []) {
              if (here.has(other)) continue;
              pulls.push(other.left + other.w / 2 - (leaf.left + leaf.w / 2));
            }
          }
          const now = Math.min(...cell.map((i) => i.x + i.w / 2)) - widths[c]! / 2;
          const move = pulls.length ? pulls.sort((a, b) => a - b)[(pulls.length - 1) >> 1]! / 2 + pulls[pulls.length >> 1]! / 2 : 0;
          wish.push(now + move - lead[c]!);
          weight.push(pulls.length ? 1 : 0.05);
        });
        const placed = isotonic(wish, weight).map((x) => Math.min(from + slack, Math.max(from, x)));
        row.forEach((cell, c) => {
          for (const item of cell) {
            item.x = placed[c]! + lead[c]! + (widths[c]! - item.w) / 2;
            const by = base + item.x - item.left;
            if (by) for (const i of leavesOf(item)) i.left += by;
          }
        });
      }
    }
  }
}

/** How near two boxes' middles are, in box widths, for one to be meant to stand under the other. */
const NEARLY = 0.36;

/** Boxes of one frame that nearly stand in a column are stood in one. */
function lineUp(board: Board): void {
  const owner = new Map<Frame, Item>();
  for (const i of board.items) if (i.frame) owner.set(i.frame, i);
  for (const frame of board.frames) {
    if (frame.rows.length > 1) keepingClear(board, () => columnsIn(frame, owner.get(frame)));
  }
}

function columnsIn(frame: Frame, own: Item | undefined): void {
  const from = frame.inset.side;
  const to = (own ? own.w : Math.max(...frame.rows.flat(2).map((i) => i.x + i.w))) - frame.inset.side;
  const cells = frame.rows.flatMap((row, r) => row.map((cell, c) => ({ cell, r, c, w: widthOf(cell), at: Math.min(...cell.map((i) => i.x + i.w / 2)) })));
  const columns: Array<Array<(typeof cells)[number]>> = [];
  for (const cell of [...cells].sort((a, b) => a.at - b.at)) {
    const last = columns[columns.length - 1];
    const near = last && cell.at - last[0]!.at <= Math.min(cell.w, last[0]!.w) * NEARLY && !last.some((o) => o.r === cell.r);
    if (near) last.push(cell);
    else columns.push([cell]);
  }
  const wanted = new Map(columns.flatMap((column) => {
    const mean = column.reduce((sum, o) => sum + o.at, 0) / column.length;
    return column.map((o) => [o.cell, { x: mean, weight: column.length > 1 ? 1 : 0.2 }] as const);
  }));
  frame.rows.forEach((row, r) => {
    const lead: number[] = [];
    let used = 0;
    row.forEach((cell, c) => {
      used += c ? (frame.gapBefore?.[r]?.[c] ?? ACROSS) : 0;
      lead.push(used);
      used += widthOf(cell);
    });
    const slack = to - from - used;
    if (slack < 0) return;
    const placed = isotonic(row.map((cell, c) => wanted.get(cell)!.x - widthOf(cell) / 2 - lead[c]!), row.map((cell) => wanted.get(cell)!.weight));
    row.forEach((cell, c) => {
      const x = Math.min(from + slack, Math.max(from, placed[c]!)) + lead[c]!;
      for (const item of cell) item.x = x + (widthOf(cell) - item.w) / 2;
    });
  });
}

/** Stretch the frames of a row to one height, and to fill the row's width, moving what is in them apart to suit. */
function fill(frame: Frame, w: number): void {
  const { side } = frame.inset;
  const inner = w - side * 2;
  frame.rows.forEach((row, r) => {
    const framed = row.filter((cell) => cell.length === 1 && cell[0]!.frame).map((cell) => cell[0]!);
    if (!framed.length) return;
    const gaps = row.reduce((sum, _, c) => sum + (c ? (frame.gapBefore?.[r]?.[c] ?? ACROSS) : 0), 0);
    const used = row.reduce((sum, cell) => sum + widthOf(cell), 0) + gaps;
    const wide = framed.reduce((sum, i) => sum + i.w, 0);
    const more = framed.length === row.length ? Math.min(inner - used, wide * (STRETCH - 1)) : 0;
    const tall = Math.max(...row.map(heightOf));
    const head = Math.min(...framed.map((i) => i.y + i.h / 2)) - tall / 2;
    for (const item of framed) {
      const to = { w: item.w + Math.max(0, more) * (item.w / wide), h: tall <= item.h * STRETCH ? tall : item.h };
      const extra = { w: to.w - item.w, h: to.h - item.h };
      item.w = to.w;
      item.h = to.h;
      if (extra.h > 0) item.y = head + (tall - to.h) / 2;
      spreadIn(item.frame!, extra);
    }
    // The cells stand along the row again at their new widths.
    const now = row.reduce((sum, cell) => sum + widthOf(cell), 0) + gaps;
    let x = side + (inner - now) / 2;
    row.forEach((cell, c) => {
      if (c) x += frame.gapBefore?.[r]?.[c] ?? ACROSS;
      const cw = widthOf(cell);
      for (const item of cell) item.x = x + (cw - item.w) / 2;
      x += cw;
    });
  });
  for (const item of frame.rows.flat(2)) if (item.frame) fill(item.frame, item.w);
}

/** More room in a frame goes between its rows and round them, evenly. */
function spreadIn(frame: Frame, extra: { w: number; h: number }): void {
  const step = extra.h / (frame.rows.length + 1);
  frame.rows.forEach((row, r) => {
    for (const item of row.flat()) {
      item.x += extra.w / 2;
      item.y += step * (r + 1);
    }
  });
}

/** How many changes are tried: fewer for a board where each costs more to work out. */
const WORK = 60e6;
const LEAST_TRIES = 1500;
const MOST_TRIES = 16000;
/** A handful of boxes has only so many ways to stand. */
const TRIES_EACH = 800;
/** How many boxes there are to a row where each search starts. */
const STARTS = [4, 3, 5, 2];

/**
 * The document with every canvas in scope that has groups on it set out in
 * rows and every other as it is; or null where there is none, where it is too
 * large, or where something on it is locked, which rows can't be made round.
 */
export function tiersLayout(template: DiagramTemplate, options: ArrangeOptions = {}): DiagramTemplate | null {
  if (standsAside(template)) {
    let found = false;
    const laid = besideOutside(
      template,
      options.frames,
      (doc, frames) => {
        const done = tiersLayout(doc, { ...options, frames });
        if (done) found = true;
        return done ?? doc;
      },
      options.containerKinds,
    );
    return found ? laid : null;
  }
  const containerKinds = options.containerKinds ?? CONTAINER_KINDS;
  if (template.nodes.length + template.edges.length > MOST) return null;
  const canvases: Array<string | null> =
    options.frames === "all" ? [null, ...cardParentIdsOf(template, containerKinds)] : [typeof options.frames === "object" ? options.frames.drill : null];
  let doc: DiagramTemplate | null = null;
  for (const frame of canvases) doc = onCanvas(doc ?? template, frame, options, containerKinds) ?? doc;
  return doc;
}

function onCanvas(template: DiagramTemplate, frame: string | null, options: ArrangeOptions, containerKinds: readonly string[]): DiagramTemplate | null {
  const frames = frame === null ? ("root" as const) : { drill: frame };
  const sized = roomForWords(template, { ...options, containerKinds, frames });
  const model = canvasModel(sized, frame, containerKinds);
  const clusters = [...model.clusters.values()];
  if (clusters.filter((c) => c.kind !== "root" && c.members.length).length < LEAST_GROUPS) return null;
  if (clusters.some((c) => c.members.some((m) => m.pinned))) return null;
  const board = boardOf(sized, model, containerKinds);
  if (!board) return null;
  const best = bestDrawn(sized, board, model, frame, options, containerKinds, STARTS.map((wide) => () => begin(board, wide)));
  return options.draft ? best.doc : settleLines(best.placed, { containerKinds, frames });
}

/** The search run from each start, and the best of what it finds, as drawn. */
function bestDrawn(
  sized: DiagramTemplate,
  board: Board,
  model: CanvasModel,
  frame: string | null,
  options: ArrangeOptions,
  containerKinds: readonly string[],
  starts: ReadonlyArray<() => void>,
  hot?: number,
): { cost: number; placed: DiagramTemplate; doc: DiagramTemplate } {
  const frames = frame === null ? ("root" as const) : { drill: frame };
  const { links, items } = board;
  const each = (links.length * links.length) / 2 + links.length * items.length + items.length * 6 + (board.said?.length ?? 0);
  const tries = Math.min(MOST_TRIES, Math.max(LEAST_TRIES, Math.round(WORK / each)), items.length * TRIES_EACH);
  const { nodeGap } = layoutGaps(sized, options);
  const seen = new Set<string>();
  let best: { cost: number; placed: DiagramTemplate; doc: DiagramTemplate } | null = null;
  // The model is a sketch of the picture, so each of the best it finds is drawn, and the drawings compared.
  for (const [i, start] of starts.entries()) {
    start();
    search(board, tries, 7919 * (i + 1), hot);
    const key = board.frames.map((f) => f.rows.map((row) => row.map((cell) => cell.map((item) => item.member.id).join("+")).join(" ")).join("/")).join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    roomForLines(board, sized, model, nodeGap);
    for (const f of board.frames) changed(f);
    const size = measure(board.root);
    fill(board.root, size.w);
    settle(board.root, 0, 0);
    keepingClear(board, () => straighten(board));
    lineUp(board);
    const placed = write(sized, board, frame);
    const doc = settleLines(placed, { containerKinds, frames, draft: true });
    const { cost } = lintLayout(doc, { containerKinds, frames });
    if (!best || cost < best.cost) best = { cost, placed, doc };
    for (const f of board.frames) delete f.gapAbove, delete f.gapBefore;
  }
  return best!;
}

// ─── Rows somebody else said ─────────────────────────────────────────────────

/** Rows whose order from left to right was asked for, by the frame they are in (as a sketch keys them) and their number from the top. */
export type RowsInOrder = Readonly<Record<string, readonly number[]>>;

/** How freely what was said is moved about in: enough to change places in a row, not to start again. */
const WARM = 7;
/** How many times over it is tried. */
const RETRIES = 3;

/**
 * One canvas arranged as `sketch` says from top to bottom, with what stands
 * side by side put in the order that keeps its lines from crossing. A person,
 * or a model, knows what belongs above what; which of six boxes in a row goes
 * first is a sum. Groups keep their places: they are the shape of the picture.
 * `ordered` says which rows of which frame keep their order from left to right
 * as well, by their number from the top.
 *
 * Null where there is nothing to do it with: a frame the sketch leaves as it
 * is, lanes, trees, a locked box, or more than can be searched while somebody
 * waits.
 */
export function rowsUntangled(
  template: DiagramTemplate,
  sketch: LayoutSketch,
  frame: string | null,
  ordered: RowsInOrder,
  options: ArrangeOptions = {},
): { cost: number; template: DiagramTemplate } | null {
  const containerKinds = options.containerKinds ?? CONTAINER_KINDS;
  if (template.nodes.length + template.edges.length > MOST || hasLanes(template) || standsAside(template)) return null;
  const frames = frame === null ? ("root" as const) : { drill: frame };
  const sized = roomForWords(template, { ...options, containerKinds, frames });
  const model = canvasModel(sized, frame, containerKinds);
  if ([...model.clusters.values()].some((c) => c.members.some((m) => m.pinned))) return null;
  const board = boardOf(sized, model, containerKinds);
  if (!board || !board.links.length) return null;

  const itemOf = new Map(board.items.map((i) => [i.member.id, i]));
  const said: Said[] = [];
  const rowsOf = new Map<Frame, Item[][][]>();
  for (const f of board.frames) {
    const { cluster } = f;
    const key = cluster.kind === "root" ? (frame ?? "") : (cluster.node?.id ?? cluster.zone!.id);
    const grid = sketch[key];
    if (!grid) {
      // It is to stay as somebody arranged it, and this would arrange it.
      if (cluster.members.length > 1) return null;
      continue;
    }
    const areas = new Map<Item, { top: number; bottom: number; left: number; right: number }>();
    grid.forEach((row, r) =>
      row.forEach((id, c) => {
        const member = id === null ? undefined : cluster.members.find((m) => m.id === id || m.id === `zone:${id.replace(/^zone:/, "")}`);
        const item = member && itemOf.get(member.id);
        if (!item) return;
        const area = areas.get(item);
        if (!area) areas.set(item, { top: r, bottom: r, left: c, right: c });
        else (area.bottom = Math.max(area.bottom, r)), (area.left = Math.min(area.left, c)), (area.right = Math.max(area.right, c));
      }),
    );
    const kept = ordered[key] ?? [];
    const drawn = [...areas];
    for (const [first, a] of drawn)
      for (const [then, b] of drawn) {
        const across = a.right < b.left && a.top <= b.bottom && b.top <= a.bottom;
        if (across) said.push({ first, then, across, held: kept.some((r) => r >= Math.max(a.top, b.top) && r <= Math.min(a.bottom, b.bottom)) });
        else if (a.bottom < b.top) said.push({ first, then, across, held: kept.some((r) => (r >= a.top && r <= a.bottom) || (r >= b.top && r <= b.bottom)) });
      }
    // It is a list to the search only where nobody said how it goes.
    delete f.list;
    for (const m of cluster.members) delete itemOf.get(m.id)!.loose;
    const missing = cluster.members.map((m) => itemOf.get(m.id)!).filter((i) => !areas.has(i));
    rowsOf.set(f, [...rowsInGrid(drawn), ...(missing.length ? [missing.map((i) => [i])] : [])]);
  }
  board.said = said;
  const start = () => {
    begin(board, STARTS[0]!);
    for (const [f, rows] of rowsOf) (f.rows = copyRows(rows)), changed(f);
  };
  const { cost, placed, doc } = bestDrawn(sized, board, model, frame, options, containerKinds, Array.from({ length: RETRIES }, () => start), WARM);
  return { cost, template: options.draft ? doc : settleLines(placed, { containerKinds, frames }) };
}

/** A grid's cells as rows of cells: what spans several rows makes one row of them, with what stands beside it stacked. */
function rowsInGrid(areas: ReadonlyArray<[Item, { top: number; bottom: number; left: number; right: number }]>): Item[][][] {
  const rows: Item[][][] = [];
  const rest = [...areas].sort(([, a], [, b]) => a.top - b.top || a.left - b.left);
  while (rest.length) {
    // Everything that reaches into the rows this one covers, however far down that goes.
    let foot = rest[0]![1].bottom;
    let n = 1;
    while (n < rest.length && rest[n]![1].top <= foot) foot = Math.max(foot, rest[n++]![1].bottom);
    const cells: Array<{ left: number; right: number; items: Item[] }> = [];
    for (const [item, a] of rest.splice(0, n).sort(([, a], [, b]) => a.left - b.left)) {
      const cell = cells.find((c) => a.left <= c.right && c.left <= a.right);
      if (!cell) cells.push({ left: a.left, right: a.right, items: [item] });
      else {
        cell.items.push(item);
        cell.right = Math.max(cell.right, a.right);
      }
    }
    const topOf = new Map(areas.map(([item, a]) => [item, a.top]));
    rows.push(cells.map((c) => c.items.sort((a, b) => topOf.get(a)! - topOf.get(b)!)));
  }
  return rows;
}

function write(sized: DiagramTemplate, board: Board, frame: string | null): DiagramTemplate {
  const origin = frame === null ? { x: 0, y: 0 } : { x: PADDING, y: HEADER };
  const boxes = new Map<string, Partial<PlacedBox>>();
  const zones = new Map<string, { x: number; y: number; w: number; h: number }>();
  for (const item of board.items) {
    const { node, cluster } = item.member;
    const size = item.frame ? { w: Math.round(item.w), h: Math.round(item.h) } : {};
    if (!node) {
      zones.set(cluster!.zone!.id, { x: Math.round(origin.x + item.left), y: Math.round(origin.y + item.top), w: Math.round(item.w), h: Math.round(item.h) });
      continue;
    }
    // A group's members are placed from its corner; everything else, a zone's too, from the canvas's.
    const inGroup = !!node.parentId && node.parentId !== frame;
    const [x, y] = inGroup ? [item.x, item.y] : [origin.x + item.left, origin.y + item.top];
    const hang = cluster ? { x: 0, y: 0 } : { x: captionReach(node).left, y: hangAbove(node) };
    boxes.set(item.member.id, { x: Math.round(x + hang.x), y: Math.round(y + hang.y), ...size });
  }
  const variantOf = variantGroups(sized);
  const ends = new Map(sized.nodes.map((n) => [n.id, n]));
  return {
    ...sized,
    nodes: sized.nodes.map((n) => ({ ...n, ...boxes.get(variantOf.get(n.id) ?? n.id) })),
    // Every route, and every side an arrangement chose, was for boxes that have moved.
    edges: sized.edges.map((e): DiagramEdge => {
      if (!boxes.has(variantOf.get(e.source) ?? e.source) && !boxes.has(variantOf.get(e.target) ?? e.target)) return e;
      const { points: _stale, ...rest } = e;
      if (rest.start?.auto) delete rest.start;
      if (rest.end?.auto) delete rest.end;
      return withHeldSides(rest, ends);
    }),
    ...(sized.zones ? { zones: sized.zones.map((z) => ({ ...z, ...zones.get(z.id) })) } : {}),
  };
}
