/**
 * hierarchy.ts — a diagram as a hierarchy: what everything goes through.
 *
 * An architecture canvas shows where things are and every line between them.
 * This derives the other picture people draw of the same system, the one that
 * reads like an org chart: the app on top, a faint arrow down to the layer
 * under it, and each layer drawn as WIDE as everything that can only be
 * reached through it. A connector API that is the one way in to nine
 * services is a bar across all nine; the nine sit under it and fill it.
 *
 * It is derived from the document as it is — `nodes`, `edges`, `parentId`,
 * `kind` — and nothing is written back. There is no key to author for it and
 * nothing about it in the system prompt: any diagram has this view.
 *
 * How a level becomes a hierarchy:
 *
 *   1. The level. A node's children are its next level down, so the view is
 *      of one level at a time, like the canvas: the top one, or the inside of
 *      `focusId`. A group draws its members on its own level, so here it is a
 *      frame round their hierarchy, and a line to anything inside a card is a
 *      line to the card.
 *   2. Who is above whom. A line runs from what uses to what is used, so its
 *      source is above its target. A line that closes a loop, and one marked
 *      `secondary`, doesn't decide that.
 *   3. Width. A cell's DOMINATOR is the last thing every way in to it passes
 *      through; a cell spans all the cells it dominates. What two branches
 *      share — a database two services write to — is dominated by what is
 *      above both, and sits on a shelf under exactly the branches that reach
 *      it.
 *   4. Arrows. A line is drawn as an arrow only where it can run straight
 *      down from its source to its target with nothing in between. The layout
 *      makes room for that where it can; where it can't, the line is not
 *      drawn rather than drawn through a cell it has nothing to do with.
 *   5. Lines to a group. A line drawn to a group, or from one, speaks for
 *      everything in it, so it is always drawn, and from the element itself
 *      rather than from the frame that is in: straight down where it can be
 *      (a member of a frame keeps a lane out of it for one), else the way
 *      round what is in between — `hierarchy-route.ts`.
 *   6. People. Someone who uses the system stands beside it, not in it.
 *   7. What is outside. A level is a part of something: what sends into it
 *      stands in a grey row above it and what it sends to in one below,
 *      round a frame of the level — the elements the diagram's drilled
 *      canvas draws as ghosts.
 *
 * Two readings of the same level. By default the view keeps what shapes the
 * hierarchy: notes, what nothing connects to and the lines no arrow could
 * carry are left out, and a level too big to read folds its deepest detail
 * away behind the cell above it, a drill away (`below`), the way a card's own
 * children already are. `showAll` leaves nothing out and folds nothing.
 */
import { ACTOR_KIND } from "./c4";
import {
  ANNOTATION_KINDS,
  BOUNDARY_NODE_PREFIX,
  CONTAINER_KINDS,
  POINT_KINDS,
  closedContainers,
  hiddenInline,
  visibleAnchor,
  visibleElements,
  type DiagramNode,
  type DiagramTemplate,
} from "./schema";
import { routeRound, type Route, type RouteBox, type RoutePoint } from "./hierarchy-route";
import { titleWidthBound } from "./text";
import { topicsOf, treesOf } from "./trees";

// ─── What a caller sets ──────────────────────────────────────────────────────

/** The sizes the view is drawn at, in pixels. */
export interface HierarchyMetrics {
  /** How tall a cell is. */
  cellHeight: number;
  /** The narrowest and the widest a cell is made for its own name; a cell with more under it is wider. */
  cellMinWidth: number;
  cellMaxWidth: number;
  /** Between two cells side by side. */
  gap: number;
  /** Between a cell and what is under it: the room an arrow is drawn in. */
  rowGap: number;
  /** Between a frame and what it holds, and the room its name takes at the top. */
  framePad: number;
  frameHeader: number;
  /** The room left beside a cell's own children for an arrow that goes past them. */
  lane: number;
  /** Between the rows of a wrapped run of cells that have nothing under them. */
  gridGap: number;
  /** How many such cells sit in a row before the run wraps. */
  perRow: number;
  /** Someone beside the hierarchy: their size, and how far from it they stand. */
  actorWidth: number;
  actorHeight: number;
  actorGap: number;
}

export const HIERARCHY_METRICS: Readonly<HierarchyMetrics> = {
  cellHeight: 56,
  cellMinWidth: 116,
  cellMaxWidth: 240,
  gap: 10,
  rowGap: 28,
  framePad: 12,
  frameHeader: 30,
  lane: 30,
  gridGap: 8,
  perRow: 8,
  actorWidth: 104,
  actorHeight: 76,
  actorGap: 56,
};

/** How many cells a level shows before its deepest detail is folded away. */
export const HIERARCHY_MAX_CELLS = 36;

export interface HierarchyOptions {
  /** The node whose inside is shown. Absent or null, the top level. */
  focusId?: string | null;
  /**
   * Cells stepped into below that level, outermost first: each names a cell
   * whose `below` was folded away, and the view is of it and what is under it.
   */
  below?: readonly string[];
  /** Leave nothing out and fold nothing: every element and every line of the level. */
  showAll?: boolean;
  /**
   * How many cells a level shows before folding — `HIERARCHY_MAX_CELLS`.
   * At least 4; `Infinity` never folds. Ignored with `showAll`.
   */
  maxCells?: number;
  /** Kinds that frame their children on the same level. Defaults to CONTAINER_KINDS. */
  containerKinds?: readonly string[];
  /** Kinds that are notes, not elements. Defaults to ANNOTATION_KINDS. */
  annotationKinds?: readonly string[];
  /** Kinds that are the loose end of an arrow. Defaults to POINT_KINDS. */
  pointKinds?: readonly string[];
  /** Kinds that are people, who stand beside the hierarchy. Defaults to `["actor"]`. */
  actorKinds?: readonly string[];
  /**
   * Draw what is outside the level that its lines cross to: in grey, what
   * sends into it in a row above and what it sends to in a row below, round a
   * frame of the level — the elements the diagram's drilled canvas draws as
   * ghosts. Defaults to true. The top level has no outside; a fold's outside
   * is the rest of its level as well.
   */
  context?: boolean;
  metrics?: Partial<HierarchyMetrics>;
  /**
   * Elements to draw even when nothing connects them, which the default
   * reading would leave out: a box just added in the hierarchy, not wired to
   * anything yet, stays where it was made. Without `showAll`, it is a cell
   * of the level like any other, ordered with the cells at the top.
   */
  keep?: readonly string[];
  /**
   * Keep `focusId` as the level even when nothing is inside it yet: a box
   * whose inside is being started, shown empty and ready for its first box.
   * Otherwise a focus with nothing inside shows the level it sits on.
   */
  openEmpty?: boolean;
}

// ─── What comes back ─────────────────────────────────────────────────────────

/**
 * `cell` is an element of the hierarchy, `frame` a group drawn round its
 * members, `actor` someone beside it, and `loose` what nothing connects to,
 * set in a row under it when everything is shown. `context` is an element
 * outside the level that one of its lines crosses to, and `boundary` the
 * frame round the level that those lines cross.
 */
export type HierarchyRole = "cell" | "frame" | "actor" | "loose" | "context" | "boundary";

export interface HierarchyCell {
  /**
   * The document node's id. A `boundary` is `boundary:` and the id of the
   * level it frames, or of the fold stepped into.
   */
  id: string;
  role: HierarchyRole;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
  kind: string;
  icon: string;
  description: string;
  /**
   * Where a `boundary` writes its name along its top edge: from `x` (from its
   * own left) in at most `w`, clear of the lines that cross in there.
   */
  labelSpan?: { x: number; w: number };
  /** The node's own colours, when it has them: its accent and its background. */
  color?: string;
  fillColor?: string;
  status?: string;
  /** The frame this sits in. */
  frameId?: string;
  /** How many frames deep it sits: 0 on the level itself. */
  depth: number;
  /** How many elements are a level down inside it — a card's own detail, or a group folded shut. Drill in by focusing it. */
  inside?: number;
  /** How many cells under it were folded away. Step in by adding its id to `below`. */
  below?: number;
  /**
   * An actor's side of the hierarchy; an outside element's side of the level:
   * `top` for what sends into it, `bottom` for what only it sends to.
   */
  side?: "left" | "right" | "top" | "bottom";
}

/**
 * `spine` is a line with a clear run between its two cells — straight, or for
 * a line to or from a group, with the turns that take it round what is in the
 * way — `actor` one to or from someone beside the hierarchy, `context` one across the
 * level's edge to or from an element outside it, and `cross` any other,
 * drawn only when everything is shown.
 */
export type HierarchyLinkKind = "spine" | "actor" | "context" | "cross";

export interface HierarchyLink {
  id: string;
  /** The cells it is drawn between, which may be the frames or folds its ends are in. */
  from: string;
  to: string;
  kind: HierarchyLinkKind;
  /** Where it runs, from `from` to `to`. Three points and `curve` is a curve through a control point. */
  points: Array<[number, number]>;
  curve?: true;
  /** Which ends have a head: `end` unless the document says otherwise, or lines run both ways. */
  heads: "end" | "both" | "none";
  /** The document's edges it stands for. */
  edgeIds: string[];
  /** What the line says, when it stands for one edge that says something. */
  label?: string;
}

export interface HierarchyView {
  /** The level shown, as resolved: null for the top one. */
  focusId: string | null;
  /** The folds stepped into, as resolved. */
  below: string[];
  showAll: boolean;
  width: number;
  height: number;
  cells: HierarchyCell[];
  links: HierarchyLink[];
  /**
   * The cell that draws each element, by document node id: its own, or the
   * card, folded group or fold it is inside — so a caller can find any node
   * of the level, or below it, on the picture. What the view left out has none.
   */
  cellOf: Record<string, string>;
  /**
   * What this reading of the level leaves out, for a caller to say so: the
   * notes, the elements nothing connects to, how many cells were folded away
   * below another, the edges no arrow carries (never one to or from a group
   * that is drawn), and the outside elements past
   * the `perRow` a side of the level shows. Empty with `showAll`, which
   * leaves nothing out.
   */
  hidden: { notes: string[]; unconnected: string[]; folded: number; edges: string[]; outside: string[] };
}

// ─── The level ───────────────────────────────────────────────────────────────

/** One element of the level, as the view holds it while it works. */
interface Unit {
  id: string;
  node: DiagramNode;
  /** What a frame holds. Drawn inside it while `open`. */
  members: Unit[];
  open: boolean;
  frame: Unit | null;
  depth: number;
  inside: number;
  below: number;
}

/** A line of the level, between two of its units. */
interface Line {
  s: string;
  t: string;
  ids: string[];
  secondary: boolean;
  heads: "end" | "both" | "none";
  label: string;
  /** Which of its ends the document puts on a group itself, not on something in one. */
  fromGroup?: boolean;
  toGroup?: boolean;
}

/** A line that is always drawn: one of its ends is a group. */
const meetsGroup = (line: Line): boolean => line.fromGroup === true || line.toGroup === true;

/**
 * Icons that are a person. A `client` wearing one, with nothing pointing at
 * it, is a user drawn the way documents drew one before `actor` existed.
 */
const PERSON_ICONS: ReadonlySet<string> = new Set(["user", "users", "actor", "admin", "guest", "developer", "headset", "badge"]);

const EPS = 0.5;
/** The narrowest clear stretch an arrow is drawn down, and how far apart two arrows side by side are kept. */
const MIN_CHANNEL = 12;
const ARROW_APART = 14;
/** A way round with more turns than this is harder to follow than an arrow out of the frame. */
const MOST_TURNS = 4;

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Every unit under a list, frames before what they hold; `open` only walks what is drawn. */
function walk(list: readonly Unit[], visit: (unit: Unit) => void, onlyOpen = false): void {
  for (const unit of list) {
    visit(unit);
    if (!onlyOpen || unit.open) walk(unit.members, visit, onlyOpen);
  }
}

/** How many cells a unit draws: itself and, while it is an open frame, what it holds. */
function sizeOf(unit: Unit): number {
  let total = 1;
  if (unit.open) for (const member of unit.members) total += sizeOf(member);
  return total;
}

// ─── Who is above whom ───────────────────────────────────────────────────────

/** The structure of one graph: its lines with the loops taken out, and what dominates what. */
interface Analysis {
  ids: string[];
  out: Map<string, string[]>;
  inn: Map<string, string[]>;
  /** The last vertex every way in passes through; null when there is none. */
  idom: Map<string, string | null>;
  /** What each vertex dominates directly, in vertex order. `null` holds the tops. */
  kids: Map<string | null, string[]>;
}

/**
 * `entered` is what a line from outside the graph comes down to — a frame's
 * member that something above the frame points at. That line is a way in too,
 * so nothing inside the frame dominates what it reaches.
 */
function analyse(
  ids: readonly string[],
  pairs: ReadonlyArray<readonly [string, string]>,
  entered: ReadonlySet<string> = new Set(),
): Analysis {
  const index = new Map(ids.map((id, i) => [id, i]));
  const out = new Map<string, string[]>(ids.map((id) => [id, []]));
  const known = new Set<string>();
  for (const [s, t] of pairs) {
    if (s === t || !index.has(s) || !index.has(t)) continue;
    const key = `${s}\u0000${t}`;
    if (known.has(key)) continue;
    known.add(key);
    out.get(s)!.push(t);
  }
  for (const list of out.values()) list.sort((a, b) => index.get(a)! - index.get(b)!);

  // Take the loops out. Walking down from what nothing points at, a line back
  // to something still being walked closes a loop: it stays a line of the
  // document, but it doesn't put its target under its source. Starting from
  // the entry points is what makes the way IN to a loop its top.
  const entering = new Map(ids.map((id) => [id, 0]));
  for (const list of out.values()) for (const t of list) entering.set(t, entering.get(t)! + 1);
  const state = new Map<string, 1 | 2>();
  const starts = [
    ...ids.filter((id) => !entering.get(id)),
    ...ids.filter((id) => entering.get(id) && entered.has(id)),
    ...ids.filter((id) => entering.get(id) && !entered.has(id)),
  ];
  for (const start of starts) {
    if (state.has(start)) continue;
    const stack: Array<{ id: string; next: number }> = [{ id: start, next: 0 }];
    state.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const list = out.get(top.id)!;
      if (top.next >= list.length) {
        state.set(top.id, 2);
        stack.pop();
        continue;
      }
      const target = list[top.next];
      const seen = state.get(target);
      if (seen === 1) {
        list.splice(top.next, 1);
        continue;
      }
      top.next += 1;
      if (!seen) {
        state.set(target, 1);
        stack.push({ id: target, next: 0 });
      }
    }
  }

  const inn = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const id of ids) for (const t of out.get(id)!) inn.get(t)!.push(id);

  // Sources first, each vertex after everything that points at it.
  const waiting = new Map(ids.map((id) => [id, inn.get(id)!.length]));
  const order = ids.filter((id) => !waiting.get(id));
  for (let i = 0; i < order.length; i++) {
    for (const t of out.get(order[i])!) {
      waiting.set(t, waiting.get(t)! - 1);
      if (!waiting.get(t)) order.push(t);
    }
  }

  // Dominators of an acyclic graph, in that order: a vertex is dominated by
  // the nearest thing that dominates everything pointing at it.
  const idom = new Map<string, string | null>();
  const depth = new Map<string, number>();
  const common = (a: string | null, b: string | null): string | null => {
    while (a !== b) {
      if (a === null || b === null) return null;
      if (depth.get(a)! >= depth.get(b)!) a = idom.get(a) ?? null;
      else b = idom.get(b) ?? null;
    }
    return a;
  };
  for (const id of order) {
    const preds = inn.get(id)!;
    let dom: string | null = preds.length && !entered.has(id) ? preds[0] : null;
    for (let i = 1; i < preds.length && dom !== null; i++) dom = common(dom, preds[i]);
    idom.set(id, dom);
    depth.set(id, dom === null ? 1 : depth.get(dom)! + 1);
  }

  const kids = new Map<string | null, string[]>();
  for (const id of ids) push(kids, idom.get(id) ?? null, id);
  return { ids: [...ids], out, inn, idom, kids };
}

/** Everything a vertex dominates, at any depth. */
function dominated(a: Analysis, id: string): string[] {
  const found: string[] = [];
  const queue = [...(a.kids.get(id) ?? [])];
  for (let i = 0; i < queue.length; i++) {
    found.push(queue[i]);
    queue.push(...(a.kids.get(queue[i]) ?? []));
  }
  return found;
}

function dominates(a: Analysis, above: string, id: string): boolean {
  let cursor = a.idom.get(id) ?? null;
  while (cursor !== null) {
    if (cursor === above) return true;
    cursor = a.idom.get(cursor) ?? null;
  }
  return false;
}

// ─── Laying a graph out ──────────────────────────────────────────────────────

/** A rectangle of the layout, before it is a cell: where it is inside the block being built. */
interface Item {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  frame: boolean;
  /** In a wrapped run: the cell the run sits under ("" at the top), and its row. */
  run?: string;
  row?: number;
}

interface Block {
  w: number;
  h: number;
  items: Item[];
}

type BandItem =
  | { type: "block"; id: string }
  | { type: "run"; ids: string[]; cols: number }
  /** Room for an arrow to run down: past the owner's children, or, `for` a shelf, down to it. */
  | { type: "lane"; for?: string };

/** The key a lane kept for a shelf is known by among a band's extents. */
const laneKey = (shelf: string) => `\u0000lane\u0000${shelf}`;

/** What sits under one vertex: its own children in a row, and the shelves several of them share. */
interface Band {
  owner: string | null;
  items: BandItem[];
  /** Each item's width, wide enough for every shelf under it. */
  widths: number[];
  total: number;
  /** Shelves by how many steps down they are, nearest first. */
  shelves: string[][];
  /** Which of the band's vertices each shelf sits under. */
  feeders: Map<string, string[]>;
}

/** One graph being laid out — the level's own, or the inside of a frame. */
interface Graph {
  a: Analysis;
  /**
   * In a frame: the members a line to a group goes down and out of the frame
   * from, each with how far along the frame what it goes to sits (`alongOf`).
   */
  leaving: ReadonlyMap<string, Array<number | null>>;
  /** Inside a frame: what a line from above the frame comes down to, where that is a way in. */
  entered: ReadonlySet<string>;
  units: Map<string, Unit>;
  natural: Map<string, number>;
  bands: Map<string | null, Band | null>;
}

type Span = [number, number];

function shift(items: readonly Item[], dx: number, dy: number): Item[] {
  return items.map((item) => ({ ...item, x: item.x + dx, y: item.y + dy }));
}

/**
 * Siblings in the order the canvas has them: left to right when they are
 * spread across it, top to bottom when they are stacked. The hierarchy's
 * rows then read in the order the diagram already taught.
 */
function inCanvasOrder(units: readonly Unit[], topics: ReadonlyMap<string, number>): Unit[] {
  if (units.length < 2) return [...units];
  // The topics of a map have an order of their own: down one side of its middle, then down the other.
  if (units.every((u) => topics.has(u.node.id))) return [...units].sort((a, b) => topics.get(a.node.id)! - topics.get(b.node.id)!);
  const cx = (u: Unit) => u.node.x + u.node.w / 2;
  const cy = (u: Unit) => u.node.y + u.node.h / 2;
  const xs = units.map(cx);
  const ys = units.map(cy);
  const across = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
  return units
    .map((unit, i) => ({ unit, i, key: across ? cx(unit) : cy(unit) }))
    .sort((a, b) => a.key - b.key || a.i - b.i)
    .map((entry) => entry.unit);
}

// ─── The view ────────────────────────────────────────────────────────────────

/**
 * The hierarchy of one level of a document: cells with their boxes, and the
 * lines to draw between them. See the file comment for the rules. Pure and
 * deterministic — the same document and options give the same view.
 */
export function hierarchyView(template: DiagramTemplate, opts: HierarchyOptions = {}): HierarchyView {
  const topics = new Map(treesOf(template.nodes, template.edges).flatMap((tree) => topicsOf(tree)).map((id, i) => [id, i]));
  const m: HierarchyMetrics = { ...HIERARCHY_METRICS };
  for (const [key, value] of Object.entries(opts.metrics ?? {})) {
    if (key in m && typeof value === "number" && Number.isFinite(value) && value > 0) {
      (m as unknown as Record<string, number>)[key] = value;
    }
  }
  const showAll = opts.showAll === true;
  const askedCells = opts.maxCells;
  const maxCells =
    typeof askedCells === "number" && !Number.isNaN(askedCells) ? Math.max(4, Math.round(askedCells)) : HIERARCHY_MAX_CELLS;
  const containers = new Set<string>(opts.containerKinds ?? CONTAINER_KINDS);
  const noteKinds = new Set<string>(opts.annotationKinds ?? ANNOTATION_KINDS);
  const pointKinds = new Set<string>(opts.pointKinds ?? POINT_KINDS);
  const actorKinds = new Set<string>(opts.actorKinds ?? [ACTOR_KIND]);

  const hidden: HierarchyView["hidden"] = { notes: [], unconnected: [], folded: 0, edges: [], outside: [] };

  // ── 1. The level ──────────────────────────────────────────────────────────
  // What the provider selection hides is not on any level.
  const shown = visibleElements(template);
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const childrenOf = new Map<string | null, DiagramNode[]>();
  for (const node of template.nodes) {
    if (!shown.nodes.has(node.id)) continue;
    push(childrenOf, node.parentId && byId.has(node.parentId) ? node.parentId : null, node);
  }

  // A focus with nothing inside has no level of its own: the level it sits on.
  let focusId: string | null = opts.focusId && shown.nodes.has(opts.focusId) ? opts.focusId : null;
  for (const guard = new Set<string>(); focusId && !opts.openEmpty && !childrenOf.get(focusId)?.length && !guard.has(focusId); ) {
    guard.add(focusId);
    const parent = byId.get(focusId)?.parentId ?? null;
    focusId = parent && shown.nodes.has(parent) ? parent : null;
  }

  // A group the document folds shut is one cell here too, unless everything is asked for.
  const shut = showAll ? new Set<string>() : closedContainers(template, { containerKinds: [...containers] });
  const units = new Map<string, Unit>();
  const pointsHere = new Set<string>();
  const notesGone = new Set<string>();
  const build = (node: DiagramNode, frame: Unit | null, depth: number): Unit | null => {
    const kind = node.kind as string;
    if (pointKinds.has(kind)) {
      pointsHere.add(node.id);
      return null;
    }
    if (noteKinds.has(kind) && !showAll) {
      notesGone.add(node.id);
      hidden.notes.push(node.id);
      return null;
    }
    const children = (childrenOf.get(node.id) ?? []).filter((c) => !pointKinds.has(c.kind as string));
    // What stands outside a group is on the group's own level, not in the group here.
    const within = (childrenOf.get(node.id) ?? []).filter((c) => !c.outside);
    const unit: Unit = { id: node.id, node, members: [], open: false, frame, depth, inside: 0, below: 0 };
    units.set(node.id, unit);
    if (containers.has(kind) && within.length && !shut.has(node.id)) {
      for (const child of within) {
        const member = build(child, unit, depth + 1);
        if (member) unit.members.push(member);
      }
      unit.open = unit.members.length > 0;
    } else {
      unit.inside = children.length;
    }
    return unit;
  };
  const top: Unit[] = [];
  for (const node of childrenOf.get(focusId) ?? []) {
    const unit = build(node, null, 0);
    if (unit) top.push(unit);
  }

  // The unit that stands for a node on this level: itself, or the card or
  // folded group it is inside. Null for what is off the level.
  const anchor = (id: string): string | null => {
    const seen = new Set<string>();
    let cursor: string | null = id;
    while (cursor && !seen.has(cursor)) {
      seen.add(cursor);
      if (notesGone.has(cursor)) return null;
      if (units.has(cursor) || pointsHere.has(cursor)) return cursor;
      cursor = byId.get(cursor)?.parentId ?? null;
    }
    return null;
  };

  // ── 2. Its lines ──────────────────────────────────────────────────────────
  const isGroup = (id: string): boolean => containers.has(byId.get(id)?.kind as string);
  // A line goes as far in as it says; a box that is shut takes it back to itself.
  const edges = template.edges.map((e) => (e.sourcePart || e.targetPart ? { ...e, source: e.sourcePart ?? e.source, target: e.targetPart ?? e.target } : e));
  const drawn: Line[] = [];
  for (const edge of edges) {
    if (!shown.edges.has(edge.id)) continue;
    const s = anchor(edge.source);
    const t = anchor(edge.target);
    if (!s || !t || s === t) continue;
    drawn.push({
      s,
      t,
      ids: [edge.id],
      secondary: edge.secondary === true,
      heads: edge.direction === "both" ? "both" : edge.direction === "none" ? "none" : "end",
      label: edge.label?.trim() ?? "",
      fromGroup: s === edge.source && isGroup(s),
      toGroup: t === edge.target && isGroup(t),
    });
  }
  // A point is the loose end of an arrow, not an element: a line through one
  // is a line between what is at its two ends, and one that stops there stops.
  const fromPoint = new Map<string, Line[]>();
  for (const line of drawn) if (pointsHere.has(line.s)) push(fromPoint, line.s, line);
  const through = (line: Line, seen: ReadonlySet<string>): Line[] => {
    if (!pointsHere.has(line.t)) return [line];
    if (seen.has(line.t)) return [];
    const next = new Set(seen).add(line.t);
    return (fromPoint.get(line.t) ?? []).flatMap((onward) =>
      through(
        {
          s: line.s,
          t: onward.t,
          ids: [...line.ids, ...onward.ids],
          secondary: line.secondary || onward.secondary,
          heads: line.heads,
          label: line.label || onward.label,
          fromGroup: line.fromGroup,
          toGroup: onward.toGroup,
        },
        next,
      ),
    );
  };
  const lines = drawn
    .filter((line) => !pointsHere.has(line.s))
    .flatMap((line) => through(line, new Set()))
    .filter((line) => line.s !== line.t);

  // Lines across the level's edge: between the focus, or anything in it, and
  // what is outside it. Not the level's own lines — they are drawn round it
  // (8½) — but what they reach is part of the picture.
  const withContext = opts.context !== false;
  const placeOf = (id: string): "in" | "focus" | "out" => {
    if (focusId === null) return "in";
    if (id === focusId) return "focus";
    let cursor: string | null = byId.get(id)?.parentId ?? null;
    for (const seen = new Set<string>(); cursor && !seen.has(cursor); cursor = byId.get(cursor)?.parentId ?? null) {
      seen.add(cursor);
      if (cursor === focusId) return "in";
    }
    return "out";
  };
  /** A line across the edge: `inner` is the unit it reaches, or null for the focus itself. */
  interface Crosser {
    inner: string | null;
    outer: DiagramNode;
    out: boolean;
    ids: string[];
    heads: Line["heads"];
    label: string;
    /** One of its ends is a group itself. */
    group: boolean;
  }
  const crossers: Crosser[] = [];
  if (withContext && focusId !== null) {
    // What stands for an element outside: the same as on the drilled canvas.
    const inline = hiddenInline(template, [...containers], focusId);
    for (const edge of edges) {
      if (!shown.edges.has(edge.id)) continue;
      const s = placeOf(edge.source);
      const t = placeOf(edge.target);
      if ((s === "out") === (t === "out")) continue;
      const out = t === "out";
      const here = out ? s : t;
      const inner = here === "focus" ? null : anchor(out ? edge.source : edge.target);
      if (here === "in" && (!inner || pointsHere.has(inner))) continue;
      const outer = byId.get(visibleAnchor(out ? edge.target : edge.source, byId, inline));
      if (!outer || !shown.nodes.has(outer.id)) continue;
      if (noteKinds.has(outer.kind as string) || pointKinds.has(outer.kind as string)) continue;
      crossers.push({
        inner,
        outer,
        out,
        ids: [edge.id],
        heads: edge.direction === "both" ? "both" : edge.direction === "none" ? "none" : "end",
        label: edge.label?.trim() ?? "",
        group: [inner, outer.id].some((id) => id !== null && (id === edge.source || id === edge.target) && isGroup(id)),
      });
    }
  }

  const topOf = (id: string): string => {
    let unit = units.get(id)!;
    while (unit.frame) unit = unit.frame;
    return unit.id;
  };

  // ── 3. Who stands where ───────────────────────────────────────────────────
  // People stand beside the hierarchy, and what nothing connects to is not in
  // it. Both are judged on the level's own elements, never inside a frame.
  const isPerson = (unit: Unit): boolean => {
    if (unit.open) return false;
    const kind = unit.node.kind as string;
    if (actorKinds.has(kind)) return true;
    if (kind !== "client" || !PERSON_ICONS.has(unit.node.icon as string)) return false;
    let leaves = false;
    for (const line of lines) {
      if (topOf(line.t) === unit.id) return false;
      if (topOf(line.s) === unit.id) leaves = true;
    }
    return leaves;
  };
  let actors = top.filter(isPerson);
  // A level of nothing but people is a level like any other.
  if (actors.length === top.length) actors = [];
  const actorIds = new Set(actors.map((u) => u.id));
  // Someone with no line to the system has no side of it to stand on.
  const usesSystem = new Set<string>();
  for (const line of lines) {
    const s = topOf(line.s);
    const t = topOf(line.t);
    if (actorIds.has(s) && !actorIds.has(t)) usesSystem.add(s);
    if (actorIds.has(t) && !actorIds.has(s)) usesSystem.add(t);
  }
  actors = actors.filter((u) => usesSystem.has(u.id));
  actorIds.clear();
  for (const unit of actors) actorIds.add(unit.id);

  const between = lines.filter((line) => !actorIds.has(topOf(line.s)) && !actorIds.has(topOf(line.t)));
  // A `secondary` line is real but not what the picture is about. Where every
  // line is, they are all there is to go on.
  const shaping = between.some((line) => !line.secondary) ? between.filter((line) => !line.secondary) : between;

  const joined = new Set<string>();
  for (const line of shaping) {
    const s = topOf(line.s);
    const t = topOf(line.t);
    if (s === t) continue;
    joined.add(s);
    joined.add(t);
  }
  // Whatever shapes the picture, a line to a group is drawn: its ends are here.
  if (joined.size) {
    for (const line of between) {
      if (!meetsGroup(line) || topOf(line.s) === topOf(line.t)) continue;
      joined.add(topOf(line.s));
      joined.add(topOf(line.t));
    }
  }
  // What a line from outside reaches is connected, if only to that. A level
  // with no lines of its own keeps everything, as it always has.
  if (joined.size) for (const crosser of crossers) if (crosser.inner && units.has(crosser.inner)) joined.add(topOf(crosser.inner));
  let loose: Unit[] = [];
  let main = top.filter((u) => !actorIds.has(u.id));
  if (joined.size) {
    // What has a level or members of its own has a hierarchy to show, joined
    // or not; and so does what the caller keeps (a box just added).
    const kept = new Set(opts.keep ?? []);
    const isLoose = (u: Unit) => !u.open && !u.inside && !joined.has(u.id) && !kept.has(u.id);
    loose = main.filter(isLoose);
    main = main.filter((u) => !isLoose(u));
  }
  // A note that is shown is set apart with them, whatever it points at.
  if (showAll) {
    const isNote = (u: Unit) => !u.open && noteKinds.has(u.node.kind as string);
    if (main.some((u) => !isNote(u))) {
      loose = [...loose, ...main.filter(isNote)];
      main = main.filter((u) => !isNote(u));
    }
  } else {
    for (const unit of loose) hidden.unconnected.push(unit.id);
    loose = [];
  }

  // ── 4. What is folded away ────────────────────────────────────────────────
  // `rep` is the cell that draws a unit: itself, or what it was folded into.
  const rep = new Map<string, string>();
  const refreshRep = () => {
    rep.clear();
    const under = (list: readonly Unit[], as: string | null) => {
      for (const unit of list) {
        rep.set(unit.id, as ?? unit.id);
        under(unit.members, as ?? (unit.open ? null : unit.id));
      }
    };
    under(main, null);
    for (const unit of [...actors, ...loose]) rep.set(unit.id, unit.id);
  };
  const topPairs = (list: readonly Line[]): Array<[string, string]> => {
    const live = new Set(main.map((u) => u.id));
    const pairs: Array<[string, string]> = [];
    for (const line of list) {
      const s = topOf(rep.get(line.s) ?? line.s);
      const t = topOf(rep.get(line.t) ?? line.t);
      if (s !== t && live.has(s) && live.has(t)) pairs.push([s, t]);
    }
    return pairs;
  };
  refreshRep();

  // Stepping into a fold: the cell, and everything only it leads to.
  const below: string[] = [];
  for (const id of opts.below ?? []) {
    const a = analyse(
      main.map((u) => u.id),
      topPairs(shaping),
    );
    if (!a.idom.has(id)) break;
    const kept = new Set(dominated(a, id));
    if (!kept.size) break;
    kept.add(id);
    main = main.filter((u) => kept.has(u.id));
    actors = [];
    loose = [];
    actorIds.clear();
    below.push(id);
    refreshRep();
    // What the level left out is the level's to report; a fold reports the
    // notes that were inside what it shows.
    hidden.unconnected = [];
    hidden.notes = hidden.notes.filter((note) => {
      let cursor = byId.get(note)?.parentId ?? null;
      for (const seen = new Set<string>(); cursor && !seen.has(cursor); cursor = byId.get(cursor)?.parentId ?? null) {
        seen.add(cursor);
        if (rep.has(cursor)) return true;
      }
      return false;
    });
  }

  if (!showAll) {
    const count = () => main.reduce((total, unit) => total + sizeOf(unit), 0);
    // Groups first, the most deeply nested at once: a group is already
    // something the document gave a name and a way in to.
    for (let total = count(); total > maxCells; total = count()) {
      const open: Unit[] = [];
      walk(main, (unit) => (unit.open ? open.push(unit) : undefined), true);
      if (!open.length) break;
      const deepest = Math.max(...open.map((u) => u.depth));
      for (const unit of open) {
        if (unit.depth !== deepest) continue;
        hidden.folded += sizeOf(unit) - 1;
        unit.open = false;
        unit.inside = unit.members.length;
      }
    }
    refreshRep();

    // Still too much, and nothing left that the document grouped: fold what
    // sits under one cell into it. One threshold for the level — every cell
    // with that much under it folds, the lowest such on each branch — so the
    // level doesn't fold one branch and spell out its twin. Then again on
    // what is left, until it fits or nothing more will fold.
    const foldedInto: Array<[Unit, string]> = [];
    const entered = below[below.length - 1];
    for (let round = 0; round < 12 && count() > maxCells; round++) {
      const a = analyse(
        main.map((u) => u.id),
        topPairs(shaping),
      );
      const unitOf = new Map(main.map((u) => [u.id, u]));
      const under = new Map<string, number>();
      const weigh = (id: string): number => {
        let total = 0;
        for (const kid of a.kids.get(id) ?? []) total += sizeOf(unitOf.get(kid)!) + weigh(kid);
        under.set(id, total);
        return total;
      };
      for (const id of a.kids.get(null) ?? []) weigh(id);
      const foldsAt = (threshold: number): string[] => {
        const picked: string[] = [];
        const visit = (id: string): boolean => {
          let lower = false;
          for (const kid of a.kids.get(id) ?? []) lower = visit(kid) || lower;
          if (lower) return true;
          if (id !== entered && (under.get(id) ?? 0) >= threshold) {
            picked.push(id);
            return true;
          }
          return false;
        };
        for (const id of a.kids.get(null) ?? []) visit(id);
        return picked;
      };
      const total = count();
      let best: { left: number; folds: string[] } | null = null;
      for (const threshold of [...new Set(under.values())].filter((n) => n >= 2).sort((x, y) => y - x)) {
        const folds = foldsAt(threshold);
        const left = total - folds.reduce((sum, id) => sum + under.get(id)!, 0);
        // A level folded down to one cell says nothing at all.
        if (left < 2 || !folds.length) continue;
        const fits = left <= maxCells;
        const bestFits = best !== null && best.left <= maxCells;
        if (!best || (fits && !bestFits) || (fits === bestFits && (fits ? left > best.left : left < best.left))) {
          best = { left, folds };
        }
      }
      if (!best) break;
      const gone = new Set<string>();
      for (const id of best.folds) {
        const unit = unitOf.get(id)!;
        for (const kid of dominated(a, id)) {
          const held = unitOf.get(kid)!;
          gone.add(kid);
          foldedInto.push([held, id]);
          // What was already folded under it comes along.
          unit.below += sizeOf(held) + held.below;
          hidden.folded += sizeOf(held);
        }
      }
      main = main.filter((u) => !gone.has(u.id));
      refreshRep();
      const lands = (id: string): string => {
        for (const [unit, into] of foldedInto) if (unit.id === id) return lands(into);
        return id;
      };
      for (const [unit, into] of foldedInto) {
        const cell = lands(into);
        walk([unit], (held) => rep.set(held.id, cell));
      }
    }
  }

  // ── 5. The layout ─────────────────────────────────────────────────────────
  const visible = new Map<string, Unit>();
  walk(main, (unit) => visible.set(unit.id, unit), true);

  // Room for a cell's name on one line: the name, its icon and its badges,
  // the cell's own padding and outline, and the gap taken off it at the end.
  const cellWidth = (unit: Unit): number => {
    const icon = unit.node.icon && unit.node.icon !== "none" ? 26 : 0;
    const badge = (unit.inside ? 44 : 0) + (unit.below ? 44 : 0);
    const name = titleWidthBound(unit.node.label ?? "", 13) + icon + badge + 30 + m.gap;
    return Math.min(m.cellMaxWidth, Math.max(m.cellMinWidth, Math.ceil(name)));
  };
  const frameNameWidth = (unit: Unit): number => Math.ceil(titleWidthBound(unit.node.label ?? "", 11)) + 2 * m.framePad + 16;

  /** The vertex of a graph that a cell is, or is inside. */
  const vertexOf = (frame: Unit | null, id: string): string | null => {
    let unit: Unit | null | undefined = visible.get(id);
    while (unit && unit.frame !== frame) unit = unit.frame;
    return unit ? unit.id : null;
  };
  const cellLines = (list: readonly Line[]): Line[] => {
    const out: Line[] = [];
    for (const line of list) {
      const s = rep.get(line.s);
      const t = rep.get(line.t);
      if (!s || !t || s === t) continue;
      // A group folded into another cell is that cell now, not a group.
      out.push({ ...line, s, t, fromGroup: line.fromGroup && s === line.s, toGroup: line.toGroup && t === line.t });
    }
    return out;
  };
  const shapingCells = cellLines(shaping);
  const pointedAt = new Set(shapingCells.filter((line) => line.toGroup).map((line) => line.t));

  const graphs = new Map<string | null, Graph>();
  const graphOf = (frame: Unit | null): Graph => {
    const key = frame ? frame.id : null;
    let graph = graphs.get(key);
    if (graph) return graph;
    const members = frame ? frame.members : main;
    const ids = members.map((u) => u.id);
    const pairs: Array<[string, string]> = [];
    const from = new Set<string>();
    const leaving = new Map<string, Array<number | null>>();
    for (const line of shapingCells) {
      const s = vertexOf(frame, line.s);
      const t = vertexOf(frame, line.t);
      if (s && t && s !== t) pairs.push([s, t]);
      else if (frame && t && !s && fromAbove(frame, line)) from.add(t);
      else if (frame && s && !t && meetsGroup(line) && goesBelow(frame, line)) push(leaving, s, alongOf(frame, line));
    }
    let a = analyse(ids, pairs);
    // What a line from above the frame comes down to is a way in. It is
    // taken for one where that keeps it where it is: at the top of the
    // frame, or straight under a cell at the top with nothing else under
    // that cell. Deeper in, a straight arrow to it would have to pass what
    // is beside it, so the line stops at the frame instead.
    const entered = new Set(
      [...from].filter((id) => {
        const dom = a.idom.get(id) ?? null;
        return dom === null || ((a.idom.get(dom) ?? null) === null && a.kids.get(dom)?.length === 1);
      }),
    );
    if ([...entered].some((id) => a.idom.get(id) !== null)) a = analyse(ids, pairs, entered);
    graph = {
      a,
      leaving,
      entered,
      units: new Map(members.map((u) => [u.id, u])),
      natural: new Map(),
      bands: new Map(),
    };
    graphs.set(key, graph);
    return graph;
  };
  /**
   * Whether a line from outside a frame comes in from above it: the frame,
   * on the level it sits on, is under where the line starts. A line back up
   * into a frame closes a loop and comes in from nowhere in particular.
   */
  function fromAbove(frame: Unit, line: Line): boolean {
    const parent = frame.frame;
    const s = vertexOf(parent, line.s);
    if (s === null) return parent !== null && fromAbove(parent, line);
    return graphOf(parent).a.out.get(s)?.includes(frame.id) ?? false;
  }
  /** The other way round: whether a line out of a frame goes to something under it. */
  function goesBelow(frame: Unit, line: Line): boolean {
    const parent = frame.frame;
    const t = vertexOf(parent, line.t);
    if (t === null) return parent !== null && goesBelow(parent, line);
    return graphOf(parent).a.out.get(frame.id)?.includes(t) ?? false;
  }
  /**
   * About how far along a frame's width what a line out of it goes to sits,
   * 0 at its left and 1 at its right: known when that is in the row of cells
   * right under the frame, else null.
   */
  function alongOf(frame: Unit, line: Line): number | null {
    const { a, units: beside } = graphOf(frame.frame);
    const t = vertexOf(frame.frame, line.t);
    const row = inCanvasOrder(
      (a.kids.get(frame.id) ?? []).filter((id) => a.inn.get(id)!.every((from) => from === frame.id)).map((id) => beside.get(id)!),
      topics,
    );
    const at = row.findIndex((unit) => unit.id === t);
    if (at < 0) return null;
    const upTo = (n: number) => row.slice(0, n).reduce((sum, unit) => sum + sizeOf(unit), 0);
    return (upTo(at) + upTo(at + 1)) / 2 / upTo(row.length);
  }

  /** The narrowest a vertex and everything under it can be drawn. */
  const naturalOf = (g: Graph, id: string): number => {
    const known = g.natural.get(id);
    if (known !== undefined) return known;
    const unit = g.units.get(id)!;
    let own = cellWidth(unit);
    if (unit.open) {
      const inner = bandOf(graphOf(unit), null);
      own = Math.max(frameNameWidth(unit), (inner?.total ?? 0) + 2 * m.framePad);
    }
    const width = Math.max(own, bandOf(g, id)?.total ?? 0);
    g.natural.set(id, width);
    return width;
  };

  /**
   * Where each shelf of a band goes, given where its row of items is: under
   * everything that reaches it. Two shelves that want the same stretch share
   * it side by side; two that overlap at one end meet in the middle of what
   * they share, so each still touches what it sits under.
   */
  const allot = (band: Band, extents: Map<string, Span>): void => {
    for (const rank of band.shelves) {
      const wanted = rank.map((id, i) => {
        const under = [...band.feeders.get(id)!, laneKey(id)].map((f) => extents.get(f)!).filter(Boolean);
        if (!under.length) return { id, i, lo: 0, hi: Math.max(1, ...[...extents.values()].map((s) => s[1])) };
        return { id, i, lo: Math.min(...under.map((s) => s[0])), hi: Math.max(...under.map((s) => s[1])) };
      });
      wanted.sort((p, q) => p.lo - q.lo || p.hi - q.hi || p.i - q.i);
      // Shelves under exactly the same cells: side by side, each its share.
      const groups: Array<typeof wanted> = [];
      for (const entry of wanted) {
        const last = groups[groups.length - 1];
        if (last && Math.abs(last[0].lo - entry.lo) < EPS && Math.abs(last[0].hi - entry.hi) < EPS) last.push(entry);
        else groups.push([entry]);
      }
      const spans = groups.map((group) => ({ lo: group[0].lo, hi: group[0].hi, group }));
      for (let i = 0; i + 1 < spans.length; i++) {
        const left = spans[i];
        const right = spans[i + 1];
        // Overlapping at one end, neither inside the other.
        if (left.lo < right.lo - EPS && right.lo < left.hi - EPS && left.hi < right.hi - EPS) {
          const middle = (right.lo + left.hi) / 2;
          left.hi = middle;
          right.lo = middle;
        }
      }
      for (const span of spans) {
        const weights = span.group.map((entry) => naturalOf(graphOfBand(band), entry.id));
        const whole = weights.reduce((sum, w) => sum + w, 0);
        let x = span.lo;
        span.group.forEach((entry, i) => {
          const w = ((span.hi - span.lo) * weights[i]) / whole;
          extents.set(entry.id, [x, x + w]);
          x += w;
        });
      }
    }
  };
  const bandGraph = new Map<Band, Graph>();
  const graphOfBand = (band: Band): Graph => bandGraph.get(band)!;

  const itemWidth = (g: Graph, item: BandItem): number => {
    if (item.type === "lane") return m.lane;
    if (item.type === "block") return naturalOf(g, item.id);
    return item.cols * Math.max(...item.ids.map((id) => naturalOf(g, id)));
  };
  const itemExtents = (band: Band, widths: readonly number[]): Map<string, Span> => {
    const extents = new Map<string, Span>();
    let x = 0;
    band.items.forEach((item, i) => {
      if (item.type === "block") extents.set(item.id, [x, x + widths[i]]);
      else if (item.type === "lane" && item.for !== undefined) extents.set(laneKey(item.for), [x, x + widths[i]]);
      x += widths[i];
    });
    return extents;
  };

  /** What sits under a vertex (or at the top of a graph, for `null`), planned at its narrowest. */
  function bandOf(g: Graph, owner: string | null): Band | null {
    if (g.bands.has(owner)) return g.bands.get(owner)!;
    const children = g.a.kids.get(owner) ?? [];
    if (!children.length) {
      g.bands.set(owner, null);
      return null;
    }
    const mine = new Set(children);
    // Which of the owner's children something under it belongs to.
    const toward = (id: string): string | null => {
      let cursor = id;
      for (;;) {
        const dom = g.a.idom.get(cursor) ?? null;
        if (dom === owner) return mine.has(cursor) ? cursor : null;
        if (dom === null) return null;
        cursor = dom;
      }
    };
    // A child reached from under a sibling sits on a shelf under that sibling.
    const feeders = new Map<string, string[]>();
    for (const child of children) {
      const from = new Set<string>();
      for (const pred of g.a.inn.get(child)!) {
        if (pred === owner) continue;
        const sibling = toward(pred);
        if (sibling && sibling !== child) from.add(sibling);
      }
      feeders.set(
        child,
        children.filter((c) => from.has(c)),
      );
    }
    const step = new Map<string, number>();
    const stepOf = (id: string, trail: ReadonlySet<string>): number => {
      const known = step.get(id);
      if (known !== undefined) return known;
      let deepest = 0;
      if (!trail.has(id)) {
        const next = new Set(trail).add(id);
        for (const feeder of feeders.get(id)!) deepest = Math.max(deepest, stepOf(feeder, next) + 1);
      }
      step.set(id, deepest);
      return deepest;
    };
    for (const child of children) stepOf(child, new Set());

    let row = inCanvasOrder(children.filter((c) => !step.get(c)).map((c) => g.units.get(c)!), topics).map((u) => u.id);
    const shelves: string[][] = [];
    for (const child of children) {
      const at = step.get(child)!;
      if (!at) continue;
      (shelves[at - 1] ??= []).push(child);
    }
    for (let i = 0; i < shelves.length; i++) shelves[i] ??= [];

    // Keep what a shelf sits under together, so it spans those and no others.
    const rowUnder = new Map<string, Set<string>>();
    const rowUnderOf = (id: string): Set<string> => {
      let set = rowUnder.get(id);
      if (set) return set;
      set = new Set<string>();
      rowUnder.set(id, set);
      for (const feeder of feeders.get(id)!) {
        if (!step.get(feeder)) set.add(feeder);
        else for (const f of rowUnderOf(feeder)) set.add(f);
      }
      return set;
    };
    const allShelves = shelves.flat();
    const strays = (order: readonly string[]): number => {
      const at = new Map(order.map((id, i) => [id, i]));
      let total = 0;
      for (const shelf of allShelves) {
        const places = [...rowUnderOf(shelf)].map((f) => at.get(f)!);
        if (places.length) total += Math.max(...places) - Math.min(...places) + 1 - places.length;
      }
      return total;
    };
    if (allShelves.length && strays(row) > 0) {
      let gathered = [...row];
      const bySize = [...allShelves].sort((p, q) => rowUnderOf(p).size - rowUnderOf(q).size);
      for (const shelf of bySize) {
        const set = rowUnderOf(shelf);
        const first = gathered.findIndex((id) => set.has(id));
        if (first < 0) continue;
        const together = gathered.filter((id) => set.has(id));
        const rest = gathered.filter((id) => !set.has(id));
        const before = gathered.slice(0, first).filter((id) => !set.has(id)).length;
        gathered = [...rest.slice(0, before), ...together, ...rest.slice(before)];
      }
      if (strays(gathered) < strays(row)) row = gathered;
    }

    // A long run of cells with nothing under them and nothing to say wraps
    // into rows, rather than making everything above it a mile wide. Not a
    // group something points at: the arrow to one is always drawn, and none
    // is to a run's lower rows.
    const plain = row.filter((id) => {
      const unit = g.units.get(id)!;
      return !unit.open && !pointedAt.has(id) && !g.a.kids.get(id)?.length && !g.a.out.get(id)!.length;
    });
    const items: BandItem[] = [];
    if (plain.length > m.perRow) {
      const perRow = Math.max(m.perRow, Math.ceil(Math.sqrt(plain.length * 2)));
      const rows = Math.ceil(plain.length / perRow);
      const run: BandItem = { type: "run", ids: plain, cols: Math.ceil(plain.length / rows) };
      const inRun = new Set(plain);
      let placed = false;
      for (const id of row) {
        if (!inRun.has(id)) items.push({ type: "block", id });
        else if (!placed) {
          items.push(run);
          placed = true;
        }
      }
    } else {
      for (const id of row) items.push({ type: "block", id });
    }

    // A shelf the owner points at itself — or, at the top of a frame, that a
    // line from above the frame comes down to — has its own way in past what
    // it sits under: a lane beside those, which the shelf spans too, so the
    // arrow runs straight down to it rather than stopping at the frame or not
    // being drawn. Deeper shelves' lanes go further out, clear of the nearer.
    for (const shelf of allShelves) {
      const direct = owner === null ? g.entered.has(shelf) : g.a.out.get(owner)!.includes(shelf);
      if (!direct) continue;
      const over = rowUnderOf(shelf);
      let at = -1;
      items.forEach((item, i) => {
        if ((item.type === "block" && over.has(item.id)) || (item.type === "run" && item.ids.some((id) => over.has(id)))) at = i;
      });
      if (at < 0) continue;
      while (items[at + 1]?.type === "lane") at += 1;
      items.splice(at + 1, 0, { type: "lane", for: shelf });
    }

    const above = (id: string): string[] => {
      const up = g.a.idom.get(id) ?? null;
      return up === null ? [] : [up, ...above(up)];
    };
    // The owner's own line to something outside everything it dominates has
    // to get past the owner's children. When nothing else under the owner
    // leads there, leave it a lane to run down.
    if (owner !== null) {
      const needsLane = g.a.out.get(owner)!.some(
        (target) =>
          !dominates(g.a, owner, target) &&
          !g.a.inn.get(target)!.some((other) => other !== owner && dominates(g.a, owner, other)),
      );
      // So does a line to a group from inside a frame, down and out of it —
      // unless what is under the owner meets a shelf on the way, which would
      // lie across the bottom of the lane. Where the owner is as wide as its
      // frame, the lane is among its children, over where the line goes;
      // otherwise past them, like the owner's own.
      const lanes = new Set<number>(needsLane ? [items.length] : []);
      const leaves = g.leaving.get(owner) ?? [];
      const isClear = () => [owner, ...dominated(g.a, owner)].every((id) => g.a.out.get(id)!.every((target) => dominates(g.a, owner, target)));
      if (leaves.length && isClear()) {
        const wide = !allShelves.length && [owner, ...above(owner)].every((id) => g.a.kids.get(g.a.idom.get(id) ?? null)!.length === 1);
        const widthsNow = items.map((item) => itemWidth(g, item));
        const whole = widthsNow.reduce((sum, w) => sum + w, 0);
        for (const along of leaves) {
          let best = items.length;
          if (wide && along !== null) {
            let x = 0;
            let nearest = Math.abs(whole - along * whole);
            widthsNow.forEach((w, i) => {
              if (Math.abs(x - along * whole) < nearest - EPS) {
                nearest = Math.abs(x - along * whole);
                best = i;
              }
              x += w;
            });
          }
          lanes.add(best);
        }
      }
      for (const at of [...lanes].sort((p, q) => q - p)) items.splice(at, 0, { type: "lane" });
    }

    const band: Band = { owner, items, widths: [], total: 0, shelves, feeders };
    bandGraph.set(band, g);
    g.bands.set(owner, band);
    const widths = items.map((item) => itemWidth(g, item));
    // Widen what a shelf sits under until the shelf fits under it.
    for (let round = 0; round < 24 && allShelves.length; round++) {
      const extents = itemExtents(band, widths);
      allot(band, extents);
      const tight = allShelves.find((id) => {
        const span = extents.get(id)!;
        return naturalOf(g, id) > span[1] - span[0] + EPS;
      });
      if (!tight) break;
      const span = extents.get(tight)!;
      const factor = naturalOf(g, tight) / Math.max(1, span[1] - span[0]);
      const starts: number[] = [];
      let x = 0;
      for (const w of widths) {
        starts.push(x);
        x += w;
      }
      let widened = false;
      widths.forEach((w, i) => {
        if (starts[i] < span[1] - EPS && starts[i] + w > span[0] + EPS) {
          widths[i] = w * factor;
          widened = true;
        }
      });
      if (!widened) break;
    }
    if (allShelves.length) {
      // Whatever is still tight: everything grows together, which always works.
      const extents = itemExtents(band, widths);
      allot(band, extents);
      let factor = 1;
      for (const id of allShelves) {
        const span = extents.get(id)!;
        factor = Math.max(factor, naturalOf(g, id) / Math.max(1, span[1] - span[0]));
      }
      if (factor > 1) for (let i = 0; i < widths.length; i++) widths[i] *= factor;
    }
    band.widths = widths;
    band.total = widths.reduce((sum, w) => sum + w, 0);
    return band;
  }

  /** A band drawn at a width: its row, then each shelf under the tallest thing it spans. */
  const arrange = (g: Graph, band: Band, width: number): { items: Item[]; h: number } => {
    const scale = width / band.total;
    const widths = band.widths.map((w) => w * scale);
    const out: Item[] = [];
    const placed: Array<{ lo: number; hi: number; bottom: number }> = [];
    let x = 0;
    band.items.forEach((item, i) => {
      const w = widths[i];
      if (item.type === "block") {
        const block = layout(g, item.id, w);
        out.push(...shift(block.items, x, 0));
        placed.push({ lo: x, hi: x + w, bottom: block.h });
      } else if (item.type === "run") {
        const each = w / item.cols;
        item.ids.forEach((id, n) => {
          const row = Math.floor(n / item.cols);
          out.push({
            id,
            x: x + (n % item.cols) * each,
            y: row * (m.cellHeight + m.gridGap),
            w: each,
            h: m.cellHeight,
            frame: false,
            run: band.owner ?? "",
            row,
          });
        });
        const rows = Math.ceil(item.ids.length / item.cols);
        placed.push({ lo: x, hi: x + w, bottom: rows * m.cellHeight + (rows - 1) * m.gridGap });
      }
      x += w;
    });
    const extents = itemExtents(band, widths);
    allot(band, extents);
    for (const rank of band.shelves) {
      // The narrower first, so a shelf under two cells sits above one under five.
      const order = [...rank].sort((p, q) => {
        const a = extents.get(p)!;
        const b = extents.get(q)!;
        return a[1] - a[0] - (b[1] - b[0]) || a[0] - b[0];
      });
      for (const id of order) {
        const [lo, hi] = extents.get(id)!;
        let above = 0;
        for (const rect of placed) if (rect.lo < hi - EPS && rect.hi > lo + EPS) above = Math.max(above, rect.bottom);
        const block = layout(g, id, hi - lo);
        const y = above + m.rowGap;
        out.push(...shift(block.items, lo, y));
        placed.push({ lo, hi, bottom: y + block.h });
      }
    }
    return { items: out, h: Math.max(0, ...placed.map((rect) => rect.bottom)) };
  };

  /** A vertex at a width: its cell across the top, and its band under it. */
  function layout(g: Graph, id: string, width: number): Block {
    const unit = g.units.get(id)!;
    const w = Math.max(width, naturalOf(g, id));
    const items: Item[] = [];
    let cell = m.cellHeight;
    if (unit.open) {
      const inner = graphOf(unit);
      const within = bandOf(inner, null);
      const held = within ? arrange(inner, within, w - 2 * m.framePad) : { items: [], h: 0 };
      cell = m.frameHeader + held.h + m.framePad;
      items.push({ id, x: 0, y: 0, w, h: cell, frame: true });
      items.push(...shift(held.items, m.framePad, m.frameHeader));
    } else {
      items.push({ id, x: 0, y: 0, w, h: cell, frame: false });
    }
    const band = bandOf(g, id);
    if (!band) return { w, h: cell, items };
    const under = arrange(g, band, w);
    items.push(...shift(under.items, 0, cell + m.rowGap));
    return { w, h: cell + m.rowGap + under.h, items };
  }

  const root = graphOf(null);
  const rootBand = bandOf(root, null);
  const placedItems = rootBand ? arrange(root, rootBand, rootBand.total).items : [];

  // ── 6. Cells ──────────────────────────────────────────────────────────────
  const cells = new Map<string, HierarchyCell>();
  const runOf = new Map<string, { owner: string; row: number }>();
  const toCell = (unit: Unit, role: HierarchyRole, x: number, y: number, w: number, h: number): HierarchyCell => {
    const node = unit.node;
    const cell: HierarchyCell = {
      id: node.id,
      role,
      x,
      y,
      w,
      h,
      label: node.label ?? "",
      kind: node.kind as string,
      icon: (node.icon as string) ?? "none",
      description: node.description ?? "",
      depth: role === "cell" || role === "frame" ? unit.depth : 0,
    };
    if (node.color) cell.color = node.color;
    if (node.fillColor) cell.fillColor = node.fillColor;
    if (node.status) cell.status = node.status;
    if (unit.frame && (role === "cell" || role === "frame")) cell.frameId = unit.frame.id;
    if (unit.inside) cell.inside = unit.inside;
    if (unit.below) cell.below = unit.below;
    return cell;
  };
  for (const item of placedItems) {
    // Neighbours share an edge while they are laid out; the gap between them
    // is taken off both here, so a cell and what it spans still line up.
    const left = Math.round(item.x + m.gap / 2);
    const right = Math.round(item.x + item.w - m.gap / 2);
    const y = Math.round(item.y);
    const unit = visible.get(item.id)!;
    cells.set(item.id, toCell(unit, item.frame ? "frame" : "cell", left, y, Math.max(1, right - left), Math.round(item.h)));
    if (item.run !== undefined) runOf.set(item.id, { owner: item.run, row: item.row ?? 0 });
  }

  const chainOf = (id: string): string[] => {
    const chain: string[] = [];
    let cursor: string | undefined = id;
    while (cursor) {
      chain.push(cursor);
      cursor = cells.get(cursor)?.frameId;
    }
    return chain;
  };
  const holds = (frame: string, id: string): boolean => chainOf(id).includes(frame);
  const bottomOf = (cell: HierarchyCell) => cell.y + cell.h;
  const rightOf = (cell: HierarchyCell) => cell.x + cell.w;

  /**
   * Where a line can run straight down from `a` to `b`: the widest stretch
   * they share with nothing in between. Null when there is none wide enough
   * to hold an arrow, so a line never squeezes down the gap between two
   * neighbours.
   */
  const channel = (a: HierarchyCell, b: HierarchyCell): Span | null => {
    const from = bottomOf(a);
    const to = b.y;
    if (to < from + 4) return null;
    const lo = Math.max(a.x, b.x) + 10;
    const hi = Math.min(rightOf(a), rightOf(b)) - 10;
    if (hi < lo) return null;
    let free: Span[] = [[lo, hi]];
    for (const cell of cells.values()) {
      if (cell === a || cell === b || cell.role === "actor") continue;
      if (cell.y >= to || bottomOf(cell) <= from) continue;
      if (cell.role === "frame" && (holds(cell.id, a.id) || holds(cell.id, b.id))) continue;
      const cut: Span = [cell.x - 4, rightOf(cell) + 4];
      free = free.flatMap(([p, q]): Span[] => {
        if (cut[1] <= p || cut[0] >= q) return [[p, q]];
        const parts: Span[] = [];
        if (cut[0] > p) parts.push([p, cut[0]]);
        if (cut[1] < q) parts.push([cut[1], q]);
        return parts;
      });
      if (!free.length) return null;
    }
    let best = free[0];
    for (const span of free) if (span[1] - span[0] > best[1] - best[0]) best = span;
    return best[1] - best[0] >= MIN_CHANNEL ? best : null;
  };

  /** The two cells a line between `s` and `t` can be drawn between: themselves, else the frames they are in. */
  const straight = (s: string, t: string): { from: string; to: string; span: Span; down: boolean } | null => {
    const sources = chainOf(s).filter((id) => !holds(id, t));
    const targets = chainOf(t).filter((id) => !holds(id, s));
    for (let sum = 0; sum <= sources.length + targets.length - 2; sum++) {
      for (let i = Math.max(0, sum - targets.length + 1); i <= Math.min(sum, sources.length - 1); i++) {
        const a = cells.get(sources[i])!;
        const b = cells.get(targets[sum - i])!;
        const down = channel(a, b);
        if (down !== null) return { from: a.id, to: b.id, span: down, down: true };
        const up = channel(b, a);
        if (up !== null) return { from: a.id, to: b.id, span: up, down: false };
      }
    }
    return null;
  };

  const allCells = cellLines(between);

  // A cell with a line to a shelf some way under it, and nothing in between,
  // grows down to meet it: a pillar beside its taller neighbours, sitting on
  // what it uses, rather than a box with a long arrow under it.
  const outOf = new Map<string, string[]>();
  for (const line of shapingCells) push(outOf, line.s, line.t);
  for (const cell of [...cells.values()].sort((p, q) => p.y - q.y || p.x - q.x)) {
    if (cell.role !== "cell" || runOf.has(cell.id)) continue;
    let nearest: HierarchyCell | null = null;
    for (const target of outOf.get(cell.id) ?? []) {
      // What has no cell yet — a note set aside with everything shown, placed
      // with the loose units below — is nothing to grow down to.
      if (!cells.has(target)) continue;
      const chain = chainOf(target).filter((id) => cells.has(id) && !holds(id, cell.id));
      if (!chain.some((id) => channel(cell, cells.get(id)!))) continue;
      // Stop at the outermost frame round it: a cell doesn't grow into a frame.
      const outer = cells.get(chain[chain.length - 1])!;
      if (outer.frameId !== cell.frameId) continue;
      if (!nearest || outer.y < nearest.y) nearest = outer;
    }
    if (!nearest || nearest.y - bottomOf(cell) <= m.rowGap + 1) continue;
    const to = nearest.y;
    const blocked = [...cells.values()].some(
      (other) =>
        other !== cell &&
        other !== nearest &&
        !(other.role === "frame" && holds(other.id, cell.id)) &&
        other.x < rightOf(cell) &&
        rightOf(other) > cell.x &&
        other.y < to &&
        bottomOf(other) > bottomOf(cell),
    );
    if (!blocked) cell.h = to - m.rowGap - cell.y;
  }

  // ── 7. People, and what stands apart ──────────────────────────────────────
  const mainCells = [...cells.values()];
  const bounds = {
    x0: Math.min(0, ...mainCells.map((c) => c.x)),
    y0: Math.min(0, ...mainCells.map((c) => c.y)),
    x1: Math.max(0, ...mainCells.map(rightOf)),
    y1: Math.max(0, ...mainCells.map(bottomOf)),
  };
  const clear = (cell: HierarchyCell, side: "left" | "right" | "top"): boolean =>
    !mainCells.some((other) => {
      if (other === cell || (other.role === "frame" && holds(other.id, cell.id))) return false;
      if (side === "top") return other.y < cell.y && other.x < rightOf(cell) && rightOf(other) > cell.x;
      const beside = other.y < bottomOf(cell) && bottomOf(other) > cell.y;
      return beside && (side === "left" ? other.x < cell.x : rightOf(other) > rightOf(cell));
    });

  const actorLines = cellLines(lines.filter((line) => actorIds.has(topOf(line.s)) !== actorIds.has(topOf(line.t))));
  const standing: Array<{ unit: Unit; side: "left" | "right" | "top"; at: number; over: HierarchyCell[] }> = [];
  for (const unit of actors) {
    const used: HierarchyCell[] = [];
    for (const line of lines) {
      const other = line.s === unit.id ? line.t : line.t === unit.id ? line.s : null;
      const cell = other ? cells.get(rep.get(other) ?? "") : undefined;
      if (cell && !used.includes(cell)) used.push(cell);
    }
    if (!used.length) continue;
    used.sort((p, q) => p.y - q.y || p.x - q.x);
    // What it uses, then the frames those are in, nearest first.
    const reachable = used.flatMap((cell) => chainOf(cell.id).map((id) => cells.get(id)!));
    const fromTop = used.filter((cell) => clear(cell, "top"));
    const centreX = (list: HierarchyCell[]) => (Math.min(...list.map((c) => c.x)) + Math.max(...list.map(rightOf))) / 2;
    const centreY = (cell: HierarchyCell) => cell.y + cell.h / 2;
    const leftOf = reachable.find((cell) => clear(cell, "left"));
    const rightSide = reachable.find((cell) => clear(cell, "right"));
    const above = reachable.find((cell) => clear(cell, "top"));
    if (fromTop.length > 1) standing.push({ unit, side: "top", at: centreX(fromTop), over: fromTop });
    else if (leftOf) standing.push({ unit, side: "left", at: centreY(leftOf), over: [leftOf] });
    else if (rightSide) standing.push({ unit, side: "right", at: centreY(rightSide), over: [rightSide] });
    else if (above) standing.push({ unit, side: "top", at: centreX([above]), over: [above] });
    else standing.push({ unit, side: "left", at: centreY(used[0]), over: [] });
  }
  for (const side of ["left", "right", "top"] as const) {
    let next = -Infinity;
    for (const stand of standing.filter((s) => s.side === side).sort((p, q) => p.at - q.at)) {
      const span = side === "top" ? m.actorWidth : m.actorHeight;
      const start = Math.max(Math.round(stand.at - span / 2), next);
      next = start + span + 14;
      const x = side === "top" ? start : side === "left" ? bounds.x0 - m.actorGap - m.actorWidth : bounds.x1 + m.actorGap;
      const y = side === "top" ? bounds.y0 - m.actorGap - m.actorHeight : start;
      const cell = toCell(stand.unit, "actor", x, y, m.actorWidth, m.actorHeight);
      cell.side = side;
      cells.set(cell.id, cell);
    }
  }
  // Someone with nothing drawn to stand beside is set apart with the rest.
  for (const unit of actors) if (!cells.has(unit.id) && showAll) loose.push(unit);

  if (loose.length) {
    const wrapAt = Math.max(bounds.x1, bounds.x0 + 4 * m.cellMinWidth);
    let x = bounds.x0 + m.gap / 2;
    let y = bounds.y1 + (mainCells.length ? m.rowGap * 2 : 0);
    for (const unit of loose) {
      const w = cellWidth(unit) - m.gap;
      if (x > bounds.x0 + m.gap && x + w > wrapAt) {
        x = bounds.x0 + m.gap / 2;
        y += m.cellHeight + m.gridGap;
      }
      cells.set(unit.id, toCell(unit, "loose", Math.round(x), Math.round(y), w, m.cellHeight));
      x += w + m.gap;
    }
  }

  // ── 8. Lines ──────────────────────────────────────────────────────────────
  const links = new Map<string, HierarchyLink>();
  const carried = new Set<string>();
  const merge = (
    key: string,
    back: string,
    line: Line,
    make: () => Omit<HierarchyLink, "id" | "edgeIds" | "heads" | "label">,
  ): void => {
    for (const id of line.ids) carried.add(id);
    const same = links.get(key);
    const other = same ? undefined : links.get(back);
    const link = same ?? other;
    if (link) {
      for (const id of line.ids) if (!link.edgeIds.includes(id)) link.edgeIds.push(id);
      if (other || line.heads === "both") link.heads = "both";
      else if (line.heads === "end" && link.heads === "none") link.heads = "end";
      delete link.label;
      return;
    }
    const made: HierarchyLink = { id: key, ...make(), heads: line.heads, edgeIds: [...line.ids] };
    if (line.label) made.label = line.label;
    links.set(key, made);
  };
  const keyOf = (kind: string, from: string, to: string) => `${kind}:${from}→${to}`;

  // Two arrows down the same clear stretch stand side by side, not on top of
  // each other: the middle first, then a step out to either side.
  const arrowsAt: Array<{ x: number; y0: number; y1: number }> = [];
  const besideOthers = (span: Span, y0: number, y1: number): number => {
    const middle = Math.round((span[0] + span[1]) / 2);
    const taken = (x: number) => arrowsAt.some((at) => Math.abs(at.x - x) < ARROW_APART && at.y0 < y1 && at.y1 > y0);
    let x = middle;
    for (let step = 1; taken(x) && step * ARROW_APART <= (span[1] - span[0]) / 2; step++) {
      const right = middle + step * ARROW_APART;
      const left = middle - step * ARROW_APART;
      if (!taken(right)) x = right;
      else if (!taken(left)) x = left;
    }
    arrowsAt.push({ x, y0, y1 });
    return x;
  };

  /**
   * The way from one box to another round everything that is neither of them
   * nor a frame one of them is in. `others` and `rim` are what is drawn
   * outside the level: the elements there, and the frame round the level.
   */
  const wayRound = (s: HierarchyCell, t: HierarchyCell, others: readonly HierarchyCell[] = [], rim: readonly HierarchyCell[] = []): Route | null => {
    const inLevel = [...cells.values()];
    const round = inLevel.filter((cell) => cell !== s && cell !== t && (holds(cell.id, s.id) || holds(cell.id, t.id)));
    return routeRound({
      from: s,
      to: t,
      // What is inside either end is behind its edge already.
      walls: [...inLevel, ...others].filter((cell) => cell !== s && cell !== t && !round.includes(cell) && !holds(s.id, cell.id) && !holds(t.id, cell.id)),
      frames: [...round, ...rim],
      names: round.map((cell): RouteBox => ({ x: cell.x, y: cell.y + 4, w: Math.min(cell.w, frameNameWidth(visible.get(cell.id)!)), h: m.frameHeader - 8 })),
      drawn: [...links.values()].flatMap((link) =>
        link.curve ? [] : link.points.slice(1).map((p, i): [RoutePoint, RoutePoint] => [link.points[i], p]),
      ),
    });
  };
  /**
   * A line to or from a group with no clear run between the two themselves:
   * the way round what is in between — or, where that is a maze, straight
   * from the frame one of them is in, if that has a clear run.
   */
  const aroundTo = (line: Line): void => {
    const s = cells.get(line.s)!;
    const t = cells.get(line.t)!;
    const own = [keyOf("spine", s.id, t.id), keyOf("spine", t.id, s.id)] as const;
    if (links.has(own[0]) || links.has(own[1])) {
      merge(own[0], own[1], line, () => bowed(s, t));
      return;
    }
    const route = wayRound(s, t);
    const run = !route || route.turns > MOST_TURNS ? straight(s.id, t.id) : null;
    if (run) merge(keyOf("spine", run.from, run.to), keyOf("spine", run.to, run.from), line, () => alongRun(run));
    else if (route) merge(own[0], own[1], line, () => alongRoute(s, t, route));
    else merge(keyOf("cross", s.id, t.id), keyOf("cross", t.id, s.id), line, () => bowed(s, t));
  };
  type Made = Omit<HierarchyLink, "id" | "edgeIds" | "heads" | "label">;
  const alongRun = (run: { from: string; to: string; span: Span; down: boolean }): Made => {
    const a = cells.get(run.from)!;
    const b = cells.get(run.to)!;
    const y0 = run.down ? bottomOf(a) : a.y;
    const y1 = run.down ? b.y : bottomOf(b);
    const x = besideOthers(run.span, Math.min(y0, y1), Math.max(y0, y1));
    return {
      from: run.from,
      to: run.to,
      kind: "spine",
      points: [
        [x, y0],
        [x, y1],
      ],
    };
  };
  const alongRoute = (s: HierarchyCell, t: HierarchyCell, route: Route, kind: HierarchyLinkKind = "spine"): Made => {
    route.points.slice(1).forEach(([x, y], i) => {
      const [px, py] = route.points[i];
      if (x === px) arrowsAt.push({ x, y0: Math.min(y, py), y1: Math.max(y, py) });
    });
    return { from: s.id, to: t.id, kind, points: route.points };
  };

  const crossing: Line[] = [];
  /** Lines to and from groups that have to go round: after the rest, so they go round those too. */
  const around: Line[] = [];
  /** Cells whose place in a wrapped run already says what they are under. */
  const inRun = new Set<string>();
  for (const line of allCells) {
    const s = cells.get(line.s);
    const t = cells.get(line.t);
    if (!s || !t) continue;
    if (holds(s.id, t.id) || holds(t.id, s.id)) continue;
    if (s.role === "loose" || t.role === "loose") {
      crossing.push(line);
      continue;
    }
    const run = straight(line.s, line.t);
    if (meetsGroup(line) && (run?.from !== line.s || run.to !== line.t)) {
      around.push(line);
      continue;
    }
    if (run) {
      merge(keyOf("spine", run.from, run.to), keyOf("spine", run.to, run.from), line, () => alongRun(run));
      continue;
    }
    // A cell in the lower rows of a wrapped run is under what the run is
    // under: the run says so, and one arrow per row would say it again.
    const wrapped = runOf.get(line.t);
    if (wrapped && wrapped.row > 0 && holds(wrapped.owner, line.s)) {
      for (const id of line.ids) carried.add(id);
      inRun.add(line.t);
      continue;
    }
    crossing.push(line);
  }

  // Someone's lines: from where they stand, straight in to what they use.
  const turns = { left: 0, right: 0, top: 0 };
  for (const line of actorLines) {
    const actorIsSource = actorIds.has(line.s) && cells.get(line.s)?.role === "actor";
    const actor = cells.get(actorIsSource ? line.s : line.t);
    const used = cells.get(actorIsSource ? line.t : line.s);
    if (!actor || actor.role !== "actor" || !used) {
      if (cells.has(line.s) && cells.has(line.t)) (meetsGroup(line) ? around : crossing).push(line);
      continue;
    }
    const side = actor.side as "left" | "right" | "top";
    const target = chainOf(used.id)
      .map((id) => cells.get(id)!)
      .find((cell) => clear(cell, side));
    if (!target) {
      (meetsGroup(line) ? around : crossing).push(line);
      continue;
    }
    // Each bent line turns at its own place between the people and the
    // hierarchy, so two of them never share a stretch.
    const lanes = Math.max(1, Math.floor((m.actorGap - 20) / 8));
    const offset = 10 + 8 * (turns[side] % lanes);
    let path: Array<[number, number]>;
    if (side === "top") {
      const from = actor.x + actor.w / 2;
      const to = Math.round(Math.min(rightOf(target) - 12, Math.max(target.x + 12, from)));
      const turn = Math.round(bounds.y0 - offset);
      if (Math.abs(from - to) >= 1) turns[side] += 1;
      path =
        Math.abs(from - to) < 1
          ? [
              [from, bottomOf(actor)],
              [to, target.y],
            ]
          : [
              [from, bottomOf(actor)],
              [from, turn],
              [to, turn],
              [to, target.y],
            ];
    } else {
      const from = Math.round(actor.y + actor.h / 2);
      const to = Math.round(Math.min(bottomOf(target) - 10, Math.max(target.y + 10, from)));
      const edge = side === "left" ? rightOf(actor) : actor.x;
      const reach = side === "left" ? target.x : rightOf(target);
      const turn = Math.round(side === "left" ? bounds.x0 - offset : bounds.x1 + offset);
      if (Math.abs(from - to) >= 1) turns[side] += 1;
      path =
        Math.abs(from - to) < 1
          ? [
              [edge, from],
              [reach, to],
            ]
          : [
              [edge, from],
              [turn, from],
              [turn, to],
              [reach, to],
            ];
    }
    const from = actorIsSource ? actor.id : target.id;
    const to = actorIsSource ? target.id : actor.id;
    merge(keyOf("actor", from, to), keyOf("actor", to, from), line, () => ({
      from,
      to,
      kind: "actor",
      points: actorIsSource ? path : [...path].reverse(),
    }));
  }

  // A line no arrow can carry, from the edge of one cell to the edge of the
  // other, bowed so that two between the same pair part.
  const edgePoint = (cell: HierarchyCell, towards: [number, number]): [number, number] => {
    const cx = cell.x + cell.w / 2;
    const cy = cell.y + cell.h / 2;
    const dx = towards[0] - cx;
    const dy = towards[1] - cy;
    if (!dx && !dy) return [cx, cy];
    const scale = Math.min(dx ? cell.w / 2 / Math.abs(dx) : Infinity, dy ? cell.h / 2 / Math.abs(dy) : Infinity);
    return [Math.round(cx + dx * scale), Math.round(cy + dy * scale)];
  };
  const bowed = (s: HierarchyCell, t: HierarchyCell): Made => {
    const a = edgePoint(s, [t.x + t.w / 2, t.y + t.h / 2]);
    const b = edgePoint(t, [s.x + s.w / 2, s.y + s.h / 2]);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy) || 1;
    const bow = Math.min(60, length * 0.18);
    return {
      from: s.id,
      to: t.id,
      kind: "cross",
      curve: true,
      points: [a, [Math.round((a[0] + b[0]) / 2 - (dy / length) * bow), Math.round((a[1] + b[1]) / 2 + (dx / length) * bow)], b],
    };
  };
  for (const line of around) aroundTo(line);

  if (showAll) {
    for (const line of crossing) {
      const s = cells.get(line.s)!;
      const t = cells.get(line.t)!;
      merge(keyOf("cross", s.id, t.id), keyOf("cross", t.id, s.id), line, () => bowed(s, t));
    }
  } else {
    // Nothing floats. A cell that lines lead to, with no arrow able to reach
    // it or the frame it is in, would sit in the hierarchy looking as if it
    // hung from nothing: its nearest line is drawn after all, as a curve.
    const arrivedAt = new Set<string>(inRun);
    const touched = new Set<string>(inRun);
    const note = (link: HierarchyLink) => {
      for (const id of chainOf(link.to)) arrivedAt.add(id);
      for (const id of [...chainOf(link.from), ...chainOf(link.to)]) touched.add(id);
    };
    for (const link of links.values()) note(link);
    const distance = (line: Line): number => {
      const s = cells.get(line.s)!;
      const t = cells.get(line.t)!;
      const down = t.y - bottomOf(s);
      const across = Math.abs(s.x + s.w / 2 - (t.x + t.w / 2));
      return (down >= 0 ? down : 10_000 - down) + across / 4;
    };
    const nearestFirst = [...crossing].sort((p, q) => distance(p) - distance(q));
    for (const wants of ["arrival", "any"] as const) {
      for (const line of nearestFirst) {
        const floating =
          wants === "arrival"
            ? !chainOf(line.t).some((id) => arrivedAt.has(id))
            : !touched.has(line.s) || !touched.has(line.t);
        if (!floating) continue;
        const s = cells.get(line.s)!;
        const t = cells.get(line.t)!;
        merge(keyOf("cross", s.id, t.id), keyOf("cross", t.id, s.id), line, () => bowed(s, t));
        note(links.get(keyOf("cross", s.id, t.id)) ?? links.get(keyOf("cross", t.id, s.id))!);
      }
    }
    const missed = new Set<string>();
    for (const line of crossing) for (const id of line.ids) if (!carried.has(id)) missed.add(id);
    hidden.edges = [...missed];
  }

  // ── 8½. What is outside ───────────────────────────────────────────────────
  // What sends into the level stands in a grey row above it, what it only
  // sends to in a row below, round a frame of the level. A line reaches the
  // cell it is to where it has a clear run from the frame's edge; otherwise
  // it stops at the frame — it is into the level, not past what is in it —
  // or, when everything is shown, bows in to the cell.
  const fold = below.length ? below[below.length - 1] : null;
  /** A line to the focus itself: into the level, not to anything in it. */
  const LEVEL = "\u0000level";
  interface Crossing {
    cell: string;
    out: boolean;
    line: Line;
  }
  const outside = new Map<string, { node: DiagramNode; crossings: Crossing[] }>();
  const drawnAs = (unit: string): string | null => {
    const cell = rep.get(unit);
    return cell && cells.has(cell) ? cell : null;
  };
  const crossTo = (node: DiagramNode, crossing: Crossing) => {
    const entry = outside.get(node.id) ?? { node, crossings: [] };
    entry.crossings.push(crossing);
    outside.set(node.id, entry);
  };
  for (const c of crossers) {
    // A line to the focus itself is the level's, not a fold's.
    const cell = c.inner === null ? (fold ? null : LEVEL) : drawnAs(c.inner);
    if (cell === null) continue;
    crossTo(c.outer, { cell, out: c.out, line: { s: "", t: "", ids: c.ids, secondary: false, heads: c.heads, label: c.label, toGroup: c.group } });
  }
  if (fold && withContext) {
    // In a fold, the rest of its level is outside it too.
    for (const line of lines) {
      const s = drawnAs(line.s);
      const t = drawnAs(line.t);
      if (!s === !t) continue;
      const other = units.get(s ? line.t : line.s);
      if (other) crossTo(other.node, { cell: (s ?? t)!, out: !!s, line });
    }
  }

  if (outside.size && cells.size) {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const cell of cells.values()) {
      x0 = Math.min(x0, cell.x);
      y0 = Math.min(y0, cell.y);
      x1 = Math.max(x1, rightOf(cell));
      y1 = Math.max(y1, bottomOf(cell));
    }
    for (const link of links.values()) {
      for (const [x, y] of link.points) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    }
    const framed = fold ? visible.get(fold)?.node : focusId ? byId.get(focusId) : undefined;
    const frameLabel = fold ? `Under ${framed?.label ?? ""}` : (framed?.label ?? "");
    const frame: HierarchyCell = {
      id: `${BOUNDARY_NODE_PREFIX}${fold ?? focusId ?? ""}`,
      role: "boundary",
      x: Math.round(x0 - m.framePad),
      y: Math.round(y0 - m.framePad - m.frameHeader),
      w: Math.round(x1 - x0 + 2 * m.framePad),
      h: Math.round(y1 - y0 + 2 * m.framePad + m.frameHeader),
      label: frameLabel,
      kind: (framed?.kind as string) ?? "group",
      icon: (framed?.icon as string) ?? "none",
      description: "",
      depth: 0,
    };
    const obstacles = [...cells.values()];
    /** Where lines cross the frame's top edge on their way in: the frame's name goes between them. */
    const crossingTop: number[] = [];

    // Each side, most lines first: past `perRow` a side says how many more.
    const order = new Map(template.nodes.map((n, i) => [n.id, i]));
    const weight = (entry: { crossings: Crossing[] }) => entry.crossings.reduce((sum, c) => sum + c.line.ids.length, 0);
    const centreOf = (crossing: Crossing): number => {
      const cell = cells.get(crossing.cell);
      return cell ? cell.x + cell.w / 2 : frame.x + frame.w / 2;
    };
    const rowGap = Math.round(m.rowGap * 1.5);
    const placed: Array<{ ghost: HierarchyCell; crossings: Crossing[] }> = [];
    for (const side of ["top", "bottom"] as const) {
      let row = [...outside.values()].filter((entry) => entry.crossings.some((c) => !c.out) === (side === "top"));
      if (!row.length) continue;
      row.sort((p, q) => weight(q) - weight(p) || order.get(p.node.id)! - order.get(q.node.id)!);
      if (!showAll && row.length > m.perRow) {
        for (const entry of row.slice(m.perRow)) hidden.outside.push(entry.node.id);
        row = row.slice(0, m.perRow);
      }
      // Above or below what each one has lines to, as near as the row allows.
      const at = new Map(row.map((entry) => [entry.node.id, entry.crossings.reduce((sum, c) => sum + centreOf(c), 0) / entry.crossings.length]));
      row.sort((p, q) => at.get(p.node.id)! - at.get(q.node.id)! || order.get(p.node.id)! - order.get(q.node.id)!);
      // As wide as the level, shared out: one outside element is a layer across all of it.
      const span = Math.max(frame.w, row.length * m.cellMinWidth + (row.length - 1) * m.gap);
      const each = (span - (row.length - 1) * m.gap) / row.length;
      const left = frame.x + (frame.w - span) / 2;
      const y = side === "top" ? frame.y - rowGap - m.cellHeight : frame.y + frame.h + rowGap;
      row.forEach((entry, i) => {
        const x = Math.round(left + i * (each + m.gap));
        const node = entry.node;
        const ghost: HierarchyCell = {
          id: node.id,
          role: "context",
          x,
          y,
          w: Math.max(1, Math.round(left + i * (each + m.gap) + each) - x),
          h: m.cellHeight,
          label: node.label ?? "",
          kind: node.kind as string,
          icon: (node.icon as string) ?? "none",
          description: node.description ?? "",
          depth: 0,
          side,
        };
        placed.push({ ghost, crossings: entry.crossings });
      });
    }

    /** A clear stretch across `target`, from the frame's edge to it. */
    const runTo = (target: HierarchyCell, from: number, to: number): Span | null => {
      const lo = target.x + 10;
      const hi = rightOf(target) - 10;
      if (hi < lo) return null;
      let free: Span[] = [[lo, hi]];
      for (const box of obstacles) {
        if (box === target) continue;
        if (box.role === "frame" && holds(box.id, target.id)) continue;
        if (box.y >= to || box.y + box.h <= from) continue;
        const cut: Span = [box.x - 4, box.x + box.w + 4];
        free = free.flatMap(([p, q]): Span[] => {
          if (cut[1] <= p || cut[0] >= q) return [[p, q]];
          const parts: Span[] = [];
          if (cut[0] > p) parts.push([p, cut[0]]);
          if (cut[1] < q) parts.push([cut[1], q]);
          return parts;
        });
        if (!free.length) return null;
      }
      let best = free[0];
      for (const part of free) if (part[1] - part[0] > best[1] - best[0]) best = part;
      return best[1] - best[0] >= MIN_CHANNEL ? best : null;
    };
    const lanes = Math.max(1, Math.floor((rowGap - 16) / 8));
    let turn = 0;
    /**
     * From the ghost's edge to `x` on the frame's — always in that order —
     * straight where it can, else with one bend between the two.
     */
    const reach = (ghost: HierarchyCell, x: number): Array<[number, number]> => {
      const top = ghost.side === "top";
      const edge = top ? bottomOf(ghost) : ghost.y;
      const rim = top ? frame.y : bottomOf(frame);
      if (x >= ghost.x + 10 && x <= rightOf(ghost) - 10) {
        return [
          [x, edge],
          [x, rim],
        ];
      }
      const gx = Math.round(Math.min(rightOf(ghost) - 10, Math.max(ghost.x + 10, x)));
      const bend = Math.round(top ? edge + 10 + 8 * (turn % lanes) : rim + 10 + 8 * (turn % lanes));
      turn += 1;
      return [
        [gx, edge],
        [gx, bend],
        [x, bend],
        [x, rim],
      ];
    };
    for (const { ghost, crossings } of placed) {
      const top = ghost.side === "top";
      const toFrame: Crossing[] = [];
      for (const crossing of crossings) {
        const target = cells.get(crossing.cell);
        if (!target) {
          toFrame.push(crossing);
          continue;
        }
        const from = top ? frame.y : bottomOf(target);
        const to = top ? target.y : bottomOf(frame);
        const run = runTo(target, from, to);
        if (!run) {
          const [s, t] = crossing.out ? [target, ghost] : [ghost, target];
          const route = meetsGroup(crossing.line) ? wayRound(s, t, placed.map((p) => p.ghost), [frame]) : null;
          if (route && route.turns <= MOST_TURNS) {
            merge(keyOf("context", s.id, t.id), keyOf("context", t.id, s.id), crossing.line, () => alongRoute(s, t, route, "context"));
            // The frame's name goes clear of it, like any line across the top.
            route.points.slice(1).forEach(([x, y], i) => {
              const [px, py] = route.points[i];
              if (x === px && Math.min(y, py) <= frame.y + m.frameHeader && Math.max(y, py) >= frame.y) crossingTop.push(x);
            });
          } else if (showAll) {
            merge(keyOf("context", s.id, t.id), keyOf("context", t.id, s.id), crossing.line, () => ({ ...bowed(s, t), kind: "context" }));
          } else toFrame.push(crossing);
          continue;
        }
        // Under the ghost where the run allows, so it goes straight; kept
        // apart from the other arrows along all of it, from the ghost's edge in.
        const under: Span = [Math.max(run[0], ghost.x + 10), Math.min(run[1], rightOf(ghost) - 10)];
        const x = besideOthers(under[1] - under[0] >= MIN_CHANNEL ? under : run, top ? bottomOf(ghost) : from, top ? to : ghost.y);
        if (top) crossingTop.push(x);
        // From the ghost to the frame, then on in to the cell; turned round for a line out to it.
        const path: Array<[number, number]> = [...reach(ghost, x).slice(0, -1), [x, top ? target.y : bottomOf(target)]];
        const [s, t] = crossing.out ? [target.id, ghost.id] : [ghost.id, target.id];
        const points = crossing.out ? [...path].reverse() : path;
        merge(keyOf("context", s, t), keyOf("context", t, s), crossing.line, () => ({ from: s, to: t, kind: "context", points }));
      }
      for (const crossing of toFrame) {
        const [s, t] = crossing.out ? [frame.id, ghost.id] : [ghost.id, frame.id];
        merge(keyOf("context", s, t), keyOf("context", t, s), crossing.line, () => {
          const lo = Math.max(ghost.x, frame.x) + 10;
          const hi = Math.min(rightOf(ghost), rightOf(frame)) - 10;
          const ends = top ? ([bottomOf(ghost), frame.y] as const) : ([bottomOf(frame), ghost.y] as const);
          const x = hi >= lo ? besideOthers([lo, hi], ends[0], ends[1]) : Math.round(ghost.x + ghost.w / 2 < frame.x ? frame.x + 10 : rightOf(frame) - 10);
          const path = reach(ghost, x);
          return { from: s, to: t, kind: "context", points: crossing.out ? [...path].reverse() : path };
        });
      }
    }
    // The frame's name — in capitals, a little spaced — in the first stretch
    // of its top edge that no line crosses and that holds it, else the widest.
    const nameWidth = Math.ceil(titleWidthBound(frameLabel.toUpperCase(), 11) * 1.06) + 4;
    let stretches: Span[] = [[frame.x + 14, rightOf(frame) - 14]];
    for (const x of crossingTop) {
      stretches = stretches.flatMap(([p, q]): Span[] => {
        if (x + 8 <= p || x - 8 >= q) return [[p, q]];
        return [...(x - 8 > p ? [[p, x - 8] as Span] : []), ...(x + 8 < q ? [[x + 8, q] as Span] : [])];
      });
    }
    if (stretches.length) {
      let at = stretches.find(([p, q]) => q - p >= nameWidth);
      if (!at) for (const part of stretches) if (!at || part[1] - part[0] > at[1] - at[0]) at = part;
      frame.labelSpan = { x: Math.round(at![0] - frame.x), w: Math.round(Math.min(nameWidth, at![1] - at![0])) };
    }
    cells.set(frame.id, frame);
    for (const { ghost } of placed) cells.set(ghost.id, ghost);
  }

  // ── 9. From the top-left corner ───────────────────────────────────────────
  const all = [...cells.values()];
  const linkList = [...links.values()];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const grow = (x: number, y: number) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };
  for (const cell of all) {
    grow(cell.x, cell.y);
    grow(rightOf(cell), bottomOf(cell));
  }
  for (const link of linkList) for (const [x, y] of link.points) grow(x, y);
  if (!all.length) return { focusId, below, showAll, width: 0, height: 0, cells: [], links: [], cellOf: {}, hidden };
  for (const cell of all) {
    cell.x -= minX;
    cell.y -= minY;
  }
  for (const link of linkList) link.points = link.points.map(([x, y]): [number, number] => [x - minX, y - minY]);

  // Frames first, outermost first, so whatever draws them in order draws a
  // frame under what it holds.
  const rank = (cell: HierarchyCell) => (cell.role === "boundary" ? -1 : cell.role === "frame" ? 0 : 1);
  all.sort((p, q) => rank(p) - rank(q) || p.depth - q.depth || p.y - q.y || p.x - q.x);

  const cellOf: Record<string, string> = {};
  for (const node of template.nodes) {
    const unit = anchor(node.id);
    const cell = unit ? rep.get(unit) : undefined;
    if (cell && cells.has(cell)) cellOf[node.id] = cell;
  }
  for (const cell of all) if (cell.role === "context") cellOf[cell.id] = cell.id;
  return { focusId, below, showAll, width: maxX - minX, height: maxY - minY, cells: all, links: linkList, cellOf, hidden };
}

/**
 * Whether a level has a hierarchy worth showing: at least two elements with
 * a line between them, or a group with something in it. What a toggle asks
 * before offering the view.
 */
export function hasHierarchy(template: DiagramTemplate, opts: HierarchyOptions = {}): boolean {
  const view = hierarchyView(template, { ...opts, showAll: true });
  return view.links.length > 0 || view.cells.some((cell) => cell.role === "frame");
}
