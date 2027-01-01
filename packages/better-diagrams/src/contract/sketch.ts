/**
 * sketch.ts — an arrangement said in words: who stands beside whom, in rows.
 *
 * A graph says what is joined to what, and nothing about what belongs together,
 * what a reader should meet first, or which box is off to one side. Whoever
 * wrote the diagram knows, and the best pictures of a system with groups in it
 * start from that. What they are bad at is the arithmetic: a model asked for
 * coordinates gives boxes that touch and lines with nowhere to go. So a sketch
 * takes the first and leaves the second to the engine:
 *
 *     mac mac gmail
 *     mac mac you
 *
 *     [mac]
 *     servers  watchdog
 *     checkout database
 *
 *     [servers]
 *     planner  planner  planner
 *     builders reviewer testers
 *
 * It is CSS's `grid-template-areas`, one grid for each frame: a row a line, a
 * name for each cell, a name repeated to span, and `.` for an empty cell.
 * Nothing before the first `[frame]` is the canvas itself. The engine sizes
 * the boxes for their words, the gaps for the lines and labels that go in them
 * and the frames for what they hold, and routes the lines.
 *
 * A sketch may be partial. A frame it doesn't draw keeps the arrangement it
 * had, and a box it leaves out is placed beside what it's wired to.
 *
 * Swimlanes are set out by their process: each as long as it, each against the
 * next, the steps in its order (`laneLayout`). A sketch says the order the
 * lanes of a pool stand in, and where the pool stands, and gives a lane no rows.
 */
import { separateBoxes, type PlacedBox } from "./autoplace";
import { arrangeBest, canvasModel, hasPlacement, layoutGaps, polishLayout, roomForWords, type ArrangeOptions, type CanvasModel, type Cluster, type Member } from "./arrange";
import { hasLanes, laneLayout } from "./lanes";
import { cardParentIdsOf, variantGroups } from "./layout-frames";
import { lineWordsRoom } from "./line-ends";
import { besideOutside } from "./outside";
import { hasTrees, treesOf } from "./trees";
import { placeAdded } from "./place-added";
import { withHeldSides } from "./relations";
import { settleLines } from "./route-lines";
import { COLLAPSED_SIZE, CONTAINER_KINDS, DEFAULT_FONT_SIZE, LANE_KINDS, captionReach, hangAbove, hangBelow, type DiagramTemplate } from "./schema";
import { approxTextWidth } from "./text";

/** One frame's grid: rows of cells, each a box's id or null for an empty one. */
export type SketchRows = ReadonlyArray<ReadonlyArray<string | null>>;

/** Grids by the id of the frame they are for (a group, a zone, or a box with an inside); `""` is the canvas. */
export type LayoutSketch = Readonly<Record<string, SketchRows>>;

/** What is wrong with a sketch, all of it at once, said so that whoever wrote it can put it right. */
export class SketchError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(problems.join("\n"));
    this.name = "SketchError";
  }
}

export interface SketchResult {
  template: DiagramTemplate;
  /** Boxes the sketch left out of a frame it draws: placed beside what they're wired to. */
  left: string[];
  /** Boxes it names that are locked, and so stayed where they are. */
  locked: string[];
}

/** A sketch written as text: see the top of this file. A line starting with `#` is a comment. */
export function parseSketch(text: string): LayoutSketch {
  const out: Record<string, Array<Array<string | null>>> = {};
  const problems: string[] = [];
  let frame = "";
  for (const line of text.split(/\r?\n/)) {
    const said = line.trim();
    if (!said || said.startsWith("#")) continue;
    const head = /^\[\s*(.*?)\s*\]$/.exec(said);
    if (head) {
      frame = head[1]!;
      if (!frame) problems.push("[ ] names no frame.");
      else if (out[frame]) problems.push(`[${frame}] is there twice: give a frame one grid.`);
      else out[frame] = [];
      continue;
    }
    (out[frame] ??= []).push(said.split(/\s+/).map((cell) => (/^\.+$/.test(cell) ? null : cell)));
  }
  for (const [id, rows] of Object.entries(out)) if (!rows.length) problems.push(`[${id}] has no rows under it.`);
  if (!Object.keys(out).length) problems.push("The sketch is empty: give it a row of box ids.");
  if (problems.length) throw new SketchError(problems);
  return out;
}

const isLane = (cluster: Cluster | undefined) => !!cluster?.node && LANE_KINDS.includes(cluster.node.kind as string);
/** Whether what a frame holds is lanes: a pool. */
const isPool = (cluster: Cluster) => cluster.members.some((m) => isLane(m.cluster));

/** The cells an item covers. */
interface Area {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Each item's cells, or what is wrong with them. */
function areasOf(rows: SketchRows, where: string, problems: string[]): Map<string, Area> {
  const areas = new Map<string, Area>();
  rows.forEach((row, r) =>
    row.forEach((id, c) => {
      if (id === null) return;
      const area = areas.get(id);
      if (!area) areas.set(id, { top: r, bottom: r, left: c, right: c });
      else {
        area.top = Math.min(area.top, r);
        area.bottom = Math.max(area.bottom, r);
        area.left = Math.min(area.left, c);
        area.right = Math.max(area.right, c);
      }
    }),
  );
  for (const [id, area] of areas) {
    const whole = rows.slice(area.top, area.bottom + 1).every((row) => Array.from({ length: area.right - area.left + 1 }, (_, i) => row[area.left + i] ?? null).every((cell) => cell === id));
    if (!whole) problems.push(`${id} is in cells of ${where} that don't make one rectangle: repeat its name in every cell it covers, and nowhere else.`);
  }
  return areas;
}

// ─── Room ────────────────────────────────────────────────────────────────────

const PADDING = 32;
const HEADER = 56;
/** What a line needs beside its words, for its head and a stub at each end. */
const WORDS_ENDS = 40;
/** The least a line runs between two boxes side by side, and one over the other. */
const LINE_ACROSS = 64;
const LINE_DOWN = 72;
/** Room for one more line running along a gap, and how many are given room. */
const LANE = 14;
const LANES = 6;
/** How far a frame is stretched to fill its cells before it is left its own size: past this it is mostly empty. */
const STRETCH = 1.7;

interface Size {
  w: number;
  h: number;
}

/** A container worked out: how big it is, and where in it each member stands, in from its own top left. */
interface Laid extends Size {
  at: Map<string, PlacedBox>;
  children: Map<string, Laid>;
  /** Whether the sketch draws what is in it, rather than leaving it as it was. */
  drawn: boolean;
}

/** The sums, for one canvas. */
class Canvas {
  readonly left: string[] = [];
  private readonly containers: ReadonlySet<string>;

  constructor(
    private readonly doc: DiagramTemplate,
    private readonly model: CanvasModel,
    private readonly sketch: LayoutSketch,
    private readonly gap: number,
    containerKinds: readonly string[],
  ) {
    this.containers = new Set(containerKinds);
  }

  /** The id a sketch knows a container by. */
  keyOf(cluster: Cluster): string {
    if (cluster.kind === "root") return this.model.frame ?? "";
    return cluster.node?.id ?? cluster.zone!.id;
  }

  private folded = (m: Member) => !!m.node?.collapsed && this.containers.has(m.node.kind as string);

  /** Where a member is now, in the canvas's own coordinates or its group's. */
  private now(m: Member): PlacedBox {
    if (!m.node) {
      const z = m.cluster!.zone!;
      return { id: m.id, x: z.x, y: z.y, w: z.w, h: z.h };
    }
    const n = m.node;
    return { id: m.id, x: n.x - (m.cluster ? 0 : captionReach(n).left), y: n.y - (m.cluster ? 0 : hangAbove(n)), w: n.w, h: n.h };
  }

  private sizeOf(m: Member, child: Laid | undefined): Size {
    if (this.folded(m)) return { ...COLLAPSED_SIZE };
    if (child) return child;
    if (m.node && m.cluster) return { w: m.node.w, h: m.node.h };
    if (!m.node) return { w: m.cluster!.zone!.w, h: m.cluster!.zone!.h };
    const reach = captionReach(m.node);
    return { w: m.node.w + reach.left + reach.right, h: m.node.h + hangAbove(m.node) + hangBelow(m.node) };
  }

  lay(cluster: Cluster): Laid {
    const children = new Map<string, Laid>();
    const sizes = new Map<string, Size>();
    for (const m of cluster.members) {
      // A pool stands as its process set it out: it is moved whole.
      if (m.cluster && m.cluster.members.length && !isPool(m.cluster) && !isLane(m.cluster)) children.set(m.id, this.lay(m.cluster));
      sizes.set(m.id, this.sizeOf(m, children.get(m.id)));
    }
    const rows = this.sketch[this.keyOf(cluster)];
    const at = rows ? this.grid(cluster, rows, sizes, children) : this.kept(cluster, sizes);
    let w = Math.max(0, ...[...at.values()].map((b) => b.x + b.w));
    let h = Math.max(0, ...[...at.values()].map((b) => b.y + b.h));
    if (cluster.kind !== "root") {
      // The frame's name has the top of it to itself, and is never wider than it.
      const name = cluster.node?.label ?? cluster.zone?.label ?? "";
      const wide = Math.max(w + PADDING * 2, Math.min(420, approxTextWidth(name, DEFAULT_FONT_SIZE, "sans") + PADDING * 2), 160);
      const cut = cluster.zone && cluster.zone.shape !== "rect" && cluster.zone.shape !== "rounded" ? 1.35 : 1;
      const tall = Math.max(h + HEADER + PADDING, 120);
      const inset = { x: (wide * cut - w) / 2, y: cut === 1 ? HEADER : (tall * cut - h) / 2 };
      for (const b of at.values()) {
        b.x += inset.x;
        b.y += inset.y;
      }
      w = wide * cut;
      h = tall * cut;
    }
    return { w: Math.round(w), h: Math.round(h), at, children, drawn: !!rows };
  }

  /** A frame the sketch doesn't draw: what it holds stays as it was, made room for where something in it grew. */
  private kept(cluster: Cluster, sizes: ReadonlyMap<string, Size>): Map<string, PlacedBox> {
    const boxes = cluster.members.map((m) => ({ ...this.now(m), ...sizes.get(m.id)! }));
    separateBoxes(boxes, this.gap, new Set());
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    return new Map(boxes.map((b) => [b.id, { ...b, x: b.x - x, y: b.y - y }]));
  }

  private grid(cluster: Cluster, rows: SketchRows, sizes: ReadonlyMap<string, Size>, children: ReadonlyMap<string, Laid>): Map<string, PlacedBox> {
    const areas = new Map([...areasOf(rows, "", [])].map(([id, area]) => [this.memberId(cluster, id)!, area]));
    for (const m of cluster.members) if (!areas.has(m.id) && !m.pinned) this.left.push(m.id);
    const across = Math.max(...rows.map((row) => row.length));
    const gaps = this.gaps(cluster, areas, rows.length, across);
    const widths = tracks([...areas].map(([id, a]) => ({ from: a.left, to: a.right, need: sizes.get(id)!.w })), across, gaps.columns);
    const heights = tracks([...areas].map(([id, a]) => ({ from: a.top, to: a.bottom, need: sizes.get(id)!.h })), rows.length, gaps.rows);
    const xs = starts(widths, gaps.columns);
    const ys = starts(heights, gaps.rows);
    const at = new Map<string, PlacedBox>();
    for (const [id, a] of areas) {
      const cell = { x: xs[a.left]!, y: ys[a.top]!, w: xs[a.right]! + widths[a.right]! - xs[a.left]!, h: ys[a.bottom]! + heights[a.bottom]! - ys[a.top]! };
      const own = sizes.get(id)!;
      // Frames in one column are one width, and in one row one height, unless that would leave one mostly empty.
      const child = children.get(id);
      const w = child && cell.w <= own.w * STRETCH ? cell.w : own.w;
      const h = child && cell.h <= own.h * STRETCH ? cell.h : own.h;
      if (child) spread(child, { w: w - own.w, h: h - own.h });
      at.set(id, { id, x: Math.round(cell.x + (cell.w - w) / 2), y: Math.round(cell.y + (cell.h - h) / 2), w: Math.round(w), h: Math.round(h) });
    }
    return at;
  }

  /** The member of `cluster` a sketch means by `id`: a box, or a zone. */
  memberId(cluster: Cluster, id: string): string | null {
    const zone = id.startsWith("zone:") ? id : `zone:${id}`;
    return (cluster.members.find((m) => m.id === id) ?? cluster.members.find((m) => m.id === zone))?.id ?? null;
  }

  /**
   * The gaps between columns and between rows, wide enough for what runs in
   * them: the words of a line straight across one, and a lane for each line
   * that has to turn along it.
   */
  private gaps(cluster: Cluster, areas: ReadonlyMap<string, Area>, down: number, across: number): { columns: number[]; rows: number[] } {
    const columns = Array.from({ length: Math.max(0, across - 1) }, () => this.gap);
    const rows = Array.from({ length: Math.max(0, down - 1) }, () => this.gap);
    const alongColumns = columns.map(() => 0);
    const alongRows = rows.map(() => 0);
    const widen = (gaps: number[], i: number, to: number) => {
      if (i in gaps) gaps[i] = Math.max(gaps[i]!, to);
    };
    const busy = (lanes: number[], i: number) => {
      if (i in lanes) lanes[i]! += 1;
    };
    for (const e of this.doc.edges) {
      const from = this.model.ownerAt(cluster, e.source);
      const to = this.model.ownerAt(cluster, e.target);
      const a = from === null ? undefined : areas.get(from);
      const b = to === null ? undefined : areas.get(to);
      if (!a || !b || a === b) continue;
      const words = lineWordsRoom(e);
      const [west, east] = a.left <= b.left ? [a, b] : [b, a];
      const [north, south] = a.top <= b.top ? [a, b] : [b, a];
      const sameRow = a.top <= b.bottom && b.top <= a.bottom;
      const sameColumn = a.left <= b.right && b.left <= a.right;
      if (sameRow && east.left === west.right + 1) {
        widen(columns, west.right, Math.max(LINE_ACROSS, (words.labelW ?? 0) + WORDS_ENDS));
      } else if (sameColumn && south.top === north.bottom + 1) {
        widen(rows, north.bottom, Math.max(LINE_DOWN, (words.labelH ?? 0) + WORDS_ENDS));
        // Words over a line that goes straight down want its column's width, which it has; only a turn takes a lane.
        if (north.left !== south.left || north.right !== south.right) busy(alongRows, north.bottom);
      } else if (sameRow) {
        // Past what stands between them: over or under the row they are in.
        busy(alongRows, north.top > 0 ? north.top - 1 : north.bottom);
      } else if (sameColumn) {
        busy(alongColumns, west.left > 0 ? west.left - 1 : west.right);
      } else {
        busy(alongRows, north.bottom);
        busy(alongColumns, west.right);
        widen(rows, north.bottom, LINE_DOWN);
      }
    }
    const roomy = (gaps: number[], lanes: number[]) => gaps.map((gap, i) => Math.round(gap + Math.min(LANES, Math.max(0, lanes[i]! - 1)) * LANE));
    return { columns: roomy(columns, alongColumns), rows: roomy(rows, alongRows) };
  }
}

/** The size of each row or column: the largest thing in it alone, then more where something spanning several needs it. */
function tracks(items: ReadonlyArray<{ from: number; to: number; need: number }>, count: number, gaps: readonly number[]): number[] {
  const size = Array.from({ length: count }, () => 0);
  for (const { from, to, need } of [...items].sort((a, b) => a.to - a.from - (b.to - b.from))) {
    let has = 0;
    for (let i = from; i <= to; i += 1) has += size[i]! + (i > from ? gaps[i - 1]! : 0);
    const more = Math.max(0, need - has) / (to - from + 1);
    for (let i = from; i <= to; i += 1) size[i]! += more;
  }
  return size;
}

/** How much of the room a frame is stretched by goes between what it holds; the rest goes round it. */
const SPREAD = 0.7;

/**
 * A stretched frame's contents moved apart to fill it, each row and column
 * still in line. Ones the sketch doesn't draw are someone's arrangement: they
 * stay as far apart as they were, in the middle.
 */
function spread(laid: Laid, more: Size): void {
  const boxes = [...laid.at.values()];
  const middle = (b: PlacedBox) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
  const over = (at: readonly number[], extra: number) => {
    const from = Math.min(...at);
    const run = Math.max(...at) - from;
    // One column has nothing to be spread from: it goes to the middle.
    return (v: number) => Math.round(run && laid.drawn ? extra * ((1 - SPREAD) / 2 + SPREAD * ((v - from) / run)) : extra / 2);
  };
  const right = over(boxes.map((b) => middle(b).x), more.w);
  const down = over(boxes.map((b) => middle(b).y), more.h);
  for (const b of boxes) {
    const { x, y } = middle(b);
    b.x += right(x);
    b.y += down(y);
  }
}

function starts(size: readonly number[], gaps: readonly number[]): number[] {
  const out: number[] = [];
  let at = 0;
  size.forEach((s, i) => {
    out.push(at);
    // An empty row or column closes up: its gap is all it adds.
    at += s + (gaps[i] ?? 0);
  });
  return out;
}

// ─── The document ────────────────────────────────────────────────────────────

/** What a sketch gets wrong about the document it is of. */
function problemsIn(template: DiagramTemplate, sketch: LayoutSketch, models: ReadonlyMap<string | null, CanvasModel>): string[] {
  const problems: string[] = [];
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const clusters = new Map<string, Cluster>();
  const homes = new Map<string, string>();
  for (const [frame, model] of models) {
    for (const cluster of model.clusters.values()) {
      const key = cluster.kind === "root" ? (frame ?? "") : (cluster.node?.id ?? cluster.zone!.id);
      if (!clusters.has(key)) clusters.set(key, cluster);
      for (const m of cluster.members) homes.set(m.node ? m.id : m.cluster!.zone!.id, key);
    }
  }
  const inFrame = (key: string) => (key ? `[${key}]` : "the canvas, before any [frame]");
  for (const [key, rows] of Object.entries(sketch)) {
    const where = key ? `[${key}]` : "the canvas's rows";
    const cluster = clusters.get(key);
    if (!cluster) {
      problems.push(byId.has(key) ? `[${key}] is a box with nothing inside it, so it takes no rows.` : `There's no frame ${key}: [ ] takes the id of a group, a zone, or a box with an inside.`);
      continue;
    }
    if (isLane(cluster)) {
      problems.push(`[${key}] is a lane, and a lane takes no rows: its steps stand in the order of the process. Leave it out.`);
      continue;
    }
    for (const id of areasOf(rows, where, problems).keys()) {
      const plain = id.replace(/^zone:/, "");
      if (cluster.members.some((m) => m.id === id || m.id === `zone:${plain}`)) continue;
      const home = homes.get(plain);
      if (plain === key) problems.push(`${id} is ${where} itself: its rows name what is inside it.`);
      else if (home !== undefined) problems.push(`${id} is in ${inFrame(home)}, not in ${where}: move its name there.`);
      else problems.push(`There's no box ${id}, in ${where}. An empty cell is a dot.`);
    }
  }
  return problems;
}

/**
 * The document arranged as `sketch` says. Throws a `SketchError` for one that
 * doesn't fit the document, with everything wrong with it. Moves nothing
 * locked. Pure; the input is never touched.
 */
export function sketchLayout(template: DiagramTemplate, sketch: LayoutSketch, options: ArrangeOptions = {}): SketchResult {
  const left: string[] = [];
  const locked: string[] = [];
  // An event on a step's edge goes where its step goes, whether or not the rows name it; and a box on a chart is on its value.
  // A mind map or a fishbone is one box to the rows, by the name of its middle.
  const under = new Set(hasTrees(template.nodes) ? treesOf(template.nodes, template.edges).flatMap((tree) => [...tree.parent.keys()]) : []);
  const marks = new Set(template.nodes.flatMap((n) => (n.attached || n.at || under.has(n.id) ? [n.id] : [])));
  const rows = marks.size
    ? Object.fromEntries(
        Object.entries(sketch).map(([frame, grid]) => [frame, grid.map((row) => row.map((id) => (id !== null && marks.has(id) ? null : id))).filter((row) => row.some((id) => id !== null))]),
      )
    : sketch;
  const named = Object.values(rows).flatMap((grid) => grid.flatMap((row) => row.flatMap((id) => (id === null ? [] : [id]))));
  const out = besideOutside(template, "all", (doc) => {
    const done = sketched(doc, rows, options);
    left.push(...done.left);
    locked.push(...done.locked);
    return done.template;
  }, options.containerKinds, { own: named });
  return { template: out, left, locked };
}

function sketched(template: DiagramTemplate, sketch: LayoutSketch, options: ArrangeOptions): SketchResult {
  const containerKinds = options.containerKinds ?? CONTAINER_KINDS;
  const everywhere = { ...options, frames: "all" as const };
  const canvases: Array<string | null> = [null, ...cardParentIdsOf(template, containerKinds)];
  const modelsOf = (doc: DiagramTemplate) => new Map(canvases.map((frame) => [frame, canvasModel(doc, frame, containerKinds)]));
  const problems = problemsIn(template, sketch, modelsOf(template));
  if (problems.length) throw new SketchError(problems);

  // What the sketch doesn't draw has to stand somewhere to begin with.
  let placed = hasPlacement(template) ? template : arrangeBest(template, everywhere).template;
  const pooled = hasLanes(template);
  const root = pooled ? canvasModel(template, null, containerKinds).root : null;
  if (root) {
    const clusters = [root, ...modelsOf(template).get(null)!.clusters.values()];
    const named = (cluster: Cluster) => sketch[cluster.kind === "root" ? "" : (cluster.node?.id ?? "")]?.flat() ?? [];
    const order = clusters.filter(isPool).flatMap(named).filter((id): id is string => id !== null);
    if (order.length || placed !== template) placed = laneLayout(placed, { ...options, order });
    // Lanes on the canvas itself are its one pool, and there is nothing to move whole.
    if (isPool(root)) return { template: placed, left: [], locked: [] };
  }
  const sized = roomForWords(placed, everywhere);
  const { nodeGap } = layoutGaps(sized, options);
  const { padding = PADDING, headerGap = HEADER } = options;

  const boxes = new Map<string, { x: number; y: number; w?: number; h?: number }>();
  const zones = new Map<string, { x: number; y: number; w: number; h: number }>();
  const left: string[] = [];
  const locked: string[] = [];
  const drawn = new Set<string | null>();
  for (const [frame, model] of modelsOf(sized)) {
    const keys = [...model.clusters.values()].map((c) => (c.kind === "root" ? (frame ?? "") : (c.node?.id ?? c.zone!.id)));
    if (!keys.some((key) => sketch[key])) continue;
    drawn.add(frame);
    const canvas = new Canvas(sized, model, sketch, nodeGap, containerKinds);
    const write = (cluster: Cluster, laid: Laid, origin: { x: number; y: number }) => {
      for (const m of cluster.members) {
        const b = laid.at.get(m.id);
        if (m.pinned && sketch[canvas.keyOf(cluster)]?.some((row) => row.includes(m.node?.id ?? m.cluster!.zone!.id))) locked.push(m.node?.id ?? m.cluster!.zone!.id);
        // Locked, or holding something that is: `polishLayout` makes room round it, below.
        if (!b || m.pinned) continue;
        const child = laid.children.get(m.id);
        const x = origin.x + b.x;
        const y = origin.y + b.y;
        if (m.node) {
          const reach = m.cluster ? { left: 0 } : captionReach(m.node);
          boxes.set(m.id, { x: x + reach.left, y: y + (m.cluster ? 0 : hangAbove(m.node)), ...(child && !m.node.collapsed ? { w: b.w, h: b.h } : {}) });
          // A group's members are placed from its corner; everything else, a zone's too, from the canvas's.
          if (child) write(m.cluster!, child, { x: 0, y: 0 });
        } else {
          zones.set(m.cluster!.zone!.id, { x, y, w: b.w, h: b.h });
          if (child) write(m.cluster!, child, { x, y });
        }
      }
    };
    write(model.root, canvas.lay(model.root), frame === null ? { x: 0, y: 0 } : { x: padding, y: headerGap });
    left.push(...canvas.left.map((id) => id.replace(/^zone:/, "")));
  }

  // An alternate of a box, one cloud's for another's, stands where the box does.
  const variantOf = variantGroups(sized);
  const ends = new Map(sized.nodes.map((n) => [n.id, n]));
  let doc: DiagramTemplate = {
    ...sized,
    nodes: sized.nodes.map((n) => (n.locked ? n : { ...n, ...boxes.get(variantOf.get(n.id) ?? n.id) })),
    // Every route, and every side an arrangement chose, was for boxes that have moved.
    edges: sized.edges.map((e) => {
      if (!boxes.has(e.source) && !boxes.has(e.target)) return e;
      const { points: _stale, ...rest } = e;
      if (rest.start?.auto) delete rest.start;
      if (rest.end?.auto) delete rest.end;
      return withHeldSides(rest, ends);
    }),
    ...(sized.zones ? { zones: sized.zones.map((z) => ({ ...z, ...zones.get(z.id) })) } : {}),
  };
  const out = left.filter((id) => ends.has(id));
  if (out.length) doc = placeAdded(doc, out, { containerKinds, ...(options.rankGap ? { rankGap: options.rankGap } : {}), nodeGap }).template;
  const held = doc.nodes.some((n) => n.locked) || !!doc.zones?.some((z) => z.locked);
  // Only the canvases the sketch draws: the others are arranged as somebody left them.
  for (const frame of drawn) {
    const frames = frame === null ? "root" : { drill: frame };
    doc = held
      ? polishLayout(doc, { ...options, frames })
      : settleLines(doc, { containerKinds, frames, ...(pooled && frame === null ? { keepSides: true } : {}) });
  }
  return { template: doc, left: out, locked };
}
