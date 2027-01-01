/**
 * layout.ts — container-constrained automatic layout.
 *
 * A layered (Sugiyama-style) arrangement: rank nodes by longest path along the
 * edges, order within each rank to reduce crossings, then assign coordinates.
 * Left-to-right, matching how the schema asks an LLM to lay diagrams out.
 *
 * Written in-package rather than pulling in dagre for one reason: the layout
 * has to respect *containers*. Nodes belong to a zone or a group, and a global
 * layout that ignored that would drag nodes out of the region that decides
 * whether they're visible at all — silently changing the document's meaning.
 * dagre has no notion of that constraint, so it would need a per-container
 * driver on top anyway; the ranking itself is the small part.
 *
 * Scope, deliberately: this arranges nodes *within* each container and
 * arranges root-level nodes globally. Containers grow to fit their contents
 * but do not move relative to each other — a "tidy" that also rearranged the
 * user's regions would be a surprise, not a convenience.
 *
 * KNOWN LIMITATION: overlapping zones are laid out independently, so a host
 * region's contents can land on top of an island drawn inside it. Avoiding
 * that needs obstacle-aware packing, which is a much larger problem than the
 * ranking. In practice islands sit in a corner and the collision doesn't
 * arise; when it does, the fix is to drag the island or the node clear.
 */
import { pointInZone } from "./zones";
import { reattach } from "./attached";
import { COLLAPSED_SIZE, CONTAINER_KINDS, carriedBy, hangBelow, processReads, visibleElements } from "./schema";
import type { ArrangeMode, DiagramNode, DiagramTemplate } from "./schema";
import { DEPENDENCY_RELATION } from "./tasks";
import { roadmapLayout } from "./roadmap";
import { arrangeFunctionModels, hasFunctionModel } from "./function-model";
import { arrangeUseCases, hasUseCases } from "./use-case-layout";
import { LANE_BAND, laneRuns } from "./shapes";
import { fitLanes, isLane, levelsIn } from "./lane-fit";
import { tiersLayout } from "./tiers";
import { hasLanes, laneLayout, lanesOnLevel } from "./lanes";
import { isotonic } from "./isotonic";
import { bilayerCrossings, cardParentIdsOf, frameResolver, variantGroups } from "./layout-frames";
import { autoPlace, draftsWorthIt, finishLines, roomForWords, type ArrangeOptions } from "./arrange";
import { besideOutside, standsAside } from "./outside";
import { contextMapLayout } from "./context-map";
import { directedLayout } from "./directed";
import { settleLines } from "./route-lines";
import { lintLayout } from "./layout-lint";
import { acyclicOrder } from "./autoplace";

export interface LayoutOptions {
  /** Horizontal gap between ranks. */
  rankGap?: number;
  /** Vertical gap between nodes in the same rank. */
  nodeGap?: number;
  /** Inset from a container's edges. */
  padding?: number;
  /** Extra top inset, clearing a zone or group's header chip. */
  headerGap?: number;
  /**
   * Kinds that render as open containers. A parent of any OTHER kind is a
   * card whose children are drill-in detail: layout never moves them, never
   * resizes the card, and never mixes their local coords into root space.
   */
  containerKinds?: readonly string[];
  /**
   * Which coordinate frames to arrange. A card's children live in their own
   * drilled canvas, so "the layout" is really one layout per frame:
   *
   *   "root" (default) — the visible canvas only, leaving drill spaces alone
   *                      so a Tidy never rearranges a level you cannot see
   *   "all"            — every frame; for a document with no layout yet (a
   *                      bare content doc, a fresh generation), where the
   *                      alternative is each drill space piled at its origin
   *   { drill: id }    — only that card's drilled canvas (Tidy while focused)
   */
  frames?: "root" | "all" | { drill: string };
  /**
   * The width:height a frame should tend toward, 1.6 by default (a canvas is
   * wider than it is tall). A rank with many members and few edges among them
   * otherwise becomes one very tall spine — 22 tables in a band stack some
   * 3,700px high and fit-zoom to 15% — so a rank taller than the target is
   * wrapped into side-by-side sub-columns. A rank that fits on a screen
   * ({@link WRAP_FLOOR}) is never wrapped, so small diagrams lay out exactly
   * as they always did. 0 turns the wrapping off.
   *
   * For the "flow" and "untangle" modes only. "auto", the default, aims at no
   * shape unless asked for one by `shape`, and ignores this.
   */
  aspect?: number;
  /**
   * What the arrangement optimises for — see `ARRANGE_MODES`. Unset, the
   * document's own `settings.arrange` decides, and "auto" when it says
   * nothing: so a Tidy keeps arranging the way the document was last set.
   */
  mode?: ArrangeMode;
  /** How "auto" arranges: see `LayoutPreferences`. Ignored by the other modes. */
  algorithm?: ArrangeOptions["algorithm"];
  direction?: ArrangeOptions["direction"];
  shape?: ArrangeOptions["shape"];
  spacing?: ArrangeOptions["spacing"];
  /** Whether "auto" grows a box its words don't fit. Default true. */
  fitText?: boolean;
}

/** The width:height a laid-out frame tends toward — a canvas is wider than tall. */
export const WRAP_ASPECT = 1.6;
/**
 * A rank shorter than this is never wrapped, whatever the aspect asks: about
 * a laptop canvas at 100%, so three stacked services stay a stack and the
 * wrap only ever touches a rank that would not fit on a screen anyway.
 */
export const WRAP_FLOOR = 720;
/**
 * How tall a level whose boxes cover `area` should be to sit at
 * {@link WRAP_ASPECT}, never below {@link WRAP_FLOOR}. Shared with the
 * scoped view, which fans a drilled level's ghosts by the same rule.
 */
export function wrapHeight(area: number, aspect = WRAP_ASPECT): number {
  return aspect > 0 ? Math.max(WRAP_FLOOR, Math.sqrt(area / aspect)) : Infinity;
}
const DEFAULTS = {
  rankGap: 90,
  nodeGap: 28,
  padding: 28,
  headerGap: 52,
  aspect: WRAP_ASPECT,
  mode: "flow",
} as const satisfies LayoutMetrics;

/** The numeric knobs — what the pure placement routines consume. */
type LayoutMetrics = Required<
  Omit<LayoutOptions, "containerKinds" | "frames" | "algorithm" | "direction" | "shape" | "spacing" | "fitText">
>;

/**
 * The lane kept for a line that skips ranks, as the points it runs through —
 * level past each rank between its ends. In the coordinates `upper` was placed
 * in, with where that was, so the lane can follow the box to the canvas.
 */
interface Lane {
  upper: string;
  lower: string;
  upperAt: { x: number; y: number };
  points: Array<{ x: number; y: number }>;
  /**
   * A way back: a line from `upper` to an earlier rank, drawn as an arc under
   * the flow (or over it), out by that side of one box and in by the same
   * side of the other.
   */
  arc?: "top" | "bottom";
}

interface Placed {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Sized {
  id: string;
  w: number;
  h: number;
}

interface Link {
  source: string;
  target: string;
}

/**
 * Rank by longest path from a source: a node sits one rank past its deepest
 * predecessor. Kahn's algorithm, so a cycle simply leaves nodes unranked
 * rather than looping forever; anything left over lands in rank 0.
 */
function rankNodes(ids: ReadonlySet<string>, links: readonly Link[]): Map<string, number> {
  // A loop has no first box, and Kahn's algorithm ranks nothing on one: a
  // retry, a two-way pair or a ring used to land whole in rank 0, one column
  // with every line looping round it. So the lines that close a loop are left
  // out of the ranking — the ones a reader would call the way back, walking
  // from the boxes nothing points at. A document without loops has none, and
  // ranks as it always did.
  const walk = acyclicOrder([...ids], links);
  const internal = links.filter((e) => walk.get(e.source)! < walk.get(e.target)!);
  const outgoing = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  for (const id of ids) {
    outgoing.set(id, []);
    indegree.set(id, 0);
  }
  for (const e of internal) {
    outgoing.get(e.source)!.push(e.target);
    indegree.set(e.target, (indegree.get(e.target) ?? 0) + 1);
  }

  const rank = new Map<string, number>();
  const queue: string[] = [];
  for (const id of ids) if ((indegree.get(id) ?? 0) === 0) (rank.set(id, 0), queue.push(id));

  const pending = new Map(indegree);
  while (queue.length) {
    const id = queue.shift()!;
    const r = rank.get(id) ?? 0;
    for (const next of outgoing.get(id) ?? []) {
      rank.set(next, Math.max(rank.get(next) ?? 0, r + 1));
      pending.set(next, (pending.get(next) ?? 0) - 1);
      if ((pending.get(next) ?? 0) === 0) queue.push(next);
    }
  }
  for (const id of ids) if (!rank.has(id)) rank.set(id, 0); // cycle remnants

  // ── Tighten: pull a node toward what it feeds ─────────────────────────────
  // Longest path puts every source in the first rank, however far away the
  // one thing it connects to sits — a table whose only line goes to the last
  // rank stretches that line across the whole diagram. Moving a node one rank
  // right shortens each outgoing line by one and lengthens each incoming one
  // by one, so a node with more lines out than in slides right until it sits
  // just before its nearest successor. Predecessors never lose a rank to it:
  // a node only ever moves right, and never past what it feeds.
  let moved = true;
  for (let guard = 0; moved && guard < ids.size; guard += 1) {
    moved = false;
    for (const id of ids) {
      const succ = outgoing.get(id) ?? [];
      if (succ.length <= (indegree.get(id) ?? 0)) continue;
      const ceiling = Math.min(...succ.map((s) => rank.get(s)!)) - 1;
      if (ceiling > rank.get(id)!) {
        rank.set(id, ceiling);
        moved = true;
      }
    }
  }
  return rank;
}

/**
 * The room after each column. A line between two columns climbs or drops as
 * far as its ends are apart, and in the standard gap a steep one has nowhere
 * to turn: a fan of twelve from one box crosses itself on the way out. So a
 * gap grows with the steepest line across it, up to three times the standard.
 */
function columnGaps(
  columns: readonly (readonly string[])[],
  centreY: (id: string) => number,
  links: readonly Link[],
  opts: LayoutMetrics,
): number[] {
  const columnOf = new Map<string, number>();
  columns.forEach((row, ci) => row.forEach((id) => columnOf.set(id, ci)));
  const steepest = columns.map(() => 0);
  for (const e of links) {
    const a = columnOf.get(e.source);
    const b = columnOf.get(e.target);
    if (a === undefined || b === undefined || Math.abs(a - b) !== 1) continue;
    const gap = Math.min(a, b);
    steepest[gap] = Math.max(steepest[gap]!, Math.abs(centreY(e.source) - centreY(e.target)));
  }
  return steepest.map((dy) => Math.round(Math.min(opts.rankGap * 3, Math.max(opts.rankGap, dy * STEEP))));
}
/** The run a line needs for its rise: a gap is at least this much of the steepest line's climb. */
const STEEP = 0.4;

/** How many times taller than wide a picture of joined ranks may be before a rank is split. */
const TOWER = 3;

/**
 * Split ranks that would tower (see `aspect`) into side-by-side sub-columns.
 * The target comes from the total area the boxes occupy, so it scales with
 * the content rather than being a fixed pixel count; the floor keeps it from
 * ever touching a rank that fits on a screen, which is what keeps small
 * diagrams byte-identical.
 */
function wrapRanks(
  ranks: readonly (readonly string[])[],
  sizeById: ReadonlyMap<string, Sized>,
  opts: LayoutMetrics,
  /**
   * The ranks are joined by lines. A line to a box in a rank's second
   * sub-column has to get past the first, and there is no clean way: straight
   * through its boxes, or in a loop round the whole rank (an org chart's
   * eleven teams in three columns, a gateway's twelve services in two). So a
   * rank lines run into is split only when the picture would otherwise be a
   * tower — {@link TOWER} times taller than wide — where the loops are the
   * lesser fault. Boxes no line touches wrap as they always did.
   */
  joined = false,
): string[][] {
  const colHeight = (row: readonly string[]) =>
    row.reduce((sum, id) => sum + sizeById.get(id)!.h, 0) + opts.nodeGap * (row.length - 1);
  const area = [...sizeById.values()].reduce(
    (sum, i) => sum + (i.w + opts.rankGap) * (i.h + opts.nodeGap),
    0,
  );
  const targetHeight = wrapHeight(area, opts.aspect);
  const unwrappedWidth =
    ranks.reduce((sum, row) => sum + Math.max(0, ...row.map((id) => sizeById.get(id)!.w)), 0) +
    opts.rankGap * Math.max(0, ranks.length - 1);
  const columns: string[][] = [];
  for (const row of ranks) {
    if (row.length < 2 || colHeight(row) <= targetHeight || (joined && colHeight(row) <= TOWER * unwrappedWidth)) {
      columns.push([...row]);
      continue;
    }
    const parts = Math.min(row.length, Math.ceil(colHeight(row) / targetHeight));
    const per = Math.ceil(row.length / parts);
    for (let i = 0; i < row.length; i += per) columns.push(row.slice(i, i + per));
  }
  return columns;
}

/**
 * Arrange a set of boxes by the edges between them.
 *
 * Returns positions relative to (0,0) plus the total size occupied. Pure — it
 * knows nothing about zones or groups, which is what lets the same routine
 * drive every container and the root canvas.
 *
 * "flow" ranks by longest path, orders each rank once by the mean position of
 * its predecessors, and stacks the ranks left to right — compact and quick.
 * "untangle" is the same skeleton with the lines given the final say; see
 * {@link layoutUntangled}.
 */
function layoutGroup(
  items: Sized[],
  edges: ReadonlyArray<Link>,
  opts: LayoutMetrics,
  tethers: ReadonlyArray<Link> = [],
  lanes?: Lane[],
): { placed: Placed[]; width: number; height: number } {
  if (!items.length) return { placed: [], width: 0, height: 0 };
  // Both modes are one skeleton: ranks, a lane for each line that skips one,
  // boxes level with what they connect to. "untangle" keeps re-ordering the
  // ranks while lines cross; "flow" orders each once, by what feeds it.
  return layoutUntangled(items, edges, opts, tethers, lanes);
}

// ── Untangle ────────────────────────────────────────────────────────────────

/** Prefix every channel id carries — a NUL, which no authored id contains. */
const CHANNEL_PREFIX = " channel:";
/** The pull a channel exerts on what it connects to — see `layoutUntangled`. */
const CHANNEL_WEIGHT = 4;
/** Crossing-reduction sweeps, and how many fruitless ones end the search. */
const UNTANGLE_SWEEPS = 24;
const UNTANGLE_PATIENCE = 4;
/** Rounds of sliding boxes level with what they connect to. */
const STRAIGHTEN_ROUNDS = 4;

/**
 * The same layered layout, optimised for the lines rather than the boxes.
 *
 * Three things "flow" does not do:
 *
 *  1. A line that spans several ranks is threaded through a *channel* — a
 *     zero-width member of every rank between, ordered and spaced like a box.
 *     Left to its own devices the straight line from rank 0 to rank 2 runs
 *     through whatever sits in rank 1; a channel is a slot no box may take.
 *  2. Ranks are re-ordered by repeated barycentre sweeps in both directions,
 *     each followed by an adjacent-swap pass, keeping the ordering with the
 *     fewest crossings. One downward pass fixes the obvious cases; a crossing
 *     that only re-ordering the FIRST rank can remove needs the upward one.
 *  3. Boxes then slide up or down their column toward the mean of what they
 *     connect to, channels pulling hardest (`CHANNEL_WEIGHT`), so a line
 *     runs level instead of diagonally across a neighbour. The order from
 *     step 2 and the gaps between boxes are never violated.
 *
 * Boxes with no line at all have nothing to untangle, so they sit out of
 * the sweeps and are parked in a grid after the last rank — otherwise they
 * pad rank 0 and stretch every line that starts there.
 */
function layoutUntangled(
  items: Sized[],
  edges: ReadonlyArray<Link>,
  opts: LayoutMetrics,
  tethers: ReadonlyArray<Link> = [],
  lanes?: Lane[],
): { placed: Placed[]; width: number; height: number } {
  const ids = new Set(items.map((i) => i.id));
  const seen = new Set<string>();
  const internal: Link[] = [];
  for (const e of edges) {
    if (!ids.has(e.source) || !ids.has(e.target) || e.source === e.target) continue;
    const key = `${e.source} ${e.target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    internal.push({ source: e.source, target: e.target });
  }

  const degree = new Map<string, number>();
  for (const e of internal) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  // A tether (a task dependency) sets no rank and orders nothing, but a box
  // it touches is not a box "no line touches": it joins the flow — at rank 0
  // when nothing else places it — instead of being parked after the last rank.
  for (const e of tethers) {
    if (!ids.has(e.source) || !ids.has(e.target) || e.source === e.target) continue;
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  const connected = items.filter((i) => (degree.get(i.id) ?? 0) > 0);
  const isolated = items.filter((i) => (degree.get(i.id) ?? 0) === 0);

  const rank = rankNodes(new Set(connected.map((i) => i.id)), internal);
  const depth = connected.length ? Math.max(...connected.map((i) => rank.get(i.id)!)) + 1 : 0;

  // ── The layered graph, channels included ──────────────────────────────────
  const sizeById = new Map<string, Sized>(connected.map((i) => [i.id, i]));
  const layers: string[][] = Array.from({ length: depth }, () => []);
  for (const item of connected) layers[rank.get(item.id)!]!.push(item.id);
  /** Neighbours one layer up (toward rank 0) and one layer down. */
  const up = new Map<string, string[]>();
  const down = new Map<string, string[]>();
  const link = (upper: string, lower: string) => {
    if (!down.has(upper)) down.set(upper, []);
    if (!up.has(lower)) up.set(lower, []);
    down.get(upper)!.push(lower);
    up.get(lower)!.push(upper);
  };
  const spans = new Set<string>();
  /** The channels each long line was given, rank by rank. */
  const chains: Array<{ upper: string; lower: string; ids: string[] }> = [];
  let channels = 0;
  /**
   * The ways back that skip a rank: source, then the earlier box it returns to.
   * Laid through the ranks like the forward lines, a return ran right to left
   * through the middle of the flow and read as one more line going forward. It
   * is an arc beneath the flow instead, and has no say in the order of a rank.
   */
  const returns: Link[] = [];
  const forwardFirst = [...internal].sort(
    (a, b) => Number(rank.get(a.source)! > rank.get(a.target)!) - Number(rank.get(b.source)! > rank.get(b.target)!),
  );
  for (const e of forwardFirst) {
    let [upper, lower] = [e.source, e.target];
    // A back-edge (cycle remnant) is layered as if it pointed forward.
    const back = rank.get(upper)! > rank.get(lower)!;
    if (back) [upper, lower] = [lower, upper];
    if (rank.get(upper) === rank.get(lower)) continue; // same rank: nothing to order across
    if (back && rank.get(lower)! - rank.get(upper)! > 1) {
      returns.push({ source: e.source, target: e.target });
      continue;
    }
    const key = `${upper} ${lower}`;
    if (spans.has(key)) continue;
    spans.add(key);
    let prev = upper;
    const chain: string[] = [];
    if (rank.get(lower)! - rank.get(upper)! > 1) chains.push({ upper, lower, ids: chain });
    for (let r = rank.get(upper)! + 1; r < rank.get(lower)!; r += 1) {
      const id = `${CHANNEL_PREFIX}${channels++}`;
      chain.push(id);
      // A channel is spaced like a small box: zero wide, one gap tall, so the
      // line it carries has a lane of its own between the real boxes.
      sizeById.set(id, { id, w: 0, h: opts.nodeGap });
      layers[r]!.push(id);
      link(prev, id);
      prev = id;
    }
    link(prev, lower);
  }
  const isChannel = (id: string) => id.startsWith(CHANNEL_PREFIX);

  // ── Order: barycentre sweeps, best of many ────────────────────────────────
  const pos = new Map<string, number>();
  const index = (order: readonly (readonly string[])[]) => {
    order.forEach((layer) => layer.forEach((id, i) => pos.set(id, i)));
  };
  const crossingsOf = (order: readonly (readonly string[])[]): number => {
    index(order);
    let total = 0;
    for (let l = 0; l + 1 < order.length; l += 1) {
      const links: Array<[number, number]> = [];
      for (const id of order[l]!) {
        for (const lower of down.get(id) ?? []) links.push([pos.get(id)!, pos.get(lower)!]);
      }
      total += bilayerCrossings(links, order[l + 1]!.length);
    }
    return total;
  };
  /**
   * Re-order one layer by the mean position of its neighbours in the layer
   * it is being sorted against. A member with no neighbour there has no
   * opinion and keeps its slot; only the members that do are re-dealt.
   */
  const sortByBarycentre = (layer: string[], neighbours: ReadonlyMap<string, string[]>) => {
    const score = new Map<string, number>();
    for (const id of layer) {
      const near = neighbours.get(id) ?? [];
      if (near.length) score.set(id, near.reduce((sum, n) => sum + pos.get(n)!, 0) / near.length);
    }
    const movable = layer.filter((id) => score.has(id)).sort((a, b) => score.get(a)! - score.get(b)!);
    let next = 0;
    for (let i = 0; i < layer.length; i += 1) {
      if (score.has(layer[i]!)) layer[i] = movable[next++]!;
    }
    layer.forEach((id, i) => pos.set(id, i));
  };
  /** Crossings between the lines of two rank-mates when `a` sits above `b`. */
  const pairCrossings = (a: string, b: string): number => {
    let n = 0;
    for (const side of [up, down]) {
      for (const x of side.get(a) ?? []) {
        for (const y of side.get(b) ?? []) if (pos.get(x)! > pos.get(y)!) n += 1;
      }
    }
    return n;
  };
  /** Swap adjacent rank-mates while doing so removes crossings. */
  const transpose = (order: string[][]) => {
    for (const layer of order) {
      let improved = true;
      let guard = 0;
      while (improved && guard++ < layer.length) {
        improved = false;
        for (let i = 0; i + 1 < layer.length; i += 1) {
          const a = layer[i]!;
          const b = layer[i + 1]!;
          if (pairCrossings(b, a) < pairCrossings(a, b)) {
            layer[i] = b;
            layer[i + 1] = a;
            pos.set(b, i);
            pos.set(a, i + 1);
            improved = true;
          }
        }
      }
    }
  };

  let order = layers.map((layer) => [...layer]);
  let best = order.map((layer) => [...layer]);
  let bestCount = crossingsOf(order);
  let stale = 0;
  const sweeps = opts.mode === "untangle" ? UNTANGLE_SWEEPS : 1;
  for (let sweep = 0; sweep < sweeps && bestCount > 0; sweep += 1) {
    index(order);
    if (sweep % 2 === 0) {
      for (let l = 1; l < order.length; l += 1) sortByBarycentre(order[l]!, up);
    } else {
      for (let l = order.length - 2; l >= 0; l -= 1) sortByBarycentre(order[l]!, down);
    }
    if (opts.mode === "untangle") transpose(order);
    const count = crossingsOf(order);
    if (count < bestCount) {
      best = order.map((layer) => [...layer]);
      bestCount = count;
      stale = 0;
    } else if (++stale >= UNTANGLE_PATIENCE) {
      break;
    }
  }
  order = best;

  // ── Coordinates ───────────────────────────────────────────────────────────
  const gap = opts.nodeGap;
  const colHeight = (row: readonly string[]) =>
    row.reduce((sum, id) => sum + sizeById.get(id)!.h, 0) + gap * (row.length - 1);

  const columns = wrapRanks(order, sizeById, opts, true);
  const columnWidths = columns.map((row) => Math.max(...row.map((id) => sizeById.get(id)!.w), 0));
  const columnHeights = columns.map(colHeight);
  const tallest = Math.max(...columnHeights, 0);

  // Start from the flow arrangement — each column centred on the tallest —
  // then let every column slide toward what it connects to.
  const top = new Map<string, number>();
  columns.forEach((row, ci) => {
    let y = (tallest - columnHeights[ci]!) / 2;
    for (const id of row) {
      top.set(id, y);
      y += sizeById.get(id)!.h + gap;
    }
  });
  const centre = (id: string) => top.get(id)! + sizeById.get(id)!.h / 2;
  const weightOf = (id: string) => (isChannel(id) ? CHANNEL_WEIGHT : 1);
  const slide = (row: readonly string[], both: ReadonlyArray<ReadonlyMap<string, string[]>>, fanFirst = false) => {
    // Constraint space: subtract each box's offset down the stack so "no
    // overlap, order kept" reads as plain "non-decreasing".
    const offsets: number[] = [];
    let offset = 0;
    for (const id of row) {
      offsets.push(offset);
      offset += sizeById.get(id)!.h + gap;
    }
    const desired = row.map((id, i) => {
      let sum = 0;
      let weight = 0;
      // A box that fans out (or gathers a fan) sits in the middle of the fan:
      // a parent centred on its three children, not dragged a quarter of the
      // way back toward the one box that feeds it.
      const nearOn = (side: ReadonlyMap<string, string[]>): string[] => side.get(id) ?? [];
      const real = (side: ReadonlyMap<string, string[]>) => nearOn(side).length;
      const sides =
        fanFirst && both.length === 2 && real(both[0]!) !== real(both[1]!)
          ? [real(both[0]!) > real(both[1]!) ? both[0]! : both[1]!]
          : both;
      for (const side of sides) {
        for (const n of nearOn(side)) {
          sum += centre(n) * weightOf(n);
          weight += weightOf(n);
        }
      }
      const want = weight ? sum / weight : centre(id);
      return want - sizeById.get(id)!.h / 2 - offsets[i]!;
    });
    const fitted = isotonic(desired, row.map(weightOf));
    row.forEach((id, i) => top.set(id, fitted[i]! + offsets[i]!));
  };
  for (let round = 0; round < STRAIGHTEN_ROUNDS; round += 1) {
    for (const row of columns) slide(row, [up]);
    for (let ci = columns.length - 1; ci >= 0; ci -= 1) slide(columns[ci]!, [down]);
  }
  for (const row of columns) slide(row, [up, down], true);
  // And back again, so a parent settles on children that have just settled on it.
  for (let ci = columns.length - 1; ci >= 0; ci -= 1) slide(columns[ci]!, [up, down], true);
  // Level what is nearly level: a box a few pixels off the one box it follows
  // (or the one it feeds) puts a slope in a line that wanted to be straight.
  for (const row of columns) {
    row.forEach((id, i) => {
      if (isChannel(id)) return;
      for (const side of [up, down]) {
        const near = side.get(id) ?? [];
        if (near.length !== 1) continue;
        const want = centre(near[0]!) - sizeById.get(id)!.h / 2;
        const delta = want - top.get(id)!;
        if (!delta || Math.abs(delta) > LEVEL_SNAP) continue;
        const above = row[i - 1];
        const below = row[i + 1];
        if (above !== undefined && want < top.get(above)! + sizeById.get(above)!.h + gap) continue;
        if (below !== undefined && want + sizeById.get(id)!.h + gap > top.get(below)!) continue;
        top.set(id, want);
        break;
      }
    });
  }

  // Real boxes only from here: the channels did their job in the ordering
  // and the sliding, and a reader never sees them.
  const real = columns.flat().filter((id) => !isChannel(id));
  const minY = real.length ? Math.min(...real.map((id) => top.get(id)!)) : 0;
  const placed: Placed[] = [];
  // Only lines between real boxes ask for room: a line through a channel runs level.
  const gaps = columnGaps(
    columns.map((row) => row.filter((id) => !isChannel(id))),
    centre,
    internal,
    opts,
  );
  let x = 0;
  /** Where each channel's column starts and ends: its line runs level from one to the other. */
  const channelSpan = new Map<string, { from: number; to: number }>();
  columns.forEach((row, ci) => {
    for (const id of row) {
      if (isChannel(id)) {
        channelSpan.set(id, { from: x, to: x + columnWidths[ci]! });
        continue;
      }
      const size = sizeById.get(id)!;
      placed.push({
        id,
        x: x + (columnWidths[ci]! - size.w) / 2,
        y: top.get(id)! - minY,
        w: size.w,
        h: size.h,
      });
    }
    x += columnWidths[ci]! + gaps[ci]!;
  });
  let height = placed.length ? Math.max(...placed.map((p) => p.y + p.h)) : 0;
  /** How far the flow was moved down to centre it on the parked boxes. */
  let lowered = 0;

  // ── The boxes no line touches, parked after the flow ──────────────────────
  if (isolated.length) {
    const parkedSizes = new Map<string, Sized>(isolated.map((i) => [i.id, i]));
    const parked = wrapRanks([isolated.map((i) => i.id)], parkedSizes, opts);
    const parkedHeights = parked.map(
      (row) => row.reduce((sum, id) => sum + parkedSizes.get(id)!.h, 0) + gap * (row.length - 1),
    );
    const parkedTallest = Math.max(...parkedHeights, 0);
    // Centre the grid on the flow beside it, or the flow on the grid when
    // the grid is the taller of the two.
    const shift = Math.max(0, (parkedTallest - height) / 2);
    if (shift) for (const p of placed) p.y += shift;
    lowered = shift;
    height = Math.max(height, parkedTallest);
    parked.forEach((row, ci) => {
      const width = Math.max(...row.map((id) => parkedSizes.get(id)!.w));
      let y = (height - parkedHeights[ci]!) / 2;
      for (const id of row) {
        const size = parkedSizes.get(id)!;
        placed.push({ id, x: x + (width - size.w) / 2, y, w: size.w, h: size.h });
        y += size.h + gap;
      }
      x += width + opts.rankGap;
    });
  }

  // ── The ways back, as arcs beneath the flow ───────────────────────────────
  // Shortest first and each clear of the boxes it passes under, so a short
  // return nests inside a long one instead of crossing it.
  if (returns.length) {
    const at = new Map(placed.map((p) => [p.id, p]));
    const mid = (id: string) => at.get(id)!.x + at.get(id)!.w / 2;
    const drawn: Array<{ from: number; to: number; y: number; side: "top" | "bottom" }> = [];
    const arcs = returns
      .filter((r) => at.has(r.source) && at.has(r.target))
      .map((r) => ({ ...r, from: Math.min(mid(r.source), mid(r.target)), to: Math.max(mid(r.source), mid(r.target)) }))
      .sort((a, b) => a.to - a.from - (b.to - b.from));
    const firstLane = lanes?.length ?? 0;
    let highest = 0;
    /** Each lane as a thin box where it runs past a rank. */
    const laneBoxes: Placed[] = [];
    for (const [id, span] of channelSpan) {
      const y = centre(id) - minY + lowered;
      laneBoxes.push({ id, x: span.from - 1, y: y - 4, w: Math.max(2, span.to - span.from + 2), h: 8 });
    }
    for (const arc of arcs) {
      const source = at.get(arc.source)!;
      const target = at.get(arc.target)!;
      // Over or under: whichever way has fewer boxes to clear between the two
      // ends, so a return along the top row doesn't drop through every row
      // beneath it. Under when it is even: that is where a reader looks for one.
      // The lanes of the lines that skip a rank count as much as the boxes do:
      // an arc drawn over the top where three of those already run is a braid.
      const inWay = [...placed, ...laneBoxes];
      const between = inWay.filter((p) => p.x < arc.to && p.x + p.w > arc.from && p.id !== arc.source && p.id !== arc.target);
      const above = between.filter((p) => p.y + p.h <= Math.min(source.y, target.y)).length;
      const below = between.filter((p) => p.y >= Math.max(source.y + source.h, target.y + target.h)).length;
      const side: "top" | "bottom" = above < below ? "top" : "bottom";
      let wall = side === "bottom" ? 0 : Infinity;
      for (const p of inWay) {
        if (p.x >= arc.to || p.x + p.w <= arc.from) continue;
        wall = side === "bottom" ? Math.max(wall, p.y + p.h) : Math.min(wall, p.y);
      }
      let y = side === "bottom" ? wall + ARC_DROP : wall - ARC_DROP;
      for (const other of drawn) {
        if (other.side !== side || other.from >= arc.to || other.to <= arc.from) continue;
        y = side === "bottom" ? Math.max(y, other.y + ARC_PITCH) : Math.min(y, other.y - ARC_PITCH);
      }
      drawn.push({ from: arc.from, to: arc.to, y, side });
      if (side === "bottom") height = Math.max(height, y + ARC_PITCH);
      else highest = Math.min(highest, y - ARC_PITCH);
      lanes?.push({
        upper: arc.source,
        lower: arc.target,
        upperAt: { x: source.x, y: source.y },
        points: bracket(mid(arc.source), mid(arc.target), y, Math.abs(y - wall), side === "bottom" ? -1 : 1),
        arc: side,
      });
    }
    // An arc over the top row sits above the origin: everything moves down to make room.
    if (highest < 0) {
      for (const p of placed) p.y -= highest;
      for (const lane of lanes?.slice(firstLane) ?? []) {
        lane.upperAt.y -= highest;
        for (const point of lane.points) point.y -= highest;
      }
      height -= highest;
      lowered -= highest;
    }
  }

  if (lanes) {
    const at = new Map(placed.map((p) => [p.id, p]));
    for (const chain of chains) {
      const upper = at.get(chain.upper);
      if (!upper) continue;
      const points: Lane["points"] = [];
      for (const id of chain.ids) {
        const span = channelSpan.get(id);
        if (!span) continue;
        // Two ranks' channels settle a few pixels apart; a lane that steps by
        // that much reads as a line somebody nearly got straight.
        const settled = centre(id) - minY + lowered;
        const last = points[points.length - 1]?.y;
        const y = last !== undefined && Math.abs(settled - last) <= LANE_SNAP ? last : settled;
        points.push({ x: span.from, y });
        if (span.to > span.from) points.push({ x: span.to, y });
      }
      if (points.length) lanes.push({ upper: chain.upper, lower: chain.lower, upperAt: { x: upper.x, y: upper.y }, points });
    }
  }

  return { placed, width: Math.max(0, x - opts.rankGap), height };
}

/**
 * Tidy a whole template.
 *
 * Nodes are assigned to the innermost container that owns them — a group wins
 * over a zone, because `parentId` is an explicit statement of containment
 * while zone membership is positional. Containers grow to fit; zones keep
 * their origin.
 */
export function autoLayout(template: DiagramTemplate, options: LayoutOptions = {}): DiagramTemplate {
  return besideOutside(template, options.frames, (doc, frames) => layOut(doc, { ...options, frames }), options.containerKinds);
}

function layOut(template: DiagramTemplate, options: LayoutOptions): DiagramTemplate {
  const mode = options.mode ?? template.settings?.arrange ?? "auto";
  // A roadmap's lanes are its dates'.
  if (mode !== "roadmap") {
    const lanes = inLanes(template, options, (doc, frames) => layOut(doc, { ...options, frames }));
    if (lanes) return lanes;
  }
  if (mode === "auto") {
    const { mode: _mode, aspect: _aspect, ...arrange } = options;
    return bestFit(template, arrange);
  }
  if (mode === "directed") {
    const { mode: _mode, aspect: _aspect, ...arrange } = options;
    return directedLayout(template, arrange);
  }
  if (mode === "context-map") {
    const { mode: _mode, aspect: _aspect, ...arrange } = options;
    return contextMapLayout(template, arrange);
  }
  if (mode === "roadmap") {
    // A plan laid out by date is placed by its dates, on an axis refitted to
    // them. What holds no plan work — a card's own canvas, a group of
    // services beside the plan — still tidies as a flow first.
    return roadmapLayout(placeRanked(template, { ...options, mode: "flow" }), {
      containerKinds: options.containerKinds,
      refit: true,
    });
  }
  // "flow" and "untangle" place boxes by rank and say nothing about the lines,
  // and a line drawn straight from box to box between ranks it skips goes
  // through whatever stands in them — the lane "untangle" keeps for it
  // included, since nothing told the line to take it. So the lines are routed
  // as the other modes route theirs: round the boxes, ends spread, words clear.
  return settleLines(facingEndsOf(template, { ...options, mode }), {
    containerKinds: options.containerKinds,
    frames: options.frames,
  });
}

/**
 * Swimlanes are an arrangement of their own, whichever way of arranging is
 * asked for: a lane is as long as its process and lies against the next, which
 * no way of ranking boxes in groups gives. The level in scope set out in its
 * lanes, or null when it has none; of several levels, each with none is left
 * to `other`.
 */
export function inLanes(
  template: DiagramTemplate,
  options: ArrangeOptions,
  other: (template: DiagramTemplate, frames: "root" | { drill: string }) => DiagramTemplate,
): DiagramTemplate | null {
  if (!hasLanes(template)) return null;
  const containerKinds = options.containerKinds ?? CONTAINER_KINDS;
  const levels = levelsIn(template, options.frames, containerKinds);
  if (!levels.some((level) => lanesOnLevel(template, level, containerKinds))) return null;
  return levels.reduce((doc, level) => {
    const frames = level === null ? ("root" as const) : { drill: level };
    if (!lanesOnLevel(doc, level, containerKinds)) return other(doc, frames);
    return laneLayout(doc, {
      direction: options.direction,
      spacing: options.spacing,
      rankGap: options.rankGap,
      nodeGap: options.nodeGap,
      containerKinds,
      fitText: options.fitText,
      frames,
      ...(options.draft ? { draft: true } : {}),
    });
  }, template);
}

/** A ranked arrangement with its lines given sides and lanes, ready to be settled. */
function facingEndsOf(template: DiagramTemplate, options: LayoutOptions & { mode: "flow" | "untangle" }): DiagramTemplate {
  const lanes: Lane[] = [];
  // The words get their room first, as in the other modes: a rank is spaced by
  // the boxes as they will be drawn. (A roadmap's widths are its dates, so not there.)
  const sized = roomForWords(template, { containerKinds: options.containerKinds, frames: options.frames, fitText: options.fitText });
  return facingEnds(template, placeRanked(sized, options, lanes), lanes);
}

/** A box this close to level with its one neighbour is set level with it. */
const LEVEL_SNAP = 14;
/**
 * A bracket under the flow: down, round a corner, dead straight along, round a
 * corner, and up. Two points would let the curve sag between them into a
 * hammock three times as deep; so each corner is three — one half way round
 * the turn and two past it that hold the run straight (a curve passes a point
 * at the angle half way between its neighbours).
 */
function bracket(from: number, to: number, y: number, drop: number, inward: 1 | -1): Lane["points"] {
  const way = Math.sign(to - from) || 1;
  const reach = Math.abs(to - from);
  const radius = Math.min(ARC_CORNER, drop * 0.8, reach / 4);
  const settle = radius + ARC_HOLD;
  if (reach < 2 * (settle + ARC_HOLD * 3) + 16) return [{ x: (from + to) / 2, y }];
  const turn = radius * 0.293;
  return [
    { x: from + way * turn, y: y + inward * turn },
    { x: from + way * settle, y },
    { x: from + way * (settle + ARC_HOLD * 3), y },
    { x: to - way * (settle + ARC_HOLD * 3), y },
    { x: to - way * settle, y },
    { x: to - way * turn, y: y + inward * turn },
  ];
}
const ARC_CORNER = 40;
const ARC_HOLD = 6;
/** How far under the boxes it passes a way back runs, and how far apart two of them. */
const ARC_DROP = 48;
const ARC_PITCH = 28;
/** A step this small between one rank's lane and the next is taken out. */
const LANE_SNAP = 8;
/** How far apart two lines sharing a lane run. */
const LANE_PITCH = 14;

/**
 * Ranks run left to right, so a line between two of them leaves by the side
 * facing the next rank and arrives by the side facing the last. Left to float,
 * an end takes whichever side faces the other box, and a box up and to the
 * right is as much "up" as "right": the line left by the top and hooked into
 * the bottom. A side a person pinned is theirs; one the last arrangement chose
 * is this arrangement's to choose again.
 */
function facingEnds(before: DiagramTemplate, placed: DiagramTemplate, lanes: readonly Lane[] = []): DiagramTemplate {
  const byId = new Map(placed.nodes.map((n) => [n.id, n]));
  const moved = new Set(
    placed.nodes.filter((n) => {
      const was = before.nodes.find((o) => o.id === n.id);
      return !was || was.x !== n.x || was.y !== n.y;
    }).map((n) => n.id),
  );
  const span = (id: string): { left: number; right: number; top: number } | null => {
    let node = byId.get(id);
    if (!node) return null;
    let x = node.x;
    let y = node.y;
    const w = node.w;
    const guard = new Set<string>();
    while (node.parentId && !guard.has(node.parentId) && byId.has(node.parentId)) {
      guard.add(node.parentId);
      node = byId.get(node.parentId)!;
      x += node.x;
      y += node.y;
    }
    return { left: x, right: x + w, top: y };
  };
  const laneOf = new Map(lanes.filter((lane) => !lane.arc).map((lane) => [`${lane.upper}\u0000${lane.lower}`, lane]));
  const arcOf = new Map(lanes.filter((lane) => lane.arc).map((lane) => [`${lane.upper}\u0000${lane.lower}`, lane]));
  /** How many lines have taken each lane: the second runs beside the first. */
  const taken = new Map<string, number>();
  /**
   * The lane kept for a line that skips ranks, on the canvas: the points move
   * with the box they were measured from. A second line between the same two
   * boxes (the way back of a two-way pair) runs a step beside the first.
   */
  const lanePoints = (source: string, target: string): Array<[number, number]> | undefined => {
    const forward = laneOf.get(`${source}\u0000${target}`);
    const lane = forward ?? laneOf.get(`${target}\u0000${source}`);
    if (!lane) return undefined;
    const upper = span(lane.upper);
    if (!upper) return undefined;
    const key = `${lane.upper}\u0000${lane.lower}`;
    const nth = taken.get(key) ?? 0;
    taken.set(key, nth + 1);
    const dx = upper.left - lane.upperAt.x;
    const dy = upper.top - lane.upperAt.y + nth * LANE_PITCH;
    const points = lane.points.map((p): [number, number] => [Math.round(p.x + dx), Math.round(p.y + dy)]);
    return forward ? points : points.reverse();
  };
  /** Room for a line to leave one side and turn into the other. */
  const CLEAR = 24;
  return {
    ...placed,
    edges: placed.edges.map((e) => {
      if ((e.start && !e.start.auto) || (e.end && !e.end.auto)) return e;
      const { start: _start, end: _end, ...bare } = e;
      const free = e.start || e.end ? bare : e;
      // A line this arrangement moved neither end of keeps its sides, like its route.
      if (!moved.has(e.source) && !moved.has(e.target)) return e;
      // A line from a table row leaves from the row.
      if (e.startField || e.endField) return free;
      const s = span(e.source);
      const t = span(e.target);
      if (!s || !t) return free;
      // A way back goes under the flow: out by the bottom, in by the bottom.
      const arc = arcOf.get(`${e.source}\u0000${e.target}`);
      const from = arc ? span(arc.upper) : null;
      if (arc && from) {
        const dx = from.left - arc.upperAt.x;
        const dy = from.top - arc.upperAt.y;
        return {
          ...free,
          points: arc.points.map((p): [number, number] => [Math.round(p.x + dx), Math.round(p.y + dy)]),
          start: { side: arc.arc!, auto: true },
          end: { side: arc.arc!, auto: true },
        };
      }
      const points = lanePoints(e.source, e.target);
      const through = points ? { points } : {};
      if (t.left >= s.right + CLEAR) return { ...free, ...through, start: { side: "right", auto: true }, end: { side: "left", auto: true } };
      if (s.left >= t.right + CLEAR) return { ...free, ...through, start: { side: "left", auto: true }, end: { side: "right", auto: true } };
      return free;
    }),
  };
}

/**
 * How much cheaper another arrangement has to measure before Best fit takes it
 * over its own: 0.6 asks for 40% cheaper. Its own families (a tree, a ring, a
 * grid, ranks either way) are chosen for the kind of document; the two below
 * are other ways of ranking the same boxes, and a small difference between
 * two ranked pictures is the linter's noise, not a better picture.
 */
const CLEARLY_BETTER = 0.6;
/** The same for rows of groups, which readers choose over what the linter calls as good. */
const PLAINLY_BETTER_ROWS = 0.9;
/** A picture with this little against it is as good as any: readers would sooner have it than rows. */
const NOTHING_AGAINST = 20;
/**
 * Past this many boxes and lines the comparison isn't made: each is a full
 * arrangement, and Directed flow's is several. At 100 a Tidy that took a third
 * of a second takes about one; the large documents, where it would take three,
 * are the ones no way of ranking has yet drawn well enough to be worth it.
 */
const COMPARE_PAST = 100;
/**
 * Fitted to a window at less than this, a picture's names are hard to read, and
 * how compact it is starts to count between pictures that measure alike.
 */
const HARD_TO_READ = 0.6;
/** How much larger another picture has to come out to be the more compact one. */
const MORE_COMPACT = 1.2;
/** At less than this nobody reads it at all: worth the wait to compare, on a document of up to `COMPARE_ANYWAY`. */
const UNREADABLE = 0.3;
const COMPARE_ANYWAY = 250;

/**
 * Best fit: the auto-placer's own choice, unless ranking the document as a
 * directed flow or untangling it measures clearly better. Those two win where
 * lines are many — a hub with a dozen spokes, a graph with shortcuts, services
 * calling each other across groups — and lose, by the same measure, on trees,
 * rings and the simple flows, which is why they are compared and not preferred.
 * A document that asks for an algorithm, a direction or a shape gets what it
 * asked for.
 */
export function bestFit(template: DiagramTemplate, options: ArrangeOptions = {}): DiagramTemplate {
  if (standsAside(template)) return besideOutside(template, options.frames, (doc, frames) => bestFit(doc, { ...options, frames }), options.containerKinds);
  const lanes = inLanes(template, options, (doc, frames) => bestFit(doc, { ...options, frames }));
  if (lanes) return lanes;
  const asked = { ...template.settings?.layout, ...options };
  const chose = (value: unknown, neutral: string) => value !== undefined && value !== neutral;
  // An IDEF0 diagram has an arrangement of its own, which its standard gives:
  // see function-model.ts. A document that asks for another family gets that.
  if (!chose(asked.algorithm, "auto") && hasFunctionModel(template, options.frames, options.containerKinds)) {
    return arrangeFunctionModels(template, options, (doc, frames) => bestFit(doc, { ...options, frames }));
  }
  // So has a use case diagram, by custom: see use-case-layout.ts.
  if (!chose(asked.algorithm, "auto") && !chose(asked.direction, "auto") && hasUseCases(template, options.frames, options.containerKinds)) {
    return arrangeUseCases(template, options, (doc, frames) => bestFit(doc, { ...options, frames }));
  }
  // A process is a directed flow, and which way it reads is settled by what
  // kind of chart it is: a flow chart down the page, a process model across
  // it. Nothing is compared: the conventions are what a reader expects. A
  // document that asks for a family of layout gets that instead.
  const reads = processReads(template);
  if (reads && !chose(asked.algorithm, "auto") && !chose(asked.shape, "any")) {
    const flow = directedLayout(template, {
      ...options,
      method: "reading",
      ...(chose(asked.direction, "auto") || reads === "auto" ? {} : { direction: reads }),
    });
    return { ...flow, ...(template.settings ? { settings: template.settings } : {}) };
  }
  if (chose(asked.algorithm, "auto") || chose(asked.direction, "auto") || chose(asked.shape, "any") || chose((asked as { inner?: string }).inner, "auto") || template.edges.length < 3) {
    return autoPlace(template, options);
  }
  // Three pictures to compare, so each is a draft, and the one kept is finished.
  const drafts = options.draft === true || draftsWorthIt(template);
  const drafting = drafts ? { ...options, draft: true } : options;
  const own = autoPlace(template, drafting);
  const lintOptions = { containerKinds: options.containerKinds, frames: options.frames ?? ("root" as const) };
  const measured = (template: DiagramTemplate) => {
    const { cost, metrics } = lintLayout(template, lintOptions);
    return { template, cost, zoom: metrics.zoom };
  };
  // Whichever drew it, the document still says Best fit: the next Tidy compares again.
  const finished = (best: DiagramTemplate) => {
    const kept = best === own ? own : { ...best, ...(template.settings ? { settings: template.settings } : {}) };
    return options.draft || !drafts ? kept : finishLines(kept, options);
  };
  // Past this size rows are all it could be measured against, and measuring it is slow: only where there are any.
  const rowsOnly = template.nodes.length + template.edges.length > COMPARE_ANYWAY;
  const found = rowsOnly ? tiersLayout(own, drafting) : null;
  if (rowsOnly && !found) return finished(own);
  const mine = measured(own);
  // A system of groups reads best in rows of them (see tiers.ts), which are found
  // by trying and not by ranking: where there are any, that is what the
  // auto-placer's own picture is measured against, and nothing else.
  const rows = mine.cost < NOTHING_AGAINST ? null : (found ?? tiersLayout(own, drafting));
  if (rows) return finished(measured(rows).cost < mine.cost * PLAINLY_BETTER_ROWS ? rows : own);
  if (rowsOnly) return finished(own);
  const large = template.nodes.length + template.edges.length > COMPARE_PAST;
  const others: Array<() => DiagramTemplate> = [
    () => directedLayout(template, drafting),
    // On a large document untangling is never the picture, and costs as much as the rest.
    ...(large
      ? []
      : [
          () =>
            settleLines(
              facingEndsOf(template, { ...options, mode: "untangle" }),
              { containerKinds: options.containerKinds, frames: options.frames, ...(drafts ? { draft: true } : {}) },
            ),
        ]),
  ];
  const compared = large && mine.zoom >= UNREADABLE ? [] : others.map((arrange) => measured(arrange()));
  const better = compared.filter((c) => c.cost < mine.cost * CLEARLY_BETTER).sort((a, b) => a.cost - b.cost)[0];
  // None is plainly better, and this one is hard to read: as good a picture that reads larger will do.
  const larger =
    mine.zoom < HARD_TO_READ
      ? compared.filter((c) => c.cost <= mine.cost && c.zoom >= mine.zoom * MORE_COMPACT).sort((a, b) => b.zoom - a.zoom)[0]
      : undefined;
  return finished((better ?? larger ?? mine).template);
}

/** The "flow" and "untangle" arrangements: boxes placed by rank, lines left as drawn. */
function placeRanked(
  template: DiagramTemplate,
  options: LayoutOptions & { mode: "flow" | "untangle" },
  lanes?: Lane[],
): DiagramTemplate {
  const mode = options.mode;
  const opts: LayoutMetrics = { ...DEFAULTS, ...options, mode };
  const zones = template.zones ?? [];
  // A card's children live in their own drilled canvas, so a tidy arranges
  // one FRAME — by default the visible one, never a level you can't see.
  const containerKindSet = new Set(options.containerKinds ?? CONTAINER_KINDS);
  const cardParents = cardParentIdsOf(template, options.containerKinds);
  const frameOf = frameResolver(template, cardParents);
  const frames = options.frames ?? "root";
  const inScope = (frame: string | null) =>
    frames === "all" ? true : frames === "root" ? frame === null : frame === frames.drill;
  const rootInScope = inScope(null);
  const containerIds = new Set(
    template.nodes
      .filter(
        (n) =>
          template.nodes.some((c) => c.parentId === n.id) &&
          // A card is never resized: its contents render on another level.
          !cardParents.has(n.id) &&
          inScope(frameOf(n.id)),
      )
      .map((n) => n.id),
  );

  // Bucket every node by the container that positions it.
  //   "group:<id>" → laid out in that group's local space
  //   "zone:<id>"  → laid out in absolute space, inside the zone box
  //   "root"       → laid out in absolute space
  const bucketOf = (node: DiagramNode): string => {
    if (node.parentId) return `group:${node.parentId}`;
    if (node.zoneId && zones.some((z) => z.id === node.zoneId)) return `zone:${node.zoneId}`;
    return "root";
  };

  const buckets = new Map<string, DiagramNode[]>();
  for (const node of template.nodes) {
    // A container is positioned by *its* bucket, and its children are laid out
    // inside it — so a group appears in its parent's bucket, not its own.
    const key = bucketOf(node);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(node);
  }

  // A lock says "the editor refuses to drag or resize it". A tidy is the
  // editor moving things, so it has to honour that: a pinned node keeps its
  // position and its size, and the rest of the diagram is arranged around
  // whatever space is left. It is still an obstacle the ranking doesn't know
  // about, which is the price of pinning something inside a flow.
  const locked = new Set(template.nodes.filter((n) => n.locked).map((n) => n.id));

  // Provider ALTERNATES — the same box in two topologies — are authored on
  // top of each other so switching provider swaps them in place. Ranking them
  // as separate members would deal them separate slots, leaving a permanent
  // gap for whichever is hidden and making the database jump when the
  // scenario changes. One of each set takes part in the layout; the others
  // follow it. See `variantGroups` for what counts as an alternate.
  const variantOf = variantGroups(template);

  const positions = new Map<string, { x: number; y: number }>();
  const sizes = new Map<string, { w: number; h: number }>();
  /** What a container should STORE, which for a chip is not what it is spaced by. */
  const fitted = new Map<string, { w: number; h: number }>();
  /**
   * Containers drawn as a chip. Such a group is SPACED as a chip — its
   * rank-mates must not leave a hole the size of the frame it is not
   * drawing — while its STORED size still has to hold what it is hiding,
   * or expanding it would spill its children outside their own frame.
   * Two different sizes, so they are kept in two different maps.
   */
  const chipped = new Set(
    template.nodes.filter((n) => n.collapsed && containerKindSet.has(n.kind as string)).map((n) => n.id),
  );
  for (const n of template.nodes) {
    // A task's assignee tabs hang below its box, so it is SPACED by box and
    // tabs together — or the card under it would sit on the tabs. Only
    // containers ever store their spacing size, so the task's own stays put.
    // What a box takes along (carried.ts) is round it on every side.
    const carried = carriedBy(n);
    const h = n.h + hangBelow(n) + (carried?.top ?? 0);
    sizes.set(n.id, chipped.has(n.id) ? { ...COLLAPSED_SIZE } : { w: n.w + (carried ? carried.left + carried.right : 0), h });
  }

  // What the ranking follows. A dependency is a task graph's LONG-range link
  // — hidden until hovered, precisely because it joins work far apart — so
  // letting it pull its ends into adjacent ranks would undo the point of
  // drawing it that way. Prerequisites (ordinary lines) set the flow; a
  // dependency only TETHERS its ends, so a task linked by nothing else still
  // joins the flow rather than being parked after it.
  const rankEdges = template.edges.filter((e) => e.relation !== DEPENDENCY_RELATION);
  const tethers = template.edges.filter((e) => e.relation === DEPENDENCY_RELATION);

  /**
   * The lines as one container's members see them: a line to a box inside a
   * group is, one level up, a line to the group. Without this the groups of a
   * canvas had no lines between them at all — every line ran between boxes
   * inside them — so they were parked in a grid like boxes nothing touches,
   * and a flow through three tiers came out as three tiers in a stack.
   */
  const parentOf = new Map(template.nodes.map((n) => [n.id, n.parentId ?? null]));
  const lifted = (members: readonly DiagramNode[], links: readonly Link[]): Link[] => {
    const here = new Set(members.map((n) => n.id));
    const memberFor = (id: string): string | null => {
      const guard = new Set<string>();
      for (let at: string | null = id; at && !guard.has(at); at = parentOf.get(at) ?? null) {
        if (here.has(at)) return at;
        guard.add(at);
      }
      return null;
    };
    const out: Link[] = [];
    for (const e of links) {
      const source = memberFor(e.source);
      const target = memberFor(e.target);
      if (source && target && source !== target) out.push({ source, target });
    }
    return out;
  };

  /** The members one layout pass should actually rank, in document order. */
  const rankable = (members: DiagramNode[]): DiagramNode[] =>
    members.filter((n) => !locked.has(n.id) && (variantOf.get(n.id) ?? n.id) === n.id);

  // Groups innermost-first, so a nested group has its final size before the
  // group containing it is laid out.
  const groupDepth = (id: string): number => {
    let d = 0;
    let cursor = template.nodes.find((n) => n.id === id);
    const guard = new Set<string>();
    while (cursor?.parentId && !guard.has(cursor.parentId)) {
      guard.add(cursor.parentId);
      d++;
      cursor = template.nodes.find((n) => n.id === cursor!.parentId);
    }
    return d;
  };

  /** A group's members sit in its own drilled canvas when it IS a card. */
  const frameOfGroup = (gid: string) => (cardParents.has(gid) ? gid : frameOf(gid));

  const groupKeys = [...buckets.keys()]
    .filter((k) => k.startsWith("group:") && inScope(frameOfGroup(k.slice(6))))
    .sort((a, b) => groupDepth(b.slice(6)) - groupDepth(a.slice(6)));

  for (const key of groupKeys) {
    const members = rankable(buckets.get(key)!);
    const result = layoutGroup(
      members.map((n) => ({ id: n.id, ...sizes.get(n.id)! })),
      lifted(members, rankEdges),
      opts,
      lifted(members, tethers),
      lanes,
    );
    for (const p of result.placed) {
      // Group children are positioned relative to the group's own top-left.
      positions.set(p.id, { x: opts.padding + p.x, y: opts.headerGap + p.y });
    }
    // Grow the group so its contents fit — but never a card: its drill
    // contents render on their own level, so its rank-mates must keep
    // spacing against the card's REAL footprint.
    const groupId = key.slice(6);
    if (!cardParents.has(groupId)) {
      const fit = {
        w: Math.max(160, result.width + opts.padding * 2),
        h: Math.max(120, result.height + opts.headerGap + opts.padding),
      };
      fitted.set(groupId, fit);
      // A chip keeps its chip footprint for spacing; everything else is
      // spaced by the box it actually draws.
      if (!chipped.has(groupId)) sizes.set(groupId, fit);
    }
  }

  // Zones: lay members out inside the zone box, growing the zone if needed.
  // Zones and the root flow belong to the visible canvas, so a drill-scoped
  // tidy leaves both exactly as they were.
  const grownZones = zones.map((zone) => {
    const members = rootInScope ? rankable(buckets.get(`zone:${zone.id}`) ?? []) : [];
    if (!members.length) return zone;
    const result = layoutGroup(
      members.map((n) => ({ id: n.id, ...sizes.get(n.id)! })),
      lifted(members, rankEdges),
      opts,
      lifted(members, tethers),
      lanes,
    );
    for (const p of result.placed) {
      positions.set(p.id, {
        x: zone.x + opts.padding + p.x,
        y: zone.y + opts.headerGap + p.y,
      });
    }
    const needW = result.width + opts.padding * 2;
    const needH = result.height + opts.headerGap + opts.padding;
    // A non-rectangular zone loses usable area at its edges, so give the
    // contents extra room rather than letting them spill outside the outline.
    const slack = zone.shape === "rect" || zone.shape === "rounded" ? 1 : 1.35;
    return {
      ...zone,
      w: Math.max(zone.w, needW * slack),
      h: Math.max(zone.h, needH * slack),
    };
  });

  // Root: everything not in a group or zone, placed clear of the zones.
  const rootMembers = rootInScope ? rankable(buckets.get("root") ?? []) : [];
  if (rootMembers.length) {
    const result = layoutGroup(
      rootMembers.map((n) => ({ id: n.id, ...sizes.get(n.id)! })),
      lifted(rootMembers, rankEdges),
      opts,
      lifted(rootMembers, tethers),
      lanes,
    );
    // Drop the root flow below the zones so the two don't overlap.
    const zoneBottom = grownZones.length
      ? Math.max(...grownZones.map((z) => z.y + z.h)) + opts.rankGap
      : 0;
    const zoneLeft = grownZones.length ? Math.min(...grownZones.map((z) => z.x)) : 0;
    for (const p of result.placed) {
      positions.set(p.id, { x: zoneLeft + p.x, y: zoneBottom + p.y });
    }
  }

  const nodes = template.nodes.map((node) => {
    // An alternate lands wherever its representative landed, which is what
    // keeps the three managed databases one box that changes name.
    const lead = variantOf.get(node.id) ?? node.id;
    const position = locked.has(node.id) ? undefined : positions.get(lead);
    const size = sizes.get(node.id)!;
    const carried = carriedBy(node);
    return {
      ...node,
      ...(position ? { x: position.x + (carried?.left ?? 0), y: position.y + (carried?.top ?? 0) } : {}),
      // Only containers were resized; leaves keep their authored size. A
      // locked container is not resized either — the lock covers both.
      ...(containerIds.has(node.id) && !locked.has(node.id)
        ? (fitted.get(node.id) ?? size)
        : {}),
    };
  });

  // A tidy re-ranks everything, so hand-placed edge waypoints are stale by
  // definition — clear them rather than leave routes bending toward where the
  // nodes used to be. Pinned anchors survive: which side an edge attaches to
  // is intent, not a position.
  const edges = template.edges.some((e) => e.points)
    ? template.edges.map((e) => {
        if (!e.points) return e;
        // A route is only stale if this tidy actually re-ranked one of its
        // ends: waypoints in a frame nobody touched still describe reality.
        if (!inScope(frameOf(e.source)) && !inScope(frameOf(e.target))) return e;
        const { points: _stale, ...rest } = e;
        return rest;
      })
    : template.edges;

  return {
    ...template,
    nodes,
    edges,
    ...(grownZones.length ? { zones: grownZones } : {}),
  };
}

/**
 * Give positions to just the named nodes, moving NOTHING that already has one.
 *
 * The counterpart to `autoLayout` for incremental arrivals — a merged content
 * edit, a presentation record lost to reparenting. A full re-layout would
 * rearrange the exact hand-made arrangement the caller is trying to preserve,
 * so this stacks each newcomer below the occupied area of its own container
 * (group, zone, or the root canvas) and only ever GROWS containers to fit —
 * growth is additive; existing nodes stay where they are.
 *
 * Deepest containers first, like `autoLayout`: a pending group has its final
 * grown size before the group itself is placed.
 */
export function placeUnpositioned(
  template: DiagramTemplate,
  ids: readonly string[],
  options: LayoutOptions = {},
): DiagramTemplate {
  const opts = { ...DEFAULTS, ...options };
  const wanted = new Set(ids);
  if (!wanted.size || !template.nodes.some((n) => wanted.has(n.id))) return template;

  const nodes = template.nodes.map((n) => ({ ...n }));
  const nById = new Map(nodes.map((n) => [n.id, n]));
  const zones = (template.zones ?? []).map((z) => ({ ...z }));
  const zById = new Map(zones.map((z) => [z.id, z]));
  // One standing outside its parent is placed by its level, not here.
  const pending = new Set([...wanted].filter((id) => nById.has(id) && !nById.get(id)!.outside && !nById.get(id)!.attached && !nById.get(id)!.at));

  const depthOf = (n: DiagramNode): number => {
    let d = 0;
    let cursor: DiagramNode | undefined = n;
    const guard = new Set<string>([n.id]);
    while (cursor?.parentId && !guard.has(cursor.parentId)) {
      guard.add(cursor.parentId);
      d++;
      cursor = nById.get(cursor.parentId);
    }
    return d;
  };

  // Ensure every ancestor is big enough to contain the child, and the zone big
  // enough to contain the topmost node. Only w/h ever change. The walk stops
  // at a card parent: its children live in its own drilled canvas, so the
  // card's rendered size owes them nothing.
  const containerSet = new Set(options.containerKinds ?? CONTAINER_KINDS);
  const growAround = (id: string) => {
    let child = nById.get(id);
    while (child?.parentId) {
      const parent = nById.get(child.parentId);
      if (!parent || !containerSet.has(parent.kind as string)) break;
      parent.w = Math.max(parent.w, child.x + child.w + opts.padding);
      parent.h = Math.max(parent.h, child.y + child.h + opts.padding);
      child = parent;
    }
    // Zone growth only makes sense in root space — a walk that stopped at a
    // card parent left `child` holding drill-space coordinates.
    const zone = child?.zoneId ? zById.get(child.zoneId) : undefined;
    if (zone && child && !child.parentId) {
      zone.w = Math.max(zone.w, child.x + child.w + opts.padding - zone.x);
      zone.h = Math.max(zone.h, child.y + child.h + opts.padding - zone.y);
    }
  };

  const bucketOf = (n: DiagramNode): string => {
    if (n.parentId && nById.has(n.parentId)) return `group:${n.parentId}`;
    if (n.zoneId && zById.has(n.zoneId)) return `zone:${n.zoneId}`;
    return "root";
  };

  // Deepest first, insertion order preserved by the Map.
  const arrivals = nodes.filter((n) => pending.has(n.id)).sort((a, b) => depthOf(b) - depthOf(a));
  const buckets = new Map<string, DiagramNode[]>();
  for (const n of arrivals) {
    const key = bucketOf(n);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key)!.push(n);
  }

  const bottomOf = (list: DiagramNode[], fallback: number) =>
    list.length ? Math.max(...list.map((s) => s.y + s.h)) + opts.nodeGap : fallback;

  for (const [key, members] of buckets) {
    if (key.startsWith("group:")) {
      const gid = key.slice(6);
      // Positioned siblings, in the group's parent-relative space.
      const siblings = nodes.filter((n) => n.parentId === gid && !n.outside && !pending.has(n.id));
      const lane = nById.get(gid);
      if (isLane(lane) && !members.some(isLane)) {
        // A step nothing leads to goes at the end of its lane, on the lane's own line.
        const down = laneRuns(lane!) === "down";
        let along = Math.max(LANE_BAND + opts.padding, ...siblings.map((s) => (down ? s.y + s.h : s.x + s.w) + opts.nodeGap));
        for (const m of members) {
          m.x = down ? Math.round((lane!.w - m.w) / 2) : along;
          m.y = down ? along : Math.round((lane!.h - m.h) / 2);
          along += (down ? m.h : m.w) + opts.nodeGap;
          pending.delete(m.id);
        }
        continue;
      }
      let y = bottomOf(siblings, opts.headerGap);
      for (const m of members) {
        m.x = opts.padding;
        m.y = y;
        y += m.h + opts.nodeGap;
        pending.delete(m.id);
        // A lane's place is worked out with the others in its pool, below.
        if (!isLane(m)) growAround(m.id);
      }
    } else if (key.startsWith("zone:")) {
      const zone = zById.get(key.slice(5))!;
      const siblings = nodes.filter((n) => !n.parentId && n.zoneId === zone.id && !pending.has(n.id));
      let y = bottomOf(siblings, zone.y + opts.headerGap);
      for (const m of members) {
        m.x = zone.x + opts.padding;
        m.y = y;
        y += m.h + opts.nodeGap;
        pending.delete(m.id);
        growAround(m.id);
      }
    } else {
      // Root: below everything already on the canvas.
      const placedRoots = nodes.filter((n) => !n.parentId && !pending.has(n.id));
      const bottoms = [...placedRoots.map((n) => n.y + n.h), ...zones.map((z) => z.y + z.h)];
      const lefts = [...placedRoots.map((n) => n.x), ...zones.map((z) => z.x)];
      let y = bottoms.length ? Math.max(...bottoms) + opts.rankGap : 0;
      const x = lefts.length ? Math.min(...lefts) : 0;
      for (const m of members) {
        m.x = x;
        m.y = y;
        y += m.h + opts.nodeGap;
        pending.delete(m.id);
        growAround(m.id);
      }
    }
  }

  const doc = reattach({ ...template, nodes, ...(zones.length ? { zones } : {}) });
  // A new lane goes after the others in its pool, and a new step leaves the lanes round it even.
  const laned = arrivals.filter((n) => isLane(n) || isLane(nById.get(n.parentId ?? "")));
  return laned.length ? fitLanes(doc, { containerKinds: options.containerKinds, frames: "all", last: laned.filter(isLane).map((n) => n.id), touching: new Set(laned.map((n) => n.id)) }) : doc;
}

/**
 * Does this template look like it needs tidying?
 *
 * Used to offer layout on freshly generated documents without imposing it on a
 * hand-arranged one. True when any two nodes in the same container overlap —
 * the failure mode LLM output actually has.
 */
export function hasOverlaps(
  template: DiagramTemplate,
  opts: { containerKinds?: readonly string[] } = {},
): boolean {
  const zones = template.zones ?? [];
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const containerSet = new Set(opts.containerKinds ?? CONTAINER_KINDS);
  const cardParents = cardParentIdsOf(template, opts.containerKinds);
  const frameOf = frameResolver(template, cardParents);
  /**
   * Position within the node's OWN frame — the walk stops at a card, whose
   * position belongs to the frame outside. Mixing the two would compare a
   * drilled canvas's local coordinates against the root canvas's.
   */
  const abs = (n: DiagramNode) => {
    let x = n.x;
    let y = n.y;
    let parent = n.parentId && !cardParents.has(n.parentId) ? byId.get(n.parentId) : undefined;
    const guard = new Set<string>([n.id]);
    while (parent && !guard.has(parent.id)) {
      guard.add(parent.id);
      x += parent.x;
      y += parent.y;
      parent =
        parent.parentId && !cardParents.has(parent.parentId)
          ? byId.get(parent.parentId)
          : undefined;
    }
    return { x, y };
  };

  // Only nodes visible *at the same time* can look like a mess. Provider
  // alternatives are routinely stacked on one spot on purpose — an Azure SQL
  // and an RDS occupying the same coordinates is the intended way to express
  // "this slot, per provider", not something to tidy apart.
  const visible = visibleElements(template).nodes;

  // Open containers legitimately overlap their own children, so skip them —
  // but a CARD parent's children render elsewhere entirely, making the card
  // an ordinary box whose overlaps are as real as any leaf's.
  const leaves = template.nodes.filter(
    (n) =>
      visible.has(n.id) &&
      (!template.nodes.some((c) => c.parentId === n.id) || !containerSet.has(n.kind as string)) &&
      n.kind !== "text" &&
      !n.attached &&
      !n.at,
  );

  // Compare only boxes that share a frame: a drilled canvas is its own
  // picture, and a model that piled one at the origin needs tidying just as
  // much as a messy root — but the two never overlap each other.
  const byFrame = new Map<string, Array<{ x: number; y: number; w: number; h: number }>>();
  for (const n of leaves) {
    const key = frameOf(n.id) ?? "";
    if (!byFrame.has(key)) byFrame.set(key, []);
    byFrame.get(key)!.push({ ...abs(n), w: n.w, h: n.h });
  }

  for (const boxes of byFrame.values()) {
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) return true;
      }
    }
  }

  // A node sitting outside the zone it claims also counts as needing a tidy.
  for (const node of template.nodes) {
    if (!node.zoneId || node.parentId) continue;
    const zone = zones.find((z) => z.id === node.zoneId);
    if (zone && !pointInZone(zone, node.x + node.w / 2, node.y + node.h / 2)) return true;
  }
  return false;
}
