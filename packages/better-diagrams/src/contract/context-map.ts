/**
 * context-map.ts — one box, and what is round it.
 *
 * A context map (the domain-driven design kind) is a picture of one thing's
 * relationships, and it reads by where they stand: what feeds it is on its
 * left, the interfaces it offers are on its right, and the technology it
 * stands on is below. No general layout gives that, because to one that ranks
 * boxes a database and an API are both "after" the service that uses them.
 *
 * The box in the middle is `settings.contextMap.hub`, or the best-connected
 * one. Every line to it runs level, one to a row, so a row is as tall as what
 * is on its line: the badges at its ends, and its words, which stand at the
 * middle box's end of it. The middle box is as tall as its rows. Five or more
 * boxes on one side stand in two columns, each line of the outer one passing
 * between two boxes of the inner, which halves the height.
 *
 * Which side a box goes on is read off its lines, and a person can overrule it
 * by dragging a line's end to another side of the middle box: a side somebody
 * chose is a side asked for.
 */
import { autoPlace, layoutGaps, type ArrangeOptions } from "./arrange";
import { CLOUD_COMPONENTS } from "./cloud";
import {
  alignedReach,
  endOffsets,
  endReach,
  endRoom,
  lineEndMarks,
  lineWordsRoom,
  stepBetween,
  type EndMarks,
  type EndRoom,
  type LabelAlign,
} from "./line-ends";
import { cardParentIdsOf, frameResolver, variantGroups } from "./layout-frames";
import { settleLines } from "./route-lines";
import {
  ANNOTATION_KINDS,
  captionReach,
  closedContainers,
  COLLAPSED_SIZE,
  CONTAINER_KINDS,
  hangAbove,
  hangBelow,
  KIND_DEFAULT_SIZE,
  KIND_SHAPES,
  POINT_KINDS,
  resolveRouting,
  type DiagramEdge,
  type DiagramNode,
  type DiagramTemplate,
  type EdgeAnchor,
  type EdgeAnchorSide,
  type EdgeRouting,
  type CaptionSide,
  type LevelSide,
} from "./schema";
import { isPointedShape } from "./shapes";
import { TURNS } from "./through";
import type { DiagramZone } from "./zones";

/** From the top of the middle box to its first line, and from its last to the foot: clear of its corners. */
const EDGE_INSET = 28;
/** A group's name takes the top of it. */
const TITLE_ROOM = 44;
const PAD = 24;
/** Lines with nothing at their ends are at least this far apart. */
const LINE_PITCH = 28;
/** Between a line and a box in another column that it passes. */
const PASS_CLEAR = 14;
/** Boxes on a side before it takes two columns. */
const TWO_COLUMNS = 5;
/** Between the boxes stacked in the middle one. */
const STACK_GAP = 18;
/** More boxes than this in the middle one are not a list. */
const MOST_STACKED = 10;
/** Between them and the technology at its foot. */
const FOOT_GAP = 32;
/** Boxes under the middle one before the rest take a second row, seen through the gaps in the first. */
const FOOT_ROW = 4;
/** The same, of what is only an icon and a name. */
const TIGHT_FOOT_ROW = 10;
/** Between lines that run down beside the boxes stacked in the middle one, to the technology at its foot. */
const CHANNEL_PITCH = 10;

/** Whether a kind is what a thing runs on: a store, a cache, a queue, a stream. */
export const isTechnologyKind = (kind: string): boolean => TECHNOLOGY_KINDS.has(kind);

/** What a thing runs on, by kind: a store, a cache, a queue, a stream. */
const TECHNOLOGY_KINDS: ReadonlySet<string> = new Set([
  "database",
  "queue",
  ...Object.values(CLOUD_COMPONENTS).flatMap((components) =>
    components.filter(({ role }) => ["database", "storage", "cache", "queue", "events"].includes(role)).map(({ id }) => id),
  ),
]);

/** A box this arrangement moves: one on the canvas itself, or a zone with everything in it. */
interface Item {
  id: string;
  node?: DiagramNode;
  zone?: DiagramZone;
  x: number;
  y: number;
  w: number;
  h: number;
  /** What its drawing takes past its box: a name under an icon, a bubble over a gate. */
  reach: { top: number; right: number; bottom: number; left: number };
}

/** A line between the middle box and another. */
interface Tie {
  edge: DiagramEdge;
  /** Which end of the line is at the middle box. */
  hubEnd: LabelAlign;
  /** The box each end is really on, which may be inside the item. */
  hubNode: string;
  itemNode: string;
}

type Region = "left" | "right" | "below" | "above";

interface Canvas {
  items: Map<string, Item>;
  /** The item a box is in, by the box's id. */
  itemOf: (id: string) => string | undefined;
  links: Array<{ edge: DiagramEdge; a: string; b: string }>;
}

const otherEnd = (end: LabelAlign): LabelAlign => (end === "start" ? "end" : "start");
const isNote = (item: Item) => !!item.node && ANNOTATION_KINDS.includes(item.node.kind as string);
const isPoint = (item: Item) => !!item.node && POINT_KINDS.includes(item.node.kind as string);
const pinnedBy = (anchor: EdgeAnchor | undefined) => (anchor && !anchor.auto ? anchor.side : undefined);

/** What stands on one canvas, and which of it is joined to what. */
function readCanvas(doc: DiagramTemplate, frame: string | null, containerKinds: readonly string[]): Canvas {
  const frameOf = frameResolver(doc, cardParentIdsOf(doc, containerKinds));
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const zones = new Map(frame === null ? (doc.zones ?? []).map((z) => [z.id, z]) : []);
  const closed = closedContainers(doc, { containerKinds });
  const leads = variantGroups(doc);
  const items = new Map<string, Item>();
  const top = new Map<string, string>();
  for (const n of doc.nodes) {
    if ((n.parentId ?? null) !== frame || frameOf(n.id) !== frame) continue;
    const zone = n.zoneId ? zones.get(n.zoneId) : undefined;
    if (zone) {
      const id = `zone\u0000${zone.id}`;
      top.set(n.id, id);
      if (!items.has(id)) items.set(id, { id, zone, x: zone.x, y: zone.y, w: zone.w, h: zone.h, reach: { top: 0, right: 0, bottom: 0, left: 0 } });
      continue;
    }
    const lead = leads.get(n.id) ?? n.id;
    top.set(n.id, lead);
    if (lead !== n.id || n.locked) continue;
    const size = closed.has(n.id) && containerKinds.includes(n.kind as string) ? COLLAPSED_SIZE : n;
    const { left, right } = captionReach(n);
    items.set(n.id, { id: n.id, node: n, x: n.x, y: n.y, w: size.w, h: size.h, reach: { top: hangAbove(n), right, bottom: hangBelow(n), left } });
  }
  const itemOf = (id: string) => {
    const guard = new Set<string>();
    for (let at = byId.get(id); at && !guard.has(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
      const found = top.get(at.id);
      if (found !== undefined) return items.has(found) ? found : undefined;
      guard.add(at.id);
    }
    return undefined;
  };
  const links: Canvas["links"] = [];
  for (const edge of doc.edges) {
    const a = itemOf(edge.source);
    const b = itemOf(edge.target);
    if (a !== undefined && b !== undefined && a !== b) links.push({ edge, a, b });
  }
  return { items, itemOf, links };
}

/** The item in the middle: the one asked for, else the one joined to the most others. */
function hubOf(doc: DiagramTemplate, { items, itemOf, links }: Canvas, containerKinds: readonly string[]): Item | undefined {
  const asked = doc.settings?.contextMap?.hub;
  const chosen = asked === undefined ? undefined : itemOf(asked);
  if (chosen !== undefined && !isNote(items.get(chosen)!)) return items.get(chosen);
  const near = new Map<string, Set<string>>();
  const count = new Map<string, number>();
  for (const { edge, a, b } of links) {
    for (const [id, other] of [[a, b], [b, a]] as const) {
      count.set(id, (count.get(id) ?? 0) + 1);
      if (edge.secondary) continue;
      const set = near.get(id) ?? new Set();
      near.set(id, set.add(other));
    }
  }
  const holds = (item: Item) => (item.zone || containerKinds.includes(item.node?.kind as string) ? 1 : 0);
  return [...items.values()]
    .filter((item) => count.has(item.id) && !isNote(item) && !isPoint(item))
    .sort((p, q) => (near.get(q.id)?.size ?? 0) - (near.get(p.id)?.size ?? 0) || holds(q) - holds(p) || count.get(q.id)! - count.get(p.id)!)[0];
}

/**
 * What a context map of this canvas is of: a box or a zone, by id, or
 * undefined for a canvas with nothing to map.
 */
export function contextMapHub(template: DiagramTemplate, opts: { frame?: string | null; containerKinds?: readonly string[] } = {}): string | undefined {
  const containerKinds = opts.containerKinds ?? CONTAINER_KINDS;
  const hub = hubOf(template, readCanvas(template, opts.frame ?? null, containerKinds), containerKinds);
  return hub?.node?.id ?? hub?.zone?.id;
}

/**
 * Arrange a document as context maps, one a canvas, and settle its lines. A
 * canvas with nothing joined to anything is arranged as "auto" would. Pure.
 */
export function contextMapLayout(template: DiagramTemplate, options: ArrangeOptions = {}): DiagramTemplate {
  const containerKinds = options.containerKinds ?? CONTAINER_KINDS;
  const frames = options.frames ?? "root";
  const canvases: Array<string | null> =
    frames === "root" ? [null] : frames === "all" ? [null, ...cardParentIdsOf(template, containerKinds)] : [frames.drill];
  const hubs = new Map<string | null, string>();
  /** The insides of boxes, each a context map of the box: its level is what sets things round it. */
  const insides: string[] = [];
  for (const frame of canvases) {
    const canvas = readCanvas(template, frame, containerKinds);
    const hub = hubOf(template, canvas, containerKinds);
    const asked = template.settings?.contextMap?.hub;
    if (frame !== null && !(hub && asked !== undefined && canvas.itemOf(asked) === hub.id)) insides.push(frame);
    else if (hub) hubs.set(frame, hub.id);
  }
  if (!hubs.size) return stackInsides(autoPlace(template, options), template, insides, containerKinds);

  // What is inside each group and zone is arranged first, as ever; then the
  // groups themselves are set round the middle. A middle box that was made
  // tall for the rows it had starts again from the height its kind has. Its
  // width it keeps, but only after the draft, which makes boxes of one kind
  // one size: the others are not to grow because this one had to.
  const plainHubs = new Set([...hubs.values()].filter((id) => !containerKinds.includes(template.nodes.find((n) => n.id === id)?.kind as string)));
  const widths = new Map<string, number>();
  const relaxed = {
    ...template,
    nodes: template.nodes.map((n) => {
      if (!plainHubs.has(n.id) || n.locked || n.fields?.length) return n;
      const usual = KIND_DEFAULT_SIZE[n.kind as string] ?? KIND_DEFAULT_SIZE.default!;
      widths.set(n.id, n.w);
      return { ...n, w: Math.min(n.w, usual.w), h: Math.min(n.h, usual.h) };
    }),
  };
  // The lines between those are spaced here, not there: what they say is left
  // out, or a word added to one would rearrange the group it goes to.
  const between = new Set(canvases.flatMap((frame) => readCanvas(template, frame, containerKinds).links.map(({ edge }) => edge.id)));
  const bare = relaxed.edges.map((e): DiagramEdge => (between.has(e.id) ? { ...unrouted(e), label: "", tech: undefined, date: undefined, seq: undefined, labelAlign: undefined, startBadge: undefined, endBadge: undefined } : e));
  const drafted = autoPlace({ ...relaxed, edges: bare }, { ...options, draft: true });
  const whole = new Map(template.edges.map((e) => [e.id, e]));
  let doc: DiagramTemplate = {
    ...drafted,
    nodes: drafted.nodes.map((n) => (n.w < (widths.get(n.id) ?? 0) ? { ...n, w: widths.get(n.id)! } : n)),
    edges: drafted.edges.map((e) => (between.has(e.id) ? whole.get(e.id)! : e)),
  };
  const held = new Map<string, Set<LabelAlign>>();
  for (const [frame, hub] of hubs) doc = arrangeRound(doc, template, frame, hub, { ...options, containerKinds }, held);

  // The rows are the picture: the ends are held where they were put while the
  // rest of the lines find their way, then handed back to the next Tidy.
  const settled = settleLines(doc, { containerKinds, frames, keepSides: true, ...(options.draft ? { draft: true } : {}) });
  return stackInsides({ ...settled, edges: marked(settled.edges, held) }, template, insides, containerKinds);
}

/**
 * The insides of boxes as a context map draws the middle box: with nothing said
 * between them, what is inside is a list, one above another, and what it runs on
 * at the foot. Joined to each other they are a diagram, and stay as placed.
 */
function stackInsides(doc: DiagramTemplate, given: DiagramTemplate, frames: readonly string[], containerKinds: readonly string[]): DiagramTemplate {
  const at = new Map<string, { x: number; y: number }>();
  for (const frame of frames) {
    const { items, links } = readCanvas(doc, frame, containerKinds);
    const members = doc.nodes.filter((n) => n.parentId === frame && !n.outside);
    const list = [...items.values()].filter((item) => !isNote(item));
    if (list.length < 2 || list.length > MOST_STACKED || list.length !== members.length || links.length) continue;
    const was = new Map(given.nodes.map((n) => [n.id, n]));
    const order = [...list].sort((p, q) => Number(isTechnologyKind(p.node!.kind as string)) - Number(isTechnologyKind(q.node!.kind as string)) || was.get(p.id)!.y - was.get(q.id)!.y || was.get(p.id)!.x - was.get(q.id)!.x);
    const wide = Math.max(...order.map((item) => item.w));
    let y = TITLE_ROOM + 4;
    let above: Item | undefined;
    for (const item of order) {
      const foot = above && !isTechnologyKind(above.node!.kind as string) && isTechnologyKind(item.node!.kind as string);
      y += (above ? (foot ? FOOT_GAP : STACK_GAP) : 0) + item.reach.top;
      at.set(item.id, { x: Math.round(PAD + (wide - item.w) / 2), y: Math.round(y) });
      y += item.h + item.reach.bottom;
      above = item;
    }
  }
  return at.size ? { ...doc, nodes: doc.nodes.map((n) => ({ ...n, ...at.get(n.id) })) } : doc;
}

/** A line without the ends and the route an arrangement gave it. */
function unrouted(edge: DiagramEdge): DiagramEdge {
  const { points, start, end, ...rest } = edge;
  const drawn = points && pinnedBy(start) && pinnedBy(end);
  return { ...rest, ...(pinnedBy(start) ? { start } : {}), ...(pinnedBy(end) ? { end } : {}), ...(drawn ? { points } : {}) };
}

// ─── Rows: one side of the middle box ────────────────────────────────────────

/** A box beside the middle one, and its lines across to it. */
interface Row {
  item: Item;
  ties: Tie[];
  /** The box inside the middle one that every line of it goes to. */
  child?: string;
  /** Each line's height, down from the item's top. */
  lines: number[];
  hubRooms: EndRoom[];
}

interface PlacedRow {
  row: Row;
  /** 0 beside the middle box, 1 outside that. */
  column: number;
  /** The height of its first line. */
  y: number;
}

const firstLine = ({ y }: PlacedRow) => y;
const lastLine = ({ row, y }: PlacedRow) => y + row.lines[row.lines.length - 1]! - row.lines[0]!;
const itemTop = ({ row, y }: PlacedRow) => y - row.lines[0]!;

/** The rows of one side, placed from the top down, each as high as what is above it allows. */
class Side {
  readonly rows: PlacedRow[] = [];
  constructor(
    private readonly top: number,
    private readonly nodeGap: number,
    private readonly columns: 1 | 2,
  ) {}

  private column(index: number): number {
    // The outer column first: read from the edge of the page inward.
    return this.columns === 2 ? 1 - (index % 2) : 0;
  }

  private earliest(row: Row, column: number, placed: readonly PlacedRow[]): number {
    const above = row.lines[0]! + row.item.reach.top;
    let y = this.top + Math.max(0, row.hubRooms[0]!.before - EDGE_INSET / 2);
    for (const p of placed) {
      const below = itemTop(p) + p.row.item.h + p.row.item.reach.bottom;
      y = Math.max(y, lastLine(p) + Math.max(LINE_PITCH, stepBetween(p.row.hubRooms[p.row.hubRooms.length - 1]!, row.hubRooms[0]!)));
      if (p.column === column) y = Math.max(y, below + this.nodeGap + above);
      // The outer box's lines pass the inner box: over it, or under it.
      else if (column > p.column) y = Math.max(y, below + PASS_CLEAR);
      else y = Math.max(y, lastLine(p) + PASS_CLEAR + above);
    }
    return y;
  }

  /** Where these rows would go, without putting them there. */
  plan(rows: readonly Row[]): PlacedRow[] {
    const placed = [...this.rows];
    for (const row of rows) {
      const column = this.column(placed.length);
      placed.push({ row, column, y: this.earliest(row, column, placed) });
    }
    return placed.slice(this.rows.length);
  }

  add(planned: readonly PlacedRow[], lower = 0): void {
    for (const p of planned) this.rows.push({ ...p, y: p.y + lower });
  }

  lower(by: number): void {
    for (const p of this.rows) p.y += by;
  }

  get first(): number {
    return Math.min(...this.rows.map(firstLine));
  }

  /** The lowest the middle box has to reach for its lines on this side. */
  get foot(): number {
    return Math.max(0, ...this.rows.map((p) => lastLine(p) + Math.max(EDGE_INSET, p.row.hubRooms[p.row.hubRooms.length - 1]!.after)));
  }
}

const middle = (rows: readonly PlacedRow[]) => (firstLine(rows[0]!) + lastLine(rows[rows.length - 1]!)) / 2;

// ─── The arrangement ─────────────────────────────────────────────────────────

// ─── One box's own level ─────────────────────────────────────────────────────

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A frame with what is in it, and what stands round it. */
export interface RoundInput {
  /** The frame, its box in the same coordinates as `inside`. */
  frame: DiagramNode;
  /** What it holds, each at its place and the size it is drawn. */
  inside: readonly DiagramNode[];
  /** What stands round it, joined to it or not. Their places are what is asked for. */
  beside: readonly DiagramNode[];
  /** The side each of those stands on. */
  sides: ReadonlyMap<string, LevelSide>;
  edges: readonly DiagramEdge[];
  settings?: DiagramTemplate["settings"];
  routing?: EdgeRouting;
}

export interface RoundPlan {
  /** The frame, as big as its lines and what is under it need. What it holds has not moved. */
  frame: Rect;
  at: Map<string, { x: number; y: number }>;
  /** The lines, their ends set and their words by the frame. */
  edges: DiagramEdge[];
  /** The side each name goes on, for what is drawn as a mark with its name outside it. */
  captions?: ReadonlyMap<string, CaptionSide>;
}

/**
 * Set things out round a frame as a context map does, on the sides given, with
 * everything in the frame left where it is: what a level shows when a box is
 * opened. Pure, and quick enough to run while a box is dragged.
 */
export function placeRound(input: RoundInput, { tight, ...options }: Pick<ArrangeOptions, "containerKinds" | "rankGap" | "nodeGap"> & Pick<RoundOptions, "tight"> = {}): RoundPlan {
  const { doc, regions } = roundDocument(input);
  const held = new Map<string, Set<LabelAlign>>();
  const set = arrangeRound(doc, doc, null, input.frame.id, { ...options, containerKinds: options.containerKinds ?? CONTAINER_KINDS }, held, { sides: regions, keepInside: true, tight });
  const byId = new Map(set.nodes.map((n) => [n.id, n]));
  const hub = byId.get(input.frame.id)!;
  // What it holds stays put, so the frame and everything round it are placed from that.
  const still = input.inside[0];
  const origin = still ? { x: still.x - byId.get(still.id)!.x, y: still.y - byId.get(still.id)!.y } : { x: input.frame.x, y: input.frame.y };
  return {
    frame: { x: origin.x, y: origin.y, w: hub.w, h: hub.h },
    at: new Map(input.beside.map((n) => [n.id, { x: byId.get(n.id)!.x - hub.x + origin.x, y: byId.get(n.id)!.y - hub.y + origin.y }])),
    edges: marked(set.edges, held).map((e) => (e.points && held.has(e.id) ? { ...e, points: e.points.map(([x, y]): [number, number] => [Math.round(x - hub.x + origin.x), Math.round(y - hub.y + origin.y)]) } : e)),
  };
}

/** A frame and what is round it as a document of its own, everything in the frame relative to it. */
function roundDocument({ frame, inside, beside, sides, edges, settings, routing }: RoundInput): { doc: DiagramTemplate; regions: Map<string, Region> } {
  const loose = (n: DiagramNode): DiagramNode => {
    const { locked: _locked, providers: _providers, outside: _outside, collapsed: _collapsed, ...rest } = n;
    return { ...rest, zoneId: null, parentId: null };
  };
  const { contextMap: _contextMap, ...kept } = settings ?? {};
  return {
    doc: {
      version: 1,
      ...(routing ? { meta: { routing } } : {}),
      ...(settings ? { settings: kept } : {}),
      nodes: [
        loose(frame),
        ...inside.map((n) => ({ ...loose(n), parentId: frame.id, x: n.x - frame.x, y: n.y - frame.y })),
        ...beside.map((n) => ({ ...loose(n), x: 0, y: 0 })),
      ],
      edges: [...edges],
    },
    regions: new Map([...sides].map(([id, side]) => [id, side === "bottom" ? "below" : side === "top" ? "above" : side])),
  };
}

/** Lines with the ends an arrangement put somewhere marked as its own, for the next one to move. */
function marked(edges: readonly DiagramEdge[], held: ReadonlyMap<string, ReadonlySet<LabelAlign>>): DiagramEdge[] {
  return edges.map((e) => {
    const ends = held.get(e.id);
    if (!ends) return e;
    return {
      ...e,
      ...(ends.has("start") && e.start ? { start: { ...e.start, auto: true } } : {}),
      ...(ends.has("end") && e.end ? { end: { ...e.end, auto: true } } : {}),
    };
  });
}

/** What `placeRound` asks of the arrangement beyond a canvas's own. */
interface RoundOptions {
  /** Every side in one column, however many stand on it, a longer row underneath, and all as near as what is on the lines lets them be. */
  tight?: boolean;
  /** The side each of these stands on, whatever its lines say, and whether it has any. */
  sides?: ReadonlyMap<string, Region>;
  /** What is in the middle box stays as it is, one box to another. */
  keepInside?: boolean;
}

function arrangeRound(
  doc: DiagramTemplate,
  given: DiagramTemplate,
  frame: string | null,
  hubId: string,
  options: ArrangeOptions & { containerKinds: readonly string[] },
  held: Map<string, Set<LabelAlign>>,
  round: RoundOptions = {},
): DiagramTemplate {
  const canvas = readCanvas(doc, frame, options.containerKinds);
  const { items, itemOf, links } = canvas;
  const hub = items.get(hubId);
  if (!hub) return doc;
  const { rankGap, nodeGap } = layoutGaps(doc, options);
  const widthOf = (item: Item) => item.w + item.reach.left + item.reach.right;
  const heightOf = (item: Item) => item.h + item.reach.top + item.reach.bottom;
  const byId = new Map(doc.nodes.map((n) => [n.id, n]));
  const leads = variantGroups(doc);
  const notation = doc.settings?.notation;

  /** A box's place in the item it is in, down and across from the item's corner. */
  const within = (id: string, item: Item): { x: number; y: number; w: number; h: number } => {
    const n = byId.get(id)!;
    if (id === item.id || leads.get(id) === item.id) return { x: 0, y: 0, w: item.w, h: item.h };
    let { x, y } = n;
    const guard = new Set([id]);
    for (let p = n.parentId; p && p !== item.id && p !== frame && !guard.has(p); p = byId.get(p)?.parentId ?? null) {
      guard.add(p);
      const parent = byId.get(p);
      if (!parent) break;
      x += parent.x;
      y += parent.y;
    }
    // A zone's members are placed on the canvas, not in the zone.
    return item.zone ? { x: x - item.zone.x, y: y - item.zone.y, w: n.w, h: n.h } : { x, y, w: n.w, h: n.h };
  };

  // ── Who stands where ──
  const ties = new Map<string, Tie[]>();
  /** Lines to another provider's version of a box: drawn where the one that stands for it is. */
  const echoes: Tie[] = [];
  for (const { edge, a, b } of links) {
    if (a !== hub.id && b !== hub.id) continue;
    const hubEnd: LabelAlign = a === hub.id ? "start" : "end";
    const [hubNode, itemNode] = hubEnd === "start" ? [edge.source, edge.target] : [edge.target, edge.source];
    const tie: Tie = { edge, hubEnd, hubNode, itemNode };
    const item = hubEnd === "start" ? b : a;
    if (leads.get(itemNode) !== undefined && leads.get(itemNode) !== itemNode) echoes.push(tie);
    else (ties.get(item) ?? ties.set(item, []).get(item)!).push(tie);
  }
  for (const id of round.sides?.keys() ?? []) if (items.has(id) && !ties.has(id)) ties.set(id, []);
  const regionOf = (item: Item, lines: readonly Tie[]): Region => {
    const told = round.sides?.get(item.id);
    if (told) return told;
    for (const { edge, hubEnd } of lines) {
      const side = pinnedBy(edge[hubEnd]);
      if (side) return side === "top" ? "above" : side === "bottom" ? "below" : side;
    }
    const out = lines.filter((t) => t.hubEnd === "start").length;
    if (out > 0 && TECHNOLOGY_KINDS.has(item.node?.kind as string)) return "below";
    if (out * 2 === lines.length) return lines[0]!.hubEnd === "start" ? "right" : "left";
    return out * 2 > lines.length ? "right" : "left";
  };
  const region = new Map<string, Region>();
  const steps = new Map<string, number>([[hub.id, 0]]);
  for (const item of items.values()) {
    const lines = ties.get(item.id);
    if (!lines) continue;
    region.set(item.id, regionOf(item, lines));
    steps.set(item.id, 1);
  }
  // What is joined only to those stands beyond them, on the same side.
  for (let queue = [...region.keys()]; queue.length; ) {
    const next: string[] = [];
    for (const id of queue) {
      for (const { a, b } of links) {
        const other = a === id ? b : b === id ? a : undefined;
        if (other === undefined || steps.has(other)) continue;
        steps.set(other, steps.get(id)! + 1);
        region.set(other, region.get(id)!);
        next.push(other);
      }
    }
    queue = next;
  }
  const inRegion = (where: Region, step: (n: number) => boolean) =>
    [...items.values()].filter((item) => region.get(item.id) === where && step(steps.get(item.id)!));

  // ── The lines, measured ──
  const marksOf = (tie: Tie) => {
    const marks = lineEndMarks(tie.edge, notation);
    return { hub: marks[tie.hubEnd], item: marks[otherEnd(tie.hubEnd)] };
  };
  const worded = (e: DiagramEdge) => !!(e.label || e.tech || e.date || e.seq);
  /** The sides with a line that goes on into the middle box, to something inside it. */
  const entered = new Set([...ties].flatMap(([id, list]) => (list.some((tie) => tie.hubNode !== hub.node?.id) ? [region.get(id)!] : [])));
  /** Words stand by the middle box, where the eye starts; or, on a side whose lines go on into it, by the other one, clear of the frame they cross. */
  const wordsEnd = (tie: Tie): LabelAlign | undefined =>
    worded(tie.edge) ? (tie.edge.labelAlign ?? (entered.has(region.get(itemOf(tie.itemNode)!)!) ? otherEnd(tie.hubEnd) : tie.hubEnd)) : undefined;
  const lengthOf = (tie: Tie, side: EdgeAnchorSide): number => {
    const { hub: near, item: far } = marksOf(tie);
    const [mine, theirs]: [EndMarks, EndMarks] = wordsEnd(tie) === tie.hubEnd ? [near, far] : [far, near];
    const bare = round.tight ? 24 : 48;
    return worded(tie.edge) ? alignedReach(mine, side, tie.edge) + endReach(theirs, side) + bare : endReach(near, side) + endReach(far, side) + bare;
  };
  const roomsOf = (tie: Tie, side: EdgeAnchorSide, run: number) => {
    const marks = marksOf(tie);
    const at = wordsEnd(tie);
    const words = { ...tie.edge, run };
    // Whichever end the words are at, the line above has to clear them.
    return at === undefined || at === tie.hubEnd
      ? endRoom(marks.hub, side, at ? words : undefined)
      : widerRoom(endRoom(marks.hub, side), endRoom(marks.item, side, words));
  };

  const rowsOf = (where: "left" | "right", gap: number): Row[] =>
    inRegion(where, (n) => n === 1).map((item) => {
      const mine = ties.get(item.id)!;
      // Lines to one box fan out from its middle; lines to several inside it, from the middle of each.
      const byBox = new Map<string, Tie[]>();
      for (const tie of mine) (byBox.get(tie.itemNode) ?? byBox.set(tie.itemNode, []).get(tie.itemNode)!).push(tie);
      const spread = [...byBox].flatMap(([id, list]) => {
        const box = within(id, item);
        const rooms = list.map((tie) => roomsOf(tie, where, gap));
        const offsets = endOffsets(rooms, LINE_PITCH - 8, Math.max(0, box.h - 16));
        const from = box.y + box.h / 2 - offsets[offsets.length - 1]! / 2;
        return list.map((tie, i) => ({ tie, room: rooms[i]!, at: from + offsets[i]! }));
      });
      // Joined to nothing, it still takes the row its middle is on.
      if (!spread.length) return { item, ties: [], lines: [item.h / 2], hubRooms: [endRoom(lineEndMarks({}, notation).start, where)] };
      spread.sort((p, q) => p.at - q.at);
      const child = mine[0]!.hubNode;
      return {
        item,
        ties: spread.map((s) => s.tie),
        ...(child !== hub.node?.id && mine.every((tie) => tie.hubNode === child) ? { child } : {}),
        lines: spread.map((s) => s.at),
        hubRooms: spread.map((s) => s.room),
      };
    });
  const gapOn = (where: "left" | "right") =>
    Math.max(rankGap, ...inRegion(where, (n) => n === 1).flatMap((item) => ties.get(item.id)!.map((tie) => lengthOf(tie, where))));
  const gaps = { left: gapOn("left"), right: gapOn("right") };
  const rows = { left: rowsOf("left", gaps.left), right: rowsOf("right", gaps.right) };

  // ── The middle box, and the rows either side of it ──
  const open = !!hub.node && options.containerKinds.includes(hub.node.kind as string) && hub.h !== COLLAPSED_SIZE.h;
  const framed = open || !!hub.zone;
  const bodyTop = framed ? TITLE_ROOM : 0;
  const sides = {
    left: new Side(bodyTop + EDGE_INSET, nodeGap, round.tight ? 1 : columnsFor(rows.left)),
    right: new Side(bodyTop + EDGE_INSET, nodeGap, round.tight ? 1 : columnsFor(rows.right)),
  };
  const members = open ? doc.nodes.filter((n) => n.parentId === hub.id) : [];
  const memberIds = new Set(members.map((n) => n.id));
  const inside = doc.edges.filter((e) => memberIds.has(e.source) && memberIds.has(e.target) && e.source !== e.target);
  const isTech = (n: DiagramNode) => TECHNOLOGY_KINDS.has(n.kind as string);
  // Boxes with nothing said between them are a list, and read as one. Joined to
  // each other they are a diagram of their own, arranged as one.
  const joined = inside.some((e) => !isTech(byId.get(e.source)!) && !isTech(byId.get(e.target)!));
  const stacked = !round.keepInside && members.length > 0 && members.length <= MOST_STACKED && !joined && !members.some((n) => n.locked) && !variantGroupsIn(leads, memberIds);
  /** Where the boxes in the middle one go, across from the left of what holds them. */
  const places = new Map<string, { x: number; y: number }>();
  const heights = { hub: hub.node && !framed ? hub.h : 0, width: hub.w };
  const attached = (where: "left" | "right", id: string) => rows[where].filter((row) => row.child === id);
  const hasLines = (n: DiagramNode) => attached("left", n.id).length > 0 || attached("right", n.id).length > 0;
  const foot = stacked ? members.filter((n) => isTech(n) && !hasLines(n)) : [];
  const list = stacked ? members.filter((n) => !foot.includes(n)) : [];

  // ── Lines from the stacked boxes to the technology at the foot ──
  // Past the boxes between, they go down a channel at one side of the stack:
  // the side with fewer lines out of it to cross. Lines on out of the middle
  // box need none: they run straight on down, behind what is under them.
  const enteringBadge = (where: "left" | "right") =>
    Math.max(0, ...rows[where].flatMap((row) => row.ties.filter((tie) => tie.hubNode !== hub.node?.id).map((tie) => endReach(marksOf(tie).hub, where))));
  const entering = (where: "left" | "right") => rows[where].filter((row) => row.ties.some((tie) => tie.hubNode !== hub.node?.id)).length;
  const channelSide = entering("right") <= entering("left") ? "right" : "left";
  const drops = (foot.length ? doc.edges : []).flatMap((edge): Drop[] => {
    for (const [end, child, other] of [["start", edge.source, edge.target], ["end", edge.target, edge.source]] as const) {
      const from = list.findIndex((n) => n.id === child);
      if (from < 0 || pinnedBy(edge.start) || pinnedBy(edge.end)) continue;
      const to = foot.findIndex((n) => n.id === other);
      if (to >= 0) return [{ edge, childEnd: end, box: child, to, straight: from === list.length - 1 && to === 0 }];
    }
    return [];
  });
  const inChannel = drops.filter((drop) => !drop.straight);
  const channelWords = Math.max(0, ...inChannel.map(({ edge }) => (worded(edge) ? (lineWordsRoom({ label: edge.label, tech: edge.tech }).labelW ?? 0) / 2 + 6 : 0)));
  /** From the boxes to the nearest line: past every badge on that side of them. */
  const channelStart = Math.max(16, channelWords, enteringBadge(channelSide) + 8, ...inChannel.map(({ edge, childEnd }) => endReach(lineEndMarks(edge, notation)[childEnd], channelSide) + 8));
  const channelRoom = inChannel.length ? channelStart + (inChannel.length - 1) * CHANNEL_PITCH + Math.max(14, channelWords) : 0;
  const padding = (where: "left" | "right") => Math.max(PAD, enteringBadge(where) > 0 ? enteringBadge(where) + 10 : 0, where === channelSide ? channelRoom : 0);
  let stackWidth = 0;

  if (stacked) {
    let cursor = TITLE_ROOM + 4;
    for (const n of list) {
      let y = cursor + hangAbove(n);
      const plans = (["left", "right"] as const).map((where) => ({ where, plan: sides[where].plan(attached(where, n.id)) }));
      for (const { plan } of plans) if (plan.length) y = Math.max(y, middle(plan) - n.h / 2);
      for (const { where, plan } of plans) if (plan.length) sides[where].add(plan, y + n.h / 2 - middle(plan));
      places.set(n.id, { x: 0, y });
      cursor = y + n.h + hangBelow(n) + STACK_GAP;
    }
    const wide = Math.max(...members.map((n) => n.w));
    stackWidth = padding("left") + wide + padding("right");
    for (const n of members) places.set(n.id, { x: padding("left") + (wide - n.w) / 2, y: places.get(n.id)?.y ?? 0 });
    heights.width = Math.max(stackWidth, minimumWidth(hub.node!));
    heights.hub = cursor - STACK_GAP + PAD;
    if (foot.length) {
      const tall = foot.reduce((sum, n) => sum + n.h + hangAbove(n) + hangBelow(n) + STACK_GAP, -STACK_GAP);
      heights.hub += (list.length ? FOOT_GAP - PAD + STACK_GAP : 0) + tall + (list.length ? 0 : STACK_GAP);
    }
    finishSides();
    let y = heights.hub - PAD;
    for (const n of [...foot].reverse()) {
      y -= n.h + hangBelow(n);
      places.set(n.id, { x: places.get(n.id)!.x, y });
      y -= hangAbove(n) + STACK_GAP;
    }
  } else {
    if (framed) heights.hub = hub.h;
    // Boxes the general layout placed: what goes to each, as near level with it
    // as it can be. The first may want more over it than the box has: then what
    // is inside comes down to meet it.
    const own = (["left", "right"] as const).map((where) => ({
      where,
      boxes: [...new Set(rows[where].flatMap((row) => row.child ?? []))]
        .map((id) => ({ id, y: within(id, hub).y + within(id, hub).h / 2 }))
        .sort((p, q) => p.y - q.y),
    }));
    const lower = open && !members.some((n) => n.locked)
      ? Math.max(0, ...own.flatMap(({ where, boxes }) => boxes.slice(0, 1).map(({ id, y }) => middle(sides[where].plan(attached(where, id))) - y)))
      : 0;
    for (const { where, boxes } of own) {
      for (const { id, y } of boxes) {
        const plan = sides[where].plan(attached(where, id));
        sides[where].add(plan, Math.max(0, y + lower - middle(plan)));
      }
    }
    if (open) {
      heights.hub += lower;
      stackWidth = hub.w;
      if (!members.some((n) => n.locked)) for (const n of members) places.set(n.id, { x: n.x, y: n.y + lower });
    }
    const body = heights.hub;
    finishSides();
    // Made taller for its rows, a box whose rows go to none of what it holds holds it in the middle.
    if (round.keepInside && !rows.left.some((row) => row.child) && !rows.right.some((row) => row.child)) {
      for (const [id, p] of places) places.set(id, { x: p.x, y: p.y + (heights.hub - body) / 2 });
    }
  }

  /** The rows that go to the middle box itself, then the height it needs, then a short side set level with the middle of it. */
  function finishSides(): void {
    const loose = (["left", "right"] as const).filter((where) => !rows[where].some((row) => row.child));
    for (const where of ["left", "right"] as const) sides[where].add(sides[where].plan(rows[where].filter((row) => !row.child)));
    heights.hub = Math.max(heights.hub, sides.left.foot, sides.right.foot);
    for (const where of loose) {
      const side = sides[where];
      if (!side.rows.length) continue;
      const lines = side.rows;
      const spare = (bodyTop + heights.hub) / 2 - (side.first + Math.max(...lines.map(lastLine))) / 2;
      if (spare > 0) side.lower(spare);
    }
  }

  // ── Under it, and over it ──
  const footRow = round.tight ? TIGHT_FOOT_ROW : FOOT_ROW;
  const shelved = { below: shelfOf("below"), above: shelfOf("above") };
  if (!hub.zone) heights.width = Math.max(heights.width, shelved.below.reach * 2 + EDGE_INSET * 2, shelved.above.reach * 2 + EDGE_INSET * 2);

  /** The boxes a side of the middle one has, in one row or two, each where a line straight across finds it. */
  function shelfOf(where: "below" | "above") {
    const face: EdgeAnchorSide = where === "below" ? "bottom" : "top";
    const all = where === "below" ? underOrder() : inRegion(where, (n) => n === 1);
    /** Those that go straight there: from the middle box, or out through the foot of it from one inside. */
    const lines = all.map((item) => ties.get(item.id)!.filter((tie) => tie.hubNode === hub!.node?.id || (where === "below" && fromInside(tie))));
    // Those from inside turn once they are out, between what stands at one end and at the other.
    const turned = lines.flat().filter(fromInside).map((tie) => {
      const { hub: near, item: far } = marksOf(tie);
      return Math.max((endReach(near, "bottom") + 8) / TURNS[0], ((worded(tie.edge) ? alignedReach(far, "top", tie.edge) : endReach(far, "top")) + 10) / (1 - TURNS[1]));
    });
    const length = Math.max(where === "below" ? 72 : 56, ...turned, ...all.flatMap((item) => ties.get(item.id)!.map((tie) => lengthOf(tie, face))));
    const own = all.filter((item) => ties.get(item.id)!.some((tie) => tie.hubNode === hub!.node?.id));
    return { all, lines, length, ...spreadOut(all, lines, face, own) };
  }

  /** Boxes in a row, or in two with the second's between the first's, by how far from the middle each one's middle is. */
  function spreadOut(all: readonly Item[], lines: ReadonlyArray<readonly Tie[]>, face: EdgeAnchorSide, own: readonly Item[]) {
    const rooms = lines.map((mine) => mine.map((tie) => roomsOf(tie, face, Infinity)));
    const step = Math.max(0, ...rooms.flat().map((room) => stepBetween(room, room)));
    const near = all.slice(0, all.length > footRow ? Math.ceil((all.length + 1) / 2) : all.length);
    const beyond = all.slice(near.length);
    const centres = new Map<string, number>();
    let across = 0;
    near.forEach((item, i) => {
      if (i > 0) across += Math.max((widthOf(near[i - 1]!) + widthOf(item)) / 2 + nodeGap, step * (beyond.length ? 2 : 1));
      centres.set(item.id, across);
    });
    for (const item of near) centres.set(item.id, centres.get(item.id)! - across / 2);
    const skip = Math.floor((near.length - 1 - beyond.length) / 2);
    beyond.forEach((item, i) => {
      const left = near[skip + i]!;
      const right = near[skip + i + 1]!;
      centres.set(item.id, (centres.get(left.id)! + widthOf(left) / 2 + centres.get(right.id)! - widthOf(right) / 2) / 2);
    });
    const reach = Math.max(0, ...own.map((item) => Math.abs(centres.get(item.id)!)));
    return { near, beyond, rooms, centres, reach };
  }

  /** Whether a line is from a box in the middle one, which runs straight out of it. */
  function fromInside(tie: Tie): boolean {
    return open && tie.hubNode !== hub!.node?.id;
  }

  /** What is under the middle box, in the order its lines come down in: those from inside together, from left to right, and the box's own either side. */
  function underOrder(): Item[] {
    const all = inRegion("below", (n) => n === 1);
    const from = new Map<Item, number>();
    for (const item of all) {
      const middles = ties.get(item.id)!.filter(fromInside).map((tie) => within(tie.hubNode, hub!)).map(({ x, w }) => (stacked ? 0 : x + w / 2));
      if (middles.length) from.set(item, middles.reduce((sum, x) => sum + x, 0) / middles.length);
    }
    if (!from.size) return all;
    const through = [...from.keys()].sort((p, q) => from.get(p)! - from.get(q)!);
    const own = all.filter((item) => !from.has(item));
    // In two rows, what a line has to turn toward is in the first.
    const before = all.length > footRow ? 0 : Math.floor(own.length / 2);
    return [...own.slice(0, before), ...through, ...own.slice(before)];
  }
  // The middle box is only as big as its rows and what is in it, and never cuts into a zone's.
  const size = hub.zone ? { w: hub.w, h: Math.max(hub.h, heights.hub) } : { w: Math.ceil(heights.width), h: Math.ceil(heights.hub) };

  // ── Everything's place, with the middle box's corner at the origin ──
  const at = new Map<string, { x: number; y: number }>([[hub.id, { x: 0, y: 0 }]]);
  const columnEdge = { left: 0, right: size.w };
  for (const where of ["left", "right"] as const) {
    const out = where === "left" ? -1 : 1;
    let edge = where === "left" ? -gaps.left : size.w + gaps.right;
    /** Put these against `edge`, and move it past them. */
    const column = (list: ReadonlyArray<{ item: Item; y: number }>, gapAfter: number) => {
      if (!list.length) return;
      for (const { item, y } of list) {
        const inner = where === "left" ? item.reach.right : item.reach.left;
        at.set(item.id, { x: where === "left" ? edge - inner - item.w : edge + inner, y });
      }
      columnEdge[where] = edge + out * Math.max(...list.map(({ item }) => widthOf(item)));
      edge = columnEdge[where] + out * gapAfter;
    };
    const placedRows = sides[where].rows;
    // A line out of the outer column shows what is at its end before it goes between two boxes.
    const between = Math.max(
      nodeGap,
      ...placedRows.filter((p) => p.column === 1).flatMap((p) =>
        p.row.ties.map((tie) => (wordsEnd(tie) === otherEnd(tie.hubEnd) ? alignedReach(marksOf(tie).item, where, tie.edge) + 8 : endReach(marksOf(tie).item, where) + 20)),
      ),
    );
    for (const n of [0, 1]) column(placedRows.filter((p) => p.column === n).map((p) => ({ item: p.row.item, y: itemTop(p) })), between);
    edge = columnEdge[where];
    for (let step = 2; ; step += 1) {
      const list = inRegion(where, (n) => n === step);
      if (!list.length) break;
      const lines = links.filter(({ a, b }) => list.some(({ id }) => id === a || id === b) && (at.has(a) || at.has(b)));
      edge += out * Math.max(rankGap, ...lines.map(({ edge: e }) => (lineWordsRoom(e).labelW ?? 0) + 24));
      column(levelWith(list, lines, at, items, nodeGap), 0);
    }
  }
  const boxesPlaced = () => [...at].map(([id, p]) => boxAt(items.get(id)!, p, id === hub.id ? size : undefined));

  /** Set the boxes of one side out, nearest first, clear of anything beside the middle box that reaches that far. */
  const setShelves = (where: "below" | "above") => {
    const { all, near, beyond, length, centres } = shelved[where];
    if (!all.length) return;
    const down = where === "below";
    const left = size.w / 2 + Math.min(...all.map((item) => centres.get(item.id)! - widthOf(item) / 2)) - nodeGap;
    const right = size.w / 2 + Math.max(...all.map((item) => centres.get(item.id)! + widthOf(item) / 2)) + nodeGap;
    /** How far out from the middle box the next row starts. */
    let out = length;
    for (const b of boxesPlaced()) {
      if (b.right <= left || b.left >= right) continue;
      const past = down ? b.bottom - size.h : -b.top;
      if (past > 0) out = Math.max(out, past + nodeGap);
    }
    const row = (list: readonly Item[]) => {
      for (const item of list) {
        const y = down ? size.h + out + item.reach.top : -out - item.reach.bottom - item.h;
        at.set(item.id, { x: size.w / 2 + centres.get(item.id)! - item.w / 2, y });
      }
      out += Math.max(0, ...list.map(heightOf));
    };
    row(near);
    if (beyond.length) {
      out += nodeGap;
      row(beyond);
    }
    for (let step = 2; ; step += 1) {
      const list = inRegion(where, (n) => n === step);
      if (!list.length) break;
      let x = 0;
      for (const item of list) {
        centres.set(item.id, x + widthOf(item) / 2);
        x += widthOf(item) + nodeGap;
      }
      for (const item of list) centres.set(item.id, centres.get(item.id)! - (x - nodeGap) / 2);
      out += Math.max(64, rankGap * 0.7);
      row(list);
    }
  };
  setShelves("below");

  // ── Headings, then what is joined to nothing ──
  const loose = [...items.values()].filter((item) => item.id !== hub.id && !region.has(item.id));
  const notes = loose.filter(isNote);
  const columnsTop = Math.min(...boxesPlaced().map((b) => b.top));
  const headings = headingsOf(notes, given, hub, { left: rows.left.length > 0, right: rows.right.length > 0 });
  for (const [where, note] of headings) {
    const [from, to] = where === "left" ? [columnEdge.left, -gaps.left] : [size.w + gaps.right, columnEdge.right];
    // Over its column; over the lines too, when a column of loose ends has no width of its own.
    const centre = to - from >= note.w * 0.6 ? (from + to) / 2 : where === "left" ? to - note.w / 2 : from - gaps.right / 2 + note.w / 4;
    at.set(note.id, { x: centre - note.w / 2, y: columnsTop - 20 - note.h });
  }
  setShelves("above");
  const span = () => {
    const boxes = boxesPlaced();
    return { left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)), top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)) };
  };
  /** Rows of boxes no wider than the picture, centred on the middle box. */
  const shelves = (list: readonly Item[]) => {
    const { left, right } = span();
    const shelf: Item[][] = [];
    let wide = 0;
    for (const item of list) {
      if (!shelf.length || wide + nodeGap + widthOf(item) > right - left) {
        shelf.push([item]);
        wide = widthOf(item);
      } else {
        shelf[shelf.length - 1]!.push(item);
        wide += nodeGap + widthOf(item);
      }
    }
    return shelf;
  };
  const setShelf = (list: readonly Item[], y: number, centre: number) => {
    let x = centre - (list.reduce((sum, item) => sum + widthOf(item), 0) + nodeGap * (list.length - 1)) / 2;
    for (const item of list) {
      at.set(item.id, { x: x + item.reach.left, y: y + item.reach.top });
      x += widthOf(item) + nodeGap;
    }
  };
  const tallest = (list: readonly Item[]) => Math.max(...list.map(heightOf));
  const over = loose.filter((item) => !isNote(item));
  if (over.length) {
    let y = span().top - nodeGap - 8;
    for (const list of shelves(over)) {
      y -= tallest(list);
      setShelf(list, y, size.w / 2);
      y -= nodeGap;
    }
  }
  const remarks = notes.filter((note) => !at.has(note.id));
  if (remarks.length) {
    let { bottom: y, left } = span();
    for (const list of shelves(remarks)) {
      const wide = list.reduce((sum, item) => sum + widthOf(item), 0) + nodeGap * (list.length - 1);
      setShelf(list, y + nodeGap, left + wide / 2);
      y += nodeGap + tallest(list);
    }
  }

  // ── Onto the canvas ──
  const { left: minX, top: minY } = span();
  const origin = frame === null ? { x: 0, y: 0 } : { x: 32, y: 56 };
  const shift = { x: Math.round(origin.x - minX), y: Math.round(origin.y - minY) };
  // Clear of anything somebody locked in place, which stays where it is.
  const lockedBoxes = doc.nodes.filter((n) => n.locked && (n.parentId ?? null) === frame);
  const whole = span();
  if (lockedBoxes.some((n) => n.x < whole.right + shift.x && n.x + n.w > whole.left + shift.x && n.y < whole.bottom + shift.y && n.y + n.h > whole.top + shift.y)) {
    shift.y = Math.round(Math.max(...lockedBoxes.map((n) => n.y + n.h)) + rankGap - minY);
  }
  const moved = new Map<string, Partial<DiagramNode>>();
  const movedZones = new Map<string, Partial<DiagramZone>>();
  for (const [id, p] of at) {
    const item = items.get(id)!;
    const x = Math.round(p.x + shift.x);
    const y = Math.round(p.y + shift.y);
    if (item.zone) {
      movedZones.set(item.zone.id, { x, y, ...(id === hub.id ? { h: size.h } : {}) });
      for (const n of doc.nodes) {
        if (n.zoneId === item.zone.id && !n.parentId && !n.locked) moved.set(n.id, { x: n.x + x - item.zone.x, y: n.y + y - item.zone.y });
      }
    } else moved.set(id, { x, y, ...(id === hub.id ? { w: size.w, h: size.h } : {}) });
  }
  for (const [id, p] of places) {
    moved.set(id, { ...moved.get(id), x: Math.round(p.x + (size.w - stackWidth) / 2), y: Math.round(p.y) });
  }
  for (const n of doc.nodes) {
    const lead = leads.get(n.id);
    if (lead !== undefined && lead !== n.id && moved.has(lead) && !n.locked) {
      const { x, y } = moved.get(lead)!;
      moved.set(n.id, { x, y });
    }
  }

  // ── The lines' ends ──
  const nodes = doc.nodes.map((n) => (moved.has(n.id) ? { ...n, ...moved.get(n.id) } : n));
  const placed = new Map(nodes.map((n) => [n.id, n]));
  const change = new Map<string, Partial<DiagramEdge>>();
  /** Hold one end of a line at a place along a side, unless a person or a table row has it. `through` runs it straight on out of the middle box. */
  const hold = (edge: DiagramEdge, which: LabelAlign, side: EdgeAnchorSide, t: number, through = false) => {
    if (pinnedBy(edge[which]) || (which === "start" ? edge.startField : edge.endField)) return;
    const box = placed.get(which === "start" ? edge.source : edge.target)!;
    const place = isPointedShape(KIND_SHAPES[box.kind as string]) ? 0.5 : Math.min(0.97, Math.max(0.03, t));
    const at = Math.round(place * 10000) / 10000;
    // The middle of a side is what an end with no place of its own means.
    change.set(edge.id, { ...change.get(edge.id), [which]: { side, ...(at === 0.5 ? {} : { t: at }), ...(through ? { through } : {}) } });
    (held.get(edge.id) ?? held.set(edge.id, new Set()).get(edge.id)!).add(which);
  };
  const absolute = (id: string) => {
    const n = placed.get(id)!;
    let { x, y } = n;
    const guard = new Set([id]);
    for (let p = n.parentId; p && p !== frame && !guard.has(p); p = placed.get(p)?.parentId ?? null) {
      guard.add(p);
      x += placed.get(p)!.x;
      y += placed.get(p)!.y;
    }
    return { x, y, w: n.w, h: n.h };
  };
  const givenEdges = new Map(given.edges.map((e) => [e.id, e]));
  const standWords = (tie: Tie) => {
    const end = wordsEnd(tie);
    // Words at an end leave `labelT` alone: it is where they go if they are ever let go of.
    if (end && !tie.edge.labelAlign) change.set(tie.edge.id, { ...change.get(tie.edge.id), labelAlign: end, labelT: givenEdges.get(tie.edge.id)?.labelT ?? tie.edge.labelT });
  };
  /** Whether another box in the middle one is between this one and that side of it, at that height. */
  const blocked = (id: string, where: "left" | "right", y: number): boolean => {
    const mine = absolute(id);
    return members.some((n) => {
      const box = absolute(n.id);
      if (box.x <= mine.x && box.x + box.w >= mine.x + mine.w && box.y <= mine.y && box.y + box.h >= mine.y + mine.h) return false;
      return y > box.y - 4 && y < box.y + box.h + 4 && (where === "left" ? box.x < mine.x : box.x + box.w > mine.x + mine.w);
    });
  };
  const anchorsFor = new Map<string, Tie>();
  for (const where of ["left", "right"] as const) {
    const facing: EdgeAnchorSide = where === "left" ? "right" : "left";
    /** Each line's place on the box it goes to, level with its own end; or as near as a small box has room for. */
    const arriving = new Map<string, Array<{ tie: Tie; y: number; room: EndRoom }>>();
    for (const p of sides[where].rows) {
      p.row.ties.forEach((tie, i) => {
        const y = p.y + p.row.lines[i]! - p.row.lines[0]! + shift.y;
        const theirs = absolute(tie.itemNode);
        hold(tie.edge, otherEnd(tie.hubEnd), facing, (y - theirs.y) / theirs.h);
        standWords(tie);
        const list = arriving.get(tie.hubNode) ?? [];
        arriving.set(tie.hubNode, list);
        list.push({ tie, y, room: p.row.hubRooms[i]! });
        if (i === 0) anchorsFor.set(p.row.item.id, tie);
      });
    }
    for (const [id, list] of arriving) {
      const box = absolute(id);
      list.sort((p, q) => p.y - q.y);
      const inset = Math.min(box.h / 2, 12);
      const fits = list[0]!.y >= box.y + inset && list[list.length - 1]!.y <= box.y + box.h - inset;
      const offsets = fits ? list.map(({ y }) => y - list[0]!.y) : endOffsets(list.map(({ room }) => room), LINE_PITCH - 8, box.h - inset * 2);
      const reach = offsets[offsets.length - 1]!;
      const wanted = (list[0]!.y + list[list.length - 1]!.y - reach) / 2;
      const from = fits ? list[0]!.y : Math.min(box.y + box.h - inset - reach, Math.max(box.y + inset, wanted));
      list.forEach(({ tie }, i) => {
        const y = from + offsets[i]!;
        hold(tie.edge, tie.hubEnd, where, (y - box.y) / box.h, fromInside(tie) && blocked(id, where, y));
      });
    }
  }
  for (const where of ["below", "above"] as const) {
    const { all, lines, rooms } = shelved[where];
    const [mySide, theirSide]: [EdgeAnchorSide, EdgeAnchorSide] = where === "below" ? ["bottom", "top"] : ["top", "bottom"];
    all.forEach((item, i) => {
      const list = lines[i]!;
      if (!list.length) return;
      const offsets = endOffsets(rooms[i]!, LINE_PITCH - 8, Math.max(0, item.w - 24));
      list.forEach((tie, k) => {
        const mine = absolute(tie.hubNode);
        const theirs = absolute(tie.itemNode);
        const x = theirs.x + theirs.w / 2 - offsets[offsets.length - 1]! / 2 + offsets[k]!;
        // Straight across from the middle box itself; from inside it, down out of it first.
        if (fromInside(tie)) hold(tie.edge, tie.hubEnd, mySide, 0.5, true);
        else hold(tie.edge, tie.hubEnd, mySide, (x - mine.x) / mine.w);
        hold(tie.edge, otherEnd(tie.hubEnd), theirSide, (x - theirs.x) / theirs.w);
        standWords(tie);
        if (k === 0) anchorsFor.set(item.id, tie);
      });
    });
  }
  routeDrops();

  /** Lines down past the stack to its foot: out of a box's side, down the channel, and in again. */
  function routeDrops(): void {
    for (const { edge, childEnd } of drops.filter((drop) => drop.straight)) {
      hold(edge, childEnd, "bottom", 0.5);
      hold(edge, otherEnd(childEnd), "top", 0.5);
    }
    const out = channelSide === "right" ? 1 : -1;
    // Nested, so none crosses another: the shortest nearest the boxes.
    const order = [...inChannel].sort((p, q) => p.to - q.to || absolute(q.box).y - absolute(p.box).y);
    const edgeX = (n: DiagramNode) => (out > 0 ? absolute(n.id).x + n.w : absolute(n.id).x);
    const wall = out > 0 ? Math.max(...members.map(edgeX)) : Math.min(...members.map(edgeX));
    order.forEach((drop, k) => {
      const { edge, childEnd } = drop;
      const child = absolute(drop.box);
      const mine = order.filter((o) => o.box === drop.box);
      const busy = attached(channelSide, drop.box).length > 0;
      // The outermost leaves highest, over the ones that turn down before it.
      const place = mine.length - 1 - mine.indexOf(drop) - (mine.length - 1) / 2;
      const y = child.y + child.h * (busy ? 0.82 : 0.5) + place * Math.min(busy ? 8 : 14, (child.h * (busy ? 0.24 : 0.7)) / mine.length);
      const x = wall + out * (channelStart + k * CHANNEL_PITCH);
      const box = absolute(foot[drop.to]!.id);
      const same = order.filter((o) => o.to === drop.to);
      const into = box.y + box.h / 2 + (same.indexOf(drop) - (same.length - 1) / 2) * Math.min(16, (box.h * 0.7) / same.length);
      hold(edge, childEnd, channelSide, (y - child.y) / child.h);
      hold(edge, otherEnd(childEnd), channelSide, (into - box.y) / box.h);
      let points: Array<[number, number]> = [[x, y], [x, into]];
      if (resolveRouting(edge.routing ?? doc.meta?.routing) === "curved") points = eased(points);
      if (childEnd === "end") points.reverse();
      change.set(edge.id, { ...change.get(edge.id), points: points.map(([px, py]) => [Math.round(px), Math.round(py)]) });
    });
  }

  for (const tie of echoes) {
    const model = anchorsFor.get(leads.get(tie.itemNode)!);
    const set = model && change.get(model.edge.id);
    if (!model || !set) continue;
    for (const [mine, theirs] of [[tie.hubEnd, model.hubEnd], [otherEnd(tie.hubEnd), otherEnd(model.hubEnd)]] as const) {
      const anchor = set[theirs];
      if (anchor) hold(tie.edge, mine, anchor.side, anchor.t ?? 0.5, anchor.through);
    }
    standWords(tie);
  }

  // A line between two boxes on the canvas is drawn afresh; one inside a group
  // keeps the sides the group's own arrangement gave it, and loses a route that
  // was drawn where the group no longer is.
  const crossing = new Set(links.map(({ edge }) => edge.id));
  const edges = doc.edges.map((e) => {
    const kept = change.get(e.id);
    if (kept) return { ...unrouted(e), ...kept };
    if (crossing.has(e.id)) {
      // A route somebody drew from sides they chose is theirs, as long as both boxes are where they were.
      const { points, ...rest } = unrouted(e);
      return points && stood(given, e) ? { ...rest, points } : rest;
    }
    if (stacked && (memberIds.has(e.source) || memberIds.has(e.target))) return unrouted(e);
    if (!e.points || itemOf(e.source) === undefined || !(e.start?.auto || e.end?.auto)) return e;
    const { points: _points, ...rest } = e;
    return rest;
  });
  const zones = doc.zones?.map((z) => (movedZones.has(z.id) ? { ...z, ...movedZones.get(z.id) } : z));
  return { ...doc, nodes, edges, ...(zones ? { zones } : {}) };

  /** Whether both of a line's boxes are where the document had them. */
  function stood(before: DiagramTemplate, e: DiagramEdge): boolean {
    return [e.source, e.target].every((id) => {
      const was = before.nodes.find((n) => n.id === id);
      const now = placed.get(id);
      return !!was && !!now && was.x === now.x && was.y === now.y && was.w === now.w && was.h === now.h;
    });
  }
}

/** A line from a box in the middle one to the technology at its foot. */
interface Drop {
  edge: DiagramEdge;
  /** Which end is at the box in the middle one, and that box. */
  childEnd: LabelAlign;
  box: string;
  /** Its place among the technology at the foot. */
  to: number;
  /** Straight down, with nothing between. */
  straight: boolean;
}

/**
 * A route of corners, for a line drawn as a curve: each corner cut, and a
 * second point just past it, which holds the run straight. A curve through
 * the corners alone swings out further the longer the run is.
 */
function eased(corners: ReadonlyArray<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const CUT = 12;
  for (let i = 1; i < corners.length; i += 1) {
    const [ax, ay] = corners[i - 1]!;
    const [bx, by] = corners[i]!;
    const long = Math.hypot(bx - ax, by - ay);
    if (long < CUT * 6) {
      out.push([(ax + bx) / 2, (ay + by) / 2]);
      continue;
    }
    const along = (d: number): [number, number] => [ax + ((bx - ax) * d) / long, ay + ((by - ay) * d) / long];
    out.push(along(CUT), along(CUT * 2.5), along(long - CUT * 2.5), along(long - CUT));
  }
  return out;
}

/** The room two ends of one line need between them, as one. */
function widerRoom(a: EndRoom, b: EndRoom): EndRoom {
  return { before: Math.max(a.before, b.before), after: Math.max(a.after, b.after), gap: Math.max(a.gap, b.gap), roomy: a.roomy || b.roomy };
}

/** One column, or two for a crowd. Bare arrow ends take no height worth halving. */
function columnsFor(rows: readonly Row[]): 1 | 2 {
  return rows.filter(({ item }) => !isPoint(item)).length >= TWO_COLUMNS ? 2 : 1;
}

/** Whether any of these boxes is one provider's version of another. */
function variantGroupsIn(leads: ReadonlyMap<string, string>, ids: ReadonlySet<string>): boolean {
  return [...leads].some(([id, lead]) => id !== lead && ids.has(id));
}

/** As narrow as a group may be and still show its name. */
function minimumWidth(node: DiagramNode): number {
  return Math.min(320, Math.max(200, node.label.length * 7 + 90));
}

function boxAt(item: Item, { x, y }: { x: number; y: number }, size: { w: number; h: number } = item) {
  return { left: x - item.reach.left, right: x + size.w + item.reach.right, top: y - item.reach.top, bottom: y + size.h + item.reach.bottom };
}

/** A column of boxes, each as near as it can be to level with what it is joined to. */
function levelWith(
  list: readonly Item[],
  lines: Canvas["links"],
  at: ReadonlyMap<string, { x: number; y: number }>,
  items: ReadonlyMap<string, Item>,
  nodeGap: number,
): Array<{ item: Item; y: number }> {
  const wanted = list.map((item) => {
    const ends = lines
      .flatMap(({ a, b }) => (a === item.id ? [b] : b === item.id ? [a] : []))
      .filter((id) => at.has(id))
      .map((id) => at.get(id)!.y + items.get(id)!.h / 2);
    return { item, y: (ends.length ? ends.reduce((sum, y) => sum + y, 0) / ends.length : 0) - item.h / 2 };
  });
  wanted.sort((p, q) => p.y - q.y);
  let floor = -Infinity;
  const placed = wanted.map(({ item, y }) => {
    const set = Math.max(y, floor + item.reach.top);
    floor = set + item.h + item.reach.bottom + nodeGap;
    return { item, y: set };
  });
  // Pushed only down, a column hangs low: back up by as much as it is out on average.
  const low = placed.reduce((sum, p, i) => sum + p.y - wanted[i]!.y, 0) / Math.max(1, placed.length);
  return placed.map((p) => ({ item: p.item, y: p.y - low }));
}

/** A note short enough to be a heading. */
const HEADING_LENGTH = 32;

/**
 * The notes that head a side: "MAJOR SOURCES", "MAJOR INTERFACES". A short note
 * joined to nothing is one if it stood over, or beside, the left or the right
 * of the middle box already. Before anything is placed there is only the order
 * they were written in to go by: with two, the first heads the left.
 */
function headingsOf(notes: readonly Item[], given: DiagramTemplate, hub: Item, has: { left: boolean; right: boolean }): Map<"left" | "right", Item> {
  const short = notes.filter(({ node }) => node!.label.trim().length <= HEADING_LENGTH && !node!.label.trim().includes("\n"));
  const out = new Map<"left" | "right", Item>();
  if (!short.length) return out;
  const before = new Map(given.nodes.map((n) => [n.id, n]));
  const middleBox = hub.node ? before.get(hub.node.id) : given.zones?.find((z) => z.id === hub.zone!.id);
  const centre = (id: string) => before.get(id)!.x + before.get(id)!.w / 2;
  const spots = new Set(given.nodes.filter((n) => (n.parentId ?? null) === (hub.node?.parentId ?? null)).map((n) => `${n.x},${n.y}`));
  if (middleBox && spots.size > 2) {
    for (const note of short) {
      const x = centre(note.id);
      const where = x < middleBox.x ? "left" : x > middleBox.x + middleBox.w ? "right" : undefined;
      // Under the picture is where a remark goes, and stays.
      if (where && has[where] && !out.has(where) && before.get(note.id)!.y < middleBox.y + middleBox.h / 2) out.set(where, note);
    }
    return out;
  }
  if (short.length >= 2 && has.left && has.right) {
    out.set("left", short[0]!);
    out.set("right", short[1]!);
  }
  return out;
}
