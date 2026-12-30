/**
 * Swimlanes: a process drawn in lanes, one for each role or system, with the
 * steps placed along it by their order and in the lane of whoever does them.
 *
 * A lane is a container (`kind: "lane"`), so a step belongs to one by its
 * `parentId` like anything in a group. What this adds is the arrangement, which
 * no general layout gives: every lane as long as the process and snug against
 * the next, a step's place along the lane decided by the whole process and not
 * by the lane it is in (so a hand-off between lanes moves on one rank), and a
 * step's place across the lane kept from one step to the next (so the work of
 * one role reads along one line).
 *
 * Lanes run across the page with the flow going right, or down it with the flow
 * going down: `settings.layout.direction`, and with none, whichever way the
 * lanes already lie. Lanes that share a parent are one pool; a pool that is a
 * group is fitted round its lanes.
 */
import { acyclicOrder } from "./autoplace";
import { roomForWords } from "./arrange";
import { badgeDepth } from "./line-ends";
import { settleLines } from "./route-lines";
import {
  CONTAINER_KINDS,
  KIND_SHAPES,
  LANE_KINDS,
  captionReach,
  captionRoom,
  hangAbove,
  hangBelow,
  isGlyphKind,
  type DiagramEdge,
  type DiagramNode,
  type DiagramTemplate,
  type EdgeAnchorSide,
  type LayoutDirection,
  type LayoutSpacing,
} from "./schema";
import { isPointedShape, LANE_BAND, laneRuns } from "./shapes";
import { approxTextWidth } from "./text";

/** How a process in swimlanes is set out. */
export interface LaneOptions {
  /** Which way the process reads: "right" lays the lanes as rows, "down" as columns. */
  direction?: LayoutDirection;
  /** How much room the steps are given. Default the document's own, else "normal". */
  spacing?: LayoutSpacing;
  /** Room between one step and the next along the lane, in px. */
  rankGap?: number;
  /** Room between two steps side by side in one lane, in px. */
  nodeGap?: number;
  /** The kinds that hold other boxes. Default the built-in ones. */
  containerKinds?: readonly string[];
  /** Whether a box is grown to show its words first. Default true. */
  fitText?: boolean;
  /** One of several pictures being compared: see `SettleOptions.draft`. */
  draft?: boolean;
  /** Lane ids in the order they are to stand in their pool. One it leaves out follows, as the document has them. */
  order?: readonly string[];
}

const GAPS: Record<LayoutSpacing, { rank: number; node: number }> = {
  compact: { rank: 40, node: 18 },
  normal: { rank: 56, node: 26 },
  airy: { rank: 76, node: 38 },
};
/** From the band to the first step, and from the last to the lane's end. */
const PAD_ALONG = 30;
/** From a lane's edge to the steps nearest it. */
const PAD_ACROSS = 22;
/** A lane with one small step in it is still a lane. */
const MIN_ACROSS = 96;
/** A pool's frame round its lanes: its name chip above them, a margin round the rest. */
const POOL_HEAD = 30;
const POOL_INSET = 10;
/** Between one pool and the next: where the messages between them run. */
const POOL_GAP = 72;
/** A pool with nothing in it, where no other says how long to be. */
const EMPTY_POOL = 320;
/** Between the remarks set out past the pools. */
const LOOSE_GAP = 24;
/** Between the names under two glyphs standing side by side. */
const CAPTION_CLEAR = 12;
/** Room a line's words need between two ranks, beyond the words themselves. */
const WORDS_ROOM = 36;
const WORDS_FONT = 12;
const WORDS_WRAP = 160;
/** The widest a line's words run beside a branch that turns off, before they wrap. */
const WORDS_TURNED = 110;
/** A lane's name: its size, how much wider bold runs than the measure, and the room round it. */
const NAME_FONT = 12;
const NAME_BOLD = 1.08;
const NAME_ROOM = 22;
/** Two steps this near level are level, for choosing which point of a diamond a branch leaves by. */
const LEVEL = 4;

/** Whether a document is drawn in lanes. */
export function hasLanes(template: DiagramTemplate): boolean {
  return template.nodes.some((n) => LANE_KINDS.includes(n.kind as string));
}

/** Which way a document's lanes run: asked for, or as they already lie. */
export function lanesRun(template: DiagramTemplate, direction?: LayoutDirection): "across" | "down" {
  const asked = direction ?? template.settings?.layout?.direction ?? "auto";
  if (asked === "down" || asked === "up") return "down";
  if (asked === "right" || asked === "left") return "across";
  const lane = template.nodes.find((n) => LANE_KINDS.includes(n.kind as string));
  return lane ? laneRuns(lane) : "across";
}

interface Extent {
  before: number;
  after: number;
}

interface Member {
  node: DiagramNode;
  lane: number;
  rank: number;
  row: number;
  /** From the box's centre, along the flow and across it. A name that hangs under a glyph is in the one it hangs in. */
  along: Extent;
  across: Extent;
  /** Half the width of a name hung under a glyph, where it lies along the flow. */
  caption: number;
}

interface Link {
  source: string;
  target: string;
  edge: DiagramEdge;
}

/** The side of its box a line leaves by, and the one it arrives by, where the arrangement says. */
interface Sides {
  start?: EdgeAnchorSide;
  end?: EdgeAnchorSide;
}

interface Pool {
  parent: string | null;
  lanes: DiagramNode[];
  /** A group beside the pools with no lanes of its own: a customer, a bank. It is its own one lane, its name along the top. */
  plain?: boolean;
}

/**
 * Arrange a document's swimlanes, and settle its lines. Pure: the document is
 * not changed. A group beside the pools that has no lanes is set out as a pool
 * with one, and takes its turn among them. Any other box in no lane stays where
 * it is, unless a pool or another box is there: then it stands past the pools.
 */
export function laneLayout(template: DiagramTemplate, options: LaneOptions = {}): DiagramTemplate {
  if (!hasLanes(template)) return template;
  const containerKinds = options.containerKinds ?? CONTAINER_KINDS;
  const sized = roomForWords(template, { containerKinds, frames: "root", fitText: options.fitText });
  const runs = lanesRun(sized, options.direction);
  const spacing = options.spacing ?? sized.settings?.layout?.spacing ?? "normal";
  const rankGap = options.rankGap ?? sized.settings?.layout?.rankGap ?? GAPS[spacing].rank;
  const nodeGap = options.nodeGap ?? sized.settings?.layout?.nodeGap ?? GAPS[spacing].node;

  const byId = new Map(sized.nodes.map((n) => [n.id, n]));
  const isLane = (n: DiagramNode | undefined) => !!n && LANE_KINDS.includes(n.kind as string);
  // Lanes that share a parent are one pool, in the order the document has them.
  const pools: Pool[] = [];
  const laned = new Set(sized.nodes.filter(isLane).map((n) => n.parentId ?? null));
  for (const n of sized.nodes) {
    if (!isLane(n)) {
      if (!n.parentId && !n.locked && !n.collapsed && containerKinds.includes(n.kind as string) && !holdsLanes(n.id, laned, byId)) pools.push({ parent: null, lanes: [n], plain: true });
      continue;
    }
    const parent = n.parentId ?? null;
    // A lane in a card's own canvas is that level's to arrange, not this one's.
    if (parent !== null && !containerKinds.includes(byId.get(parent)?.kind as string)) continue;
    const pool = pools.find((p) => p.parent === parent && !p.plain);
    if (pool) pool.lanes.push(n);
    else pools.push({ parent, lanes: [n] });
  }
  if (pools.every((pool) => pool.plain)) return template;
  if (options.order?.length) {
    const turn = new Map(options.order.map((id, i) => [id, i]));
    for (const pool of pools) pool.lanes.sort((a, b) => (turn.get(a.id) ?? Infinity) - (turn.get(b.id) ?? Infinity) || 0);
  }

  const moved = new Map<string, Partial<DiagramNode>>();
  const sides = new Map<string, Sides>();
  const ranked = new Set<string>();
  let cursor = 0;
  /** The longest pool with something in it, and the ones with nothing, which are drawn as long. */
  let longest = 0;
  const empty: string[] = [];
  for (const pool of pools) {
    const placed = arrangePool(sized, pool, { runs, rankGap, nodeGap });
    if (pool.plain) headed(placed, pool.lanes[0]!, runs);
    if (pool.plain && !placed.held) empty.push(pool.lanes[0]!.id);
    else longest = Math.max(longest, (runs === "across" ? placed.size.w : placed.size.h) + (pool.parent === null ? 0 : runs === "across" ? POOL_INSET * 2 : POOL_HEAD + POOL_INSET));
    for (const [id, at] of placed.nodes) moved.set(id, at);
    for (const [id, pair] of placed.sides) sides.set(id, pair);
    for (const id of placed.ranked) ranked.add(id);
    const frame = pool.parent === null ? null : byId.get(pool.parent)!;
    if (!frame) {
      // Lanes on the canvas itself: from its origin, the next pool past them.
      for (const lane of pool.lanes) {
        const at = moved.get(lane.id)!;
        moved.set(lane.id, runs === "across" ? { ...at, y: at.y! + cursor } : { ...at, x: at.x! + cursor });
      }
      cursor += (runs === "across" ? placed.size.h : placed.size.w) + POOL_GAP;
      continue;
    }
    // A group round its lanes: its name above them, and the lanes moved in under it.
    for (const lane of pool.lanes) {
      const at = moved.get(lane.id)!;
      moved.set(lane.id, { ...at, x: at.x! + POOL_INSET, y: at.y! + POOL_HEAD });
    }
    const w = placed.size.w + POOL_INSET * 2;
    const h = placed.size.h + POOL_HEAD + POOL_INSET;
    // A pool inside another frame keeps its place there; one on the canvas takes its turn.
    if (frame.parentId) moved.set(frame.id, { w, h });
    else {
      moved.set(frame.id, runs === "across" ? { x: 0, y: cursor, w, h } : { x: cursor, y: 0, w, h });
      cursor += (runs === "across" ? h : w) + POOL_GAP;
    }
  }

  for (const id of empty) moved.set(id, { ...moved.get(id)!, ...(runs === "across" ? { w: longest || EMPTY_POOL } : { h: longest || EMPTY_POOL }) });
  standLoose(sized.nodes, moved, { containerKinds, runs, from: Math.max(0, cursor - POOL_GAP) + LOOSE_GAP });

  const anchored = (a: DiagramEdge["start"]) => !!a && !a.auto;
  const doc: DiagramTemplate = {
    ...sized,
    nodes: sized.nodes.map((n) => (moved.has(n.id) ? { ...n, ...moved.get(n.id) } : n)),
    edges: sized.edges.map((e) => {
      // A line somebody gave a side or a shape keeps it; a loop on one box draws itself.
      if (e.source === e.target || anchored(e.start) || anchored(e.end)) return e;
      const { points: _points, start: _start, end: _end, labelT: _labelT, ...bare } = e;
      const pair = sides.get(e.id);
      return {
        ...bare,
        ...(pair?.start ? { start: { side: pair.start, auto: true } } : {}),
        ...(pair?.end ? { end: { side: pair.end, auto: true } } : {}),
      };
    }),
  };
  return settleLines(doc, { containerKinds, frames: "root", keepSides: true, ...(options.draft ? { draft: true } : {}) });
}

/** Whether a group has a lane anywhere in it. */
function holdsLanes(id: string, laned: ReadonlySet<string | null>, byId: ReadonlyMap<string, DiagramNode>): boolean {
  for (let parent of laned) {
    const seen = new Set<string>();
    while (parent && !seen.has(parent)) {
      if (parent === id) return true;
      seen.add(parent);
      parent = byId.get(parent)?.parentId ?? null;
    }
  }
  return false;
}

interface PlacedPool {
  nodes: Map<string, Partial<DiagramNode>>;
  sides: Map<string, Sides>;
  ranked: Set<string>;
  size: { w: number; h: number };
  /** Whether anything stands in it. */
  held: boolean;
}

/** A group arranged as one lane, given a group's name along its top in place of a lane's band at its end. */
function headed(placed: PlacedPool, group: DiagramNode, runs: "across" | "down"): void {
  const across = runs === "across";
  const less = { x: across ? LANE_BAND : 0, y: (across ? 0 : LANE_BAND) - POOL_HEAD };
  for (const [id, at] of placed.nodes) {
    if (id === group.id) continue;
    placed.nodes.set(id, { ...at, ...(at.x === undefined ? {} : { x: at.x - less.x }), ...(at.y === undefined ? {} : { y: at.y - less.y }) });
  }
  placed.size = { w: placed.size.w - less.x, h: placed.size.h - less.y };
  placed.nodes.set(group.id, { ...placed.nodes.get(group.id), w: placed.size.w, h: placed.size.h });
}

/** The boxes on the canvas in no pool that something now stands on, in a row past the pools. */
function standLoose(
  nodes: readonly DiagramNode[],
  moved: Map<string, Partial<DiagramNode>>,
  at: { containerKinds: readonly string[]; runs: "across" | "down"; from: number },
): void {
  const top = nodes.filter((n) => !n.parentId && !n.outside).map((n) => ({ ...n, ...moved.get(n.id) }));
  const meets = (a: DiagramNode, b: DiagramNode) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const stands = top.filter((n) => moved.has(n.id) || n.locked || at.containerKinds.includes(n.kind as string));
  let along = 0;
  for (const n of top) {
    if (stands.includes(n)) continue;
    if (stands.some((other) => meets(n, other))) {
      const across = at.runs === "across";
      // What rises over a glyph's box, and what hangs beside it, are in the row too.
      n.x = across ? along + captionReach(n).left : at.from;
      n.y = across ? at.from + hangAbove(n) : along + hangAbove(n);
      along = (across ? n.x + n.w + captionReach(n).right : n.y + n.h + hangBelow(n)) + LOOSE_GAP;
      moved.set(n.id, { x: n.x, y: n.y });
    }
    stands.push(n);
  }
}

function arrangePool(template: DiagramTemplate, pool: Pool, at: { runs: "across" | "down"; rankGap: number; nodeGap: number }): PlacedPool {
  const across = at.runs === "across";
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const laneIndex = new Map(pool.lanes.map((lane, i) => [lane.id, i]));

  // What stands in a lane: its own children. Anything deeper moves with the child it is in.
  const members = new Map<string, Member>();
  for (const n of template.nodes) {
    const lane = n.parentId ? laneIndex.get(n.parentId) : undefined;
    if (lane === undefined) continue;
    const hang = hangBelow(n);
    // An open gate's bubble rises over the box: kept clear like what hangs under it.
    // So does a glyph's name stood over the mark.
    const rise = hangAbove(n);
    // A name beside the mark runs past that side by all of its width; under or
    // over it, past both when it is wider than the mark.
    const reach = captionReach(n);
    const glyph = isGlyphKind(n.kind as string);
    const beside = n.captionSide === "left" || n.captionSide === "right";
    const name = beside ? 0 : captionRoom(n).w;
    members.set(n.id, {
      node: n,
      lane,
      rank: 0,
      row: 0,
      along: across
        ? beside
          ? { before: n.w / 2 + reach.left, after: n.w / 2 + reach.right }
          : { before: n.w / 2 + (glyph ? 0 : reach.left), after: n.w / 2 + (glyph ? 0 : reach.right) }
        : { before: n.h / 2 + rise, after: n.h / 2 + hang },
      across: across
        ? { before: n.h / 2 + rise, after: n.h / 2 + hang }
        : beside
          ? { before: n.w / 2 + reach.left, after: n.w / 2 + reach.right }
          : { before: Math.max(n.w / 2 + (glyph ? 0 : reach.left), name / 2), after: Math.max(n.w / 2 + (glyph ? 0 : reach.right), name / 2) },
      caption: across ? name / 2 : 0,
    });
  }
  const memberOf = (id: string): string | undefined => {
    let node = byId.get(id);
    const seen = new Set<string>();
    while (node && !members.has(node.id) && node.parentId && !seen.has(node.id)) {
      seen.add(node.id);
      node = byId.get(node.parentId);
    }
    return node && members.has(node.id) ? node.id : undefined;
  };

  // A note is a remark on a step, not a step: it stands with what it is joined to.
  const isNote = (id: string) => members.get(id)!.node.kind === "text";
  const links: Link[] = [];
  const notes = new Map<string, string>();
  for (const edge of template.edges) {
    const source = memberOf(edge.source);
    const target = memberOf(edge.target);
    if (!source || !target || source === target) continue;
    if (isNote(source) || isNote(target)) {
      const note = isNote(source) ? source : target;
      const of = note === source ? target : source;
      if (!isNote(of) && !notes.has(note)) notes.set(note, of);
      continue;
    }
    links.push({ source, target, edge });
  }
  const steps = [...members.keys()].filter((id) => !isNote(id));

  // The order of the process: only the lines that close a loop run backward.
  const order = acyclicOrder(steps, links);
  const forward = (l: Link) => order.get(l.source)! < order.get(l.target)!;
  const outs = new Map<string, Link[]>(steps.map((id) => [id, []]));
  const ins = new Map<string, Link[]>(steps.map((id) => [id, []]));
  for (const l of links) {
    if (!forward(l)) continue;
    outs.get(l.source)!.push(l);
    ins.get(l.target)!.push(l);
  }
  const inOrder = [...steps].sort((a, b) => order.get(a)! - order.get(b)!);
  // A step stands one rank past the last thing it waits for.
  for (const id of inOrder) {
    for (const l of outs.get(id)!) {
      const to = members.get(l.target)!;
      to.rank = Math.max(to.rank, members.get(id)!.rank + 1);
    }
  }
  // What nothing leads to (a second start, a timer) stands just before what it leads to.
  for (const id of [...inOrder].reverse()) {
    const next = outs.get(id)!;
    if (ins.get(id)!.length || !next.length) continue;
    members.get(id)!.rank = Math.min(...next.map((l) => members.get(l.target)!.rank)) - 1;
  }
  for (const [note, of] of notes) members.get(note)!.rank = members.get(of)!.rank;

  // What only a side line leads to (what is done when a step runs late, or
  // fails) and what only that leads to: it stands beside the process's own way.
  const aside = new Set<string>();
  for (const id of inOrder) {
    const from = ins.get(id)!;
    if (from.length && from.every((l) => l.edge.secondary || aside.has(l.source))) aside.add(id);
  }

  // Across its lane a step keeps the line of the step before it, so one role's
  // work reads straight along; two steps in one lane at one rank stand side by side.
  const ranks = Math.max(0, ...[...members.values()].map((m) => m.rank)) + 1;
  const rowsOf = pool.lanes.map(() => 1);
  // A line that passes ranks inside one lane, with no other way between its
  // ends that stays in the lane, is the lane's own way on: it runs straight,
  // and what stands at the ranks it passes stands beside it. (Where another
  // way does stay in the lane, that chain is the way on, and the line is a
  // shortcut round it.)
  const staysInLane = (l: Link): boolean => {
    const lane = members.get(l.source)!.lane;
    const seen = new Set<string>([l.source]);
    const queue = [l.source];
    while (queue.length) {
      const id = queue.shift()!;
      for (const next of outs.get(id)!) {
        if (next === l || seen.has(next.target) || aside.has(next.target) || members.get(next.target)!.lane !== lane) continue;
        if (next.target === l.target) return true;
        seen.add(next.target);
        queue.push(next.target);
      }
    }
    return false;
  };
  const through = links.filter((l) => {
    const from = members.get(l.source)!;
    const to = members.get(l.target)!;
    return forward(l) && from.lane === to.lane && to.rank > from.rank + 1 && !staysInLane(l);
  });
  for (let rank = 0; rank < ranks; rank++) {
    for (let lane = 0; lane < pool.lanes.length; lane++) {
      const cell = [...members.values()].filter((m) => m.lane === lane && m.rank === rank);
      if (!cell.length) continue;
      const wanted = (m: Member): number | undefined => {
        if (m.node.kind === "text") return undefined;
        const before = ins
          .get(m.node.id)!
          .map((l) => members.get(l.source)!)
          .filter((p) => p.lane === lane)
          .sort((a, b) => Number(aside.has(a.node.id)) - Number(aside.has(b.node.id)) || b.rank - a.rank)[0];
        return before?.row;
      };
      // The lines passing this rank in this lane, each on the line of the step it left.
      const taken = new Set<number>(
        through
          .filter((l) => members.get(l.source)!.lane === lane && members.get(l.source)!.rank < rank && members.get(l.target)!.rank > rank)
          .map((l) => members.get(l.source)!.row),
      );
      const take = (m: Member, from: number) => {
        // The nearest free line to the one it wants: below first, as a list grows.
        let row = from;
        for (let d = 1; taken.has(row); d++) {
          if (!taken.has(from + d)) row = from + d;
          else if (from - d >= 0 && !taken.has(from - d)) row = from - d;
        }
        taken.add(row);
        m.row = row;
        rowsOf[lane] = Math.max(rowsOf[lane]!, row + 1);
      };
      const later = (m: Member) => Number(aside.has(m.node.id));
      const withLine = cell.filter((m) => wanted(m) !== undefined).sort((a, b) => wanted(a)! - wanted(b)! || later(a) - later(b));
      for (const m of withLine) take(m, wanted(m)!);
      for (const m of cell) if (!withLine.includes(m)) take(m, 0);
    }
  }

  // Across the flow: each lane as deep as its lines of steps.
  const laneRows = pool.lanes.map((_, lane) =>
    Array.from({ length: rowsOf[lane]! }, (_row, row) => {
      const inRow = [...members.values()].filter((m) => m.lane === lane && m.row === row);
      return {
        before: Math.max(0, ...inRow.map((m) => m.across.before)),
        after: Math.max(0, ...inRow.map((m) => m.across.after)),
      };
    }),
  );
  // Deep enough for its name too, which runs along its end.
  const depthOf = laneRows.map((rows, lane) =>
    Math.max(
      MIN_ACROSS,
      // A group's name lies along its top, and asks for no depth.
      pool.plain ? 0 : Math.ceil(approxTextWidth(pool.lanes[lane]!.label, NAME_FONT, "sans") * NAME_BOLD) + NAME_ROOM,
      PAD_ACROSS * 2 + rows.reduce((sum, r) => sum + r.before + r.after, 0) + at.nodeGap * (rows.length - 1),
    ),
  );
  const rowCentre = laneRows.map((rows, lane) => {
    const used = rows.reduce((sum, r) => sum + r.before + r.after, 0) + at.nodeGap * (rows.length - 1);
    let y = (depthOf[lane]! - used) / 2;
    return rows.map((r) => {
      const c = y + r.before;
      y += r.before + r.after + at.nodeGap;
      return c;
    });
  });

  const laneAt: number[] = [];
  let offset = 0;
  for (const depth of depthOf) {
    laneAt.push(offset);
    offset += Math.round(depth);
  }
  const acrossOf = (m: Member) => rowCentre[m.lane]![m.row]!;

  // Which side of its box each line leaves and arrives by.
  const out: EdgeAnchorSide = across ? "right" : "bottom";
  const into: EdgeAnchorSide = across ? "left" : "top";
  const lesser: EdgeAnchorSide = across ? "top" : "left";
  const greater: EdgeAnchorSide = across ? "bottom" : "right";
  const place = (id: string) => {
    const m = members.get(id)!;
    return laneAt[m.lane]! + acrossOf(m);
  };
  const pointed = (id: string) => isPointedShape(KIND_SHAPES[members.get(id)!.node.kind as string]);
  /**
   * The points of a diamond or a ring that its branches take: the one that
   * goes on along the flow leaves by the point facing it, and the ones that
   * turn off leave by the points either side, each toward where it is going.
   */
  const fan = (hub: string, others: string[], straight: EdgeAnchorSide): Map<string, EdgeAnchorSide> => {
    const taken = new Map<string, EdgeAnchorSide>();
    if (!pointed(hub) || others.length < 2) {
      for (const id of others) taken.set(id, straight);
      return taken;
    }
    const here = place(hub);
    const sorted = [...others].sort((a, b) => place(a) - place(b));
    const first = sorted[0]!;
    const final = sorted[sorted.length - 1]!;
    for (const id of sorted) taken.set(id, straight);
    if (sorted.length === 2) {
      if (place(first) >= here - LEVEL) taken.set(final, greater);
      else if (place(final) <= here + LEVEL) taken.set(first, lesser);
      else {
        taken.set(first, lesser);
        taken.set(final, greater);
      }
      return taken;
    }
    if (place(first) < here - LEVEL) taken.set(first, lesser);
    if (place(final) > here + LEVEL) taken.set(final, greater);
    return taken;
  };
  const leaves = new Map<string, Map<string, EdgeAnchorSide>>();
  const arrives = new Map<string, Map<string, EdgeAnchorSide>>();
  for (const id of steps) {
    leaves.set(id, fan(id, [...new Set(outs.get(id)!.map((l) => l.target))], out));
    arrives.set(id, fan(id, [...new Set(ins.get(id)!.map((l) => l.source))], into));
  }
  // Only the sides that say something are given: the point of a diamond a
  // branch takes, and the way round of a way back. An ordinary hand-off is
  // left to the router, which finds the shortest way between two boxes.
  const branches = (id: string, of: Map<string, Link[]>) => pointed(id) && new Set(of.get(id)!.map((l) => (of === outs ? l.target : l.source))).size > 1;
  const sides = new Map<string, Sides>();
  for (const l of links) {
    if (forward(l)) {
      const pair: Sides = {
        ...(branches(l.source, outs) ? { start: leaves.get(l.source)!.get(l.target)! } : {}),
        ...(branches(l.target, ins) ? { end: arrives.get(l.target)!.get(l.source)! } : {}),
      };
      if (pair.start || pair.end) sides.set(l.edge.id, pair);
      continue;
    }
    // A way back leaves the flow's own line: over it where the two are level,
    // and by the sides that face each other where they are not.
    const from = place(l.source);
    const to = place(l.target);
    if (Math.abs(from - to) <= LEVEL) {
      const m = members.get(l.source)!;
      const edge = m.row > 0 && m.row === rowsOf[m.lane]! - 1 ? greater : lesser;
      sides.set(l.edge.id, { start: across ? edge : greater, end: across ? edge : greater });
    } else {
      sides.set(l.edge.id, to < from ? { start: lesser, end: greater } : { start: greater, end: lesser });
    }
  }

  // Along the flow: one column a rank, as wide as its widest step, and as far
  // from the next as the gap, the words on a line between them, or the names
  // under two glyphs need.
  const rankOf = Array.from({ length: ranks }, () => ({ before: 0, after: 0, caption: 0, words: 0 }));
  for (const m of members.values()) {
    const r = rankOf[m.rank]!;
    r.before = Math.max(r.before, m.along.before);
    r.after = Math.max(r.after, m.along.after);
    r.caption = Math.max(r.caption, m.caption);
  }
  for (const l of links) {
    const { label, startBadge, endBadge } = l.edge;
    if (!(label || startBadge || endBadge) || !forward(l)) continue;
    const from = members.get(l.source)!.rank;
    if (members.get(l.target)!.rank !== from + 1) continue;
    const badges = badgeDepth(startBadge, across ? "left" : "top") + badgeDepth(endBadge, across ? "left" : "top");
    if (!label) {
      rankOf[from]!.words = Math.max(rankOf[from]!.words, badges + WORDS_ROOM);
      continue;
    }
    const wide = approxTextWidth(label, WORDS_FONT, "sans");
    // A branch that turns off carries its words beside the turn, where they wrap.
    const turns = (sides.get(l.edge.id)?.start ?? out) !== out;
    const words = !across
      ? Math.ceil(wide / WORDS_WRAP) * 15 + WORDS_ROOM
      : turns
        ? Math.min(WORDS_TURNED, wide) - 10
        : Math.min(WORDS_WRAP, wide) + WORDS_ROOM;
    rankOf[from]!.words = Math.max(rankOf[from]!.words, words + badges);
  }
  const centre: number[] = [];
  for (let r = 0; r < ranks; r++) {
    const here = rankOf[r]!;
    if (r === 0) {
      centre.push(Math.max(here.before, here.caption));
      continue;
    }
    const prev = rankOf[r - 1]!;
    const gap = Math.max(at.rankGap, prev.words);
    centre.push(centre[r - 1]! + Math.max(prev.after + gap + here.before, prev.caption + CAPTION_CLEAR + here.caption));
  }
  const last = rankOf[ranks - 1]!;
  const length = centre[ranks - 1]! + Math.max(last.after, last.caption);

  // A lane is as long as the process — and long enough to still read as a
  // lane lying this way (see `laneRuns`).
  const deepest = Math.max(...depthOf);
  const run = Math.max(LANE_BAND + PAD_ALONG * 2 + length, across ? deepest : deepest + 1);
  const nodes = new Map<string, Partial<DiagramNode>>();
  pool.lanes.forEach((lane, i) => {
    const depth = Math.round(depthOf[i]!);
    const from = laneAt[i]!;
    nodes.set(lane.id, across ? { x: 0, y: from, w: Math.round(run), h: depth } : { x: from, y: 0, w: depth, h: Math.round(run) });
  });
  const start = LANE_BAND + PAD_ALONG;
  const centreOf = (m: Member) => ({ along: start + centre[m.rank]!, across: acrossOf(m) });
  for (const m of members.values()) {
    const c = centreOf(m);
    nodes.set(
      m.node.id,
      across
        ? { x: Math.round(c.along - m.node.w / 2), y: Math.round(c.across - m.node.h / 2) }
        : { x: Math.round(c.across - m.node.w / 2), y: Math.round(c.along - m.node.h / 2) },
    );
  }

  return {
    nodes,
    sides,
    ranked: new Set(steps),
    held: members.size > 0,
    size: across ? { w: Math.round(run), h: offset } : { w: offset, h: Math.round(run) },
  };
}
