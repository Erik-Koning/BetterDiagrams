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
import { acyclicOrder, separateBoxes } from "./autoplace";
import { drawnBox, roomForWords } from "./arrange";
import { MIN_ACROSS, POOL_HEAD, POOL_INSET, fitLanes, isLane, levelsIn, poolHeld, poolRuns, poolsOn } from "./lane-fit";
import { cardParentIdsOf, frameResolver } from "./layout-frames";
import { buildScene, lintLayout, type LayoutReport, type LayoutRuleId } from "./layout-lint";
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
  /** Which canvases' lanes to set out: the visible one, every one, or the inside of one box. Default the visible one. */
  frames?: "root" | "all" | { drill: string };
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
/** A level inside a box starts a little in from its corner, as the other arrangements have it. */
const LEVEL_ORIGIN = { x: 32, y: 56 };
/** Two steps this near level are level, for choosing which point of a diamond a branch leaves by. */
const LEVEL = 4;

/** Whether a document is drawn in lanes, on any of its levels. */
export function hasLanes(template: DiagramTemplate): boolean {
  return template.nodes.some(isLane);
}

/** Whether one level is drawn in lanes: the canvas, or the inside of a box. */
export function lanesOnLevel(template: DiagramTemplate, level: string | null, containerKinds: readonly string[] = CONTAINER_KINDS): boolean {
  if (!hasLanes(template)) return false;
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const frameOf = frameResolver(template, cardParentIdsOf(template, containerKinds));
  return template.nodes.some((n) => isLane(n) && frameOf(n.id) === level && ((n.parentId ?? null) === level || containerKinds.includes(byId.get(n.parentId!)?.kind as string)));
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
 *
 * What is locked stays where it is. A pool with one locked step is set out and
 * moved to where that step was; one that can't be is left alone, and the others
 * keep clear of it.
 */
export function laneLayout(template: DiagramTemplate, options: LaneOptions = {}): DiagramTemplate {
  if (!hasLanes(template)) return template;
  const containerKinds = options.containerKinds ?? CONTAINER_KINDS;
  return levelsIn(template, options.frames, containerKinds).reduce((doc, level) => (lanesOnLevel(doc, level, containerKinds) ? laneLevel(doc, level, { ...options, containerKinds }) : doc), template);
}

type LevelOptions = LaneOptions & { containerKinds: readonly string[] };

/** What is tried in place of the rule: the line of its lane a step stands on, and the sides a line leaves and arrives by. */
interface Choice {
  rows: ReadonlyMap<string, number>;
  sides: ReadonlyMap<string, Sides>;
  /** Room at a lane's two edges, over what its steps need, for the lines that go round them. */
  room: ReadonlyMap<string, { before: number; after: number }>;
}

/** What the lines of a process are set out again to be rid of. */
const TANGLES: ReadonlySet<LayoutRuleId> = new Set(["line-crossing", "shallow-crossing", "line-through-box", "line-overlap", "close-lines", "line-on-border", "words-on-border", "ambiguous-words"]);
/** The most other ways that are set out and measured, and the size of a document (boxes and lines) past which there are fewer. */
const TRIES = 48;
const TRY_SIZE = 45;
/** Less than this is no reason to leave the plain rule. */
const WORTH = 3;
/** What it costs for the work of one role to leave its line: near enough a crossing. */
const LEAVES_LINE = 8;
/** How far inside its lane's edge a line that goes round the steps runs. */
const LINE_ROOM = 14;
/** A line nearer a pool's edge than this is on it. */
const LINE_EDGE = 5;

/**
 * One level's pools, set out by the rule and then, where lines still cross or
 * run into something, with those lines' own steps and sides tried another way.
 * A change is kept when the whole level measures better for it.
 */
function laneLevel(template: DiagramTemplate, level: string | null, options: LevelOptions): DiagramTemplate {
  const { containerKinds } = options;
  const frames = level === null ? ("root" as const) : { drill: level };
  const sized = roomForWords(template, { containerKinds, frames, fitText: options.fitText });
  const plain = setOut(sized, level, options, { rows: new Map(), sides: new Map(), room: new Map() });
  if (!plain) return template;
  if (options.draft) return plain.doc;
  const frameOf = frameResolver(sized, cardParentIdsOf(sized, containerKinds));
  const size = sized.nodes.filter((n) => frameOf(n.id) === level).length + sized.edges.filter((e) => frameOf(e.source) === level).length;
  let left = Math.min(TRIES, Math.floor((TRIES * TRY_SIZE) / Math.max(1, size)));

  const measured = (made: SetOut, choice: Choice) => {
    const report = lintLayout(made.doc, { containerKinds, frames });
    return { made, choice, report, cost: report.cost + LEAVES_LINE * made.turns };
  };
  /** From one way of setting it out to a better, one change at a time, until none helps. */
  const improved = (from: ReturnType<typeof measured>) => {
    let best = from;
    const tried = new Set<string>();
    search: for (;;) {
      for (const next of otherWays(best.made, best.choice, best.report)) {
        const key = JSON.stringify([[...next.rows].sort(), [...next.sides].sort((a, b) => (a[0] < b[0] ? -1 : 1))]);
        if (tried.has(key)) continue;
        if (left-- <= 0) break search;
        tried.add(key);
        const made = setOut(sized, level, options, next);
        const other = made && measured(made, next);
        if (!other || other.cost > best.cost - WORTH) continue;
        best = other;
        continue search;
      }
      break;
    }
    return best;
  };
  const best = improved(measured(plain, { rows: new Map(), sides: new Map(), room: new Map() }));
  // A line that goes round the steps nearest the pool's edge stays inside its lane.
  const choice = { ...best.choice, room: roomForLines(best.made, level, containerKinds) };
  if (!choice.room.size) return best.made.doc;
  const made = setOut(sized, level, options, choice);
  if (!made) return best.made.doc;
  left = Math.max(left, TRIES / 4);
  const roomy = improved(measured(made, choice));
  return (roomy.cost <= best.cost + WORTH ? roomy : best).made.doc;
}

/** The room the outer lanes of each pool lack for the lines of their own that run past them. */
function roomForLines(now: SetOut, level: string | null, containerKinds: readonly string[]): Map<string, { before: number; after: number }> {
  const scene = buildScene(now.doc, { containerKinds, frame: level });
  const boxes = new Map(scene.boxes.map((b) => [b.id, b]));
  const across = now.runs === "across";
  const room = new Map<string, { before: number; after: number }>();
  for (const pool of poolsOn(now.doc, level, containerKinds)) {
    const lanes = pool.lanes.flatMap((l) => boxes.get(l.id) ?? []).sort((a, b) => (across ? a.y - b.y : a.x - b.x));
    if (!lanes.length) continue;
    const ids = new Set(lanes.map((l) => l.id));
    const [first, final] = [lanes[0]!, lanes[lanes.length - 1]!];
    const within = scene.lines.filter((l) => l.source.ancestors.some((id) => ids.has(id)) && l.target.ancestors.some((id) => ids.has(id)));
    const at = within.flatMap((l) => l.samples.map((p) => (across ? p.y : p.x)));
    if (!at.length) continue;
    const lack = (past: number) => (past > -LINE_EDGE ? Math.round(past + LINE_ROOM) : 0);
    const before = lack((across ? first.y : first.x) - Math.min(...at));
    const after = lack(Math.max(...at) - (across ? final.y + final.h : final.x + final.w));
    if (before) room.set(first.id, { before, after: 0 });
    if (after) room.set(final.id, { before: room.get(final.id)?.before ?? 0, after });
  }
  return room;
}

/** The changes worth trying: another side for each line that is in trouble, then another row for each step it joins. */
function otherWays(now: SetOut, choice: Choice, report: LayoutReport): Choice[] {
  const byId = new Map(now.doc.edges.map((e) => [e.id, e]));
  const across = now.runs === "across";
  const out: EdgeAnchorSide = across ? "right" : "bottom";
  const into: EdgeAnchorSide = across ? "left" : "top";
  const turns: EdgeAnchorSide[] = across ? ["top", "bottom"] : ["left", "right"];
  const lines = [...new Set(report.findings.filter((f) => TANGLES.has(f.rule)).flatMap((f) => f.edgeIds ?? []))].flatMap((id) => byId.get(id) ?? []);
  const ways: Choice[] = [];
  for (const e of lines) {
    if (!now.rows.has(e.source) || !now.rows.has(e.target) || (e.start && !e.start.auto) || (e.end && !e.end.auto)) continue;
    const given = choice.sides.get(e.id) ?? now.sides.get(e.id) ?? {};
    const turn = (sides: Sides) => ways.push({ ...choice, sides: new Map(choice.sides).set(e.id, sides) });
    for (const side of [out, ...turns]) if (side !== e.start?.side) turn({ ...given, start: side });
    for (const side of [into, ...turns]) if (side !== e.end?.side) turn({ ...given, end: side });
  }
  for (const id of new Set(lines.flatMap((e) => [e.source, e.target]))) {
    const at = now.rows.get(id);
    if (!at) continue;
    for (const row of [at.row + 1, at.row - 1]) if (row >= 0 && row <= at.of) ways.push({ ...choice, rows: new Map(choice.rows).set(id, row) });
  }
  return ways;
}

interface SetOut {
  doc: DiagramTemplate;
  runs: "across" | "down";
  /** The line of its lane each step stands on, and how many the lane has. */
  rows: ReadonlyMap<string, { row: number; of: number }>;
  sides: ReadonlyMap<string, Sides>;
  /** How often the process's own way leaves its line inside one lane. */
  turns: number;
}

/** One level's pools set out and its lines drawn, or null where there is no pool on it. `sized` has room for its words already. */
function setOut(sized: DiagramTemplate, level: string | null, options: LevelOptions, choice: Choice): SetOut | null {
  const { containerKinds } = options;
  const frames = level === null ? ("root" as const) : { drill: level };
  const origin = level === null ? { x: 0, y: 0 } : LEVEL_ORIGIN;
  const runs = lanesRun(sized, options.direction);
  const spacing = options.spacing ?? sized.settings?.layout?.spacing ?? "normal";
  const rankGap = options.rankGap ?? sized.settings?.layout?.rankGap ?? GAPS[spacing].rank;
  const nodeGap = options.nodeGap ?? sized.settings?.layout?.nodeGap ?? GAPS[spacing].node;

  const byId = new Map(sized.nodes.map((n) => [n.id, n]));
  const frameOf = frameResolver(sized, cardParentIdsOf(sized, containerKinds));
  /** The group a box is in on this level, or null for one on the level itself. */
  const holderOf = (n: DiagramNode) => ((n.parentId ?? null) === level ? null : (n.parentId ?? null));
  // Lanes that share a parent are one pool, in the order the document has them.
  const pools: Pool[] = [];
  const laned = new Set(sized.nodes.filter(isLane).map((n) => n.parentId ?? null));
  for (const n of sized.nodes) {
    if (frameOf(n.id) !== level) continue;
    if (!isLane(n)) {
      if (holderOf(n) === null && !n.locked && !n.collapsed && containerKinds.includes(n.kind as string) && !holdsLanes(n.id, laned, byId)) pools.push({ parent: null, lanes: [n], plain: true });
      continue;
    }
    const parent = holderOf(n);
    const pool = pools.find((p) => p.parent === parent && !p.plain);
    if (pool) pool.lanes.push(n);
    else pools.push({ parent, lanes: [n] });
  }
  if (pools.every((pool) => pool.plain)) return null;
  if (options.order?.length) {
    const turn = new Map(options.order.map((id, i) => [id, i]));
    for (const pool of pools) pool.lanes.sort((a, b) => (turn.get(a.id) ?? Infinity) - (turn.get(b.id) ?? Infinity) || 0);
  }

  const moved = new Map<string, Partial<DiagramNode>>();
  const sides = new Map<string, Sides>();
  const rows = new Map<string, { row: number; of: number }>();
  const ranked = new Set<string>();
  let turns = 0;
  const how = { runs, rankGap, nodeGap, choice };
  let cursor = 0;
  /** What no pool may be set down on: the ones that keep their place. */
  const held: Array<{ from: number; to: number }> = [];
  const clear = (depth: number) => {
    for (const h of [...held].sort((a, b) => a.from - b.from)) if (cursor < h.to + POOL_GAP && h.from < cursor + depth + POOL_GAP) cursor = h.to + POOL_GAP;
  };
  const span = (box: { x: number; y: number; w: number; h: number }) => (runs === "across" ? { from: box.y - origin.y, to: box.y + box.h - origin.y } : { from: box.x - origin.x, to: box.x + box.w - origin.x });
  // The pools that keep their place go first, so that the rest are set out round them.
  const locked = new Map(pools.flatMap((pool) => (poolHeld(pool, sized) ? [[pool, arrangePool(sized, pool, how)] as const] : [])));
  for (const [pool, placed] of locked) {
    if (pool.plain) headed(placed, pool.lanes[0]!, runs);
    const shift = shiftToLocks(sized, pool, placed);
    const frame = pool.parent === null ? undefined : byId.get(pool.parent)!;
    const now = (n: DiagramNode) => ({ ...n, ...(moved.get(n.id) as Partial<DiagramNode>) });
    if (shift) {
      const lanes = new Set(pool.lanes.map((l) => l.id));
      const off = frame ? { x: frame.x, y: frame.y } : { x: 0, y: 0 };
      for (const [id, at] of placed.nodes) moved.set(id, lanes.has(id) ? { ...at, x: at.x! + shift.x - off.x, y: at.y! + shift.y - off.y } : at);
      for (const [id, pair] of placed.sides) sides.set(id, pair);
      if (frame && !frame.locked) {
        // The group goes round the lanes, wherever they have to be.
        const box = { x: shift.x - POOL_INSET, y: shift.y - POOL_HEAD, w: placed.size.w + POOL_INSET * 2, h: placed.size.h + POOL_HEAD + POOL_INSET };
        moved.set(frame.id, box);
        for (const lane of pool.lanes) moved.set(lane.id, { ...moved.get(lane.id)!, x: moved.get(lane.id)!.x! + off.x - box.x, y: moved.get(lane.id)!.y! + off.y - box.y });
      }
    }
    if (!frame || holderOf(frame) === null) for (const box of frame ? [now(frame)] : pool.lanes.map(now)) held.push(span(box));
  }
  /** The longest pool with something in it, and the ones with nothing, which are drawn as long. */
  let longest = 0;
  const empty: string[] = [];
  for (const pool of pools) {
    if (locked.has(pool)) continue;
    const placed = arrangePool(sized, pool, how);
    for (const [id, row] of placed.rows) rows.set(id, row);
    turns += placed.turns;
    if (pool.plain) headed(placed, pool.lanes[0]!, runs);
    if (pool.plain && !placed.held) empty.push(pool.lanes[0]!.id);
    else longest = Math.max(longest, (runs === "across" ? placed.size.w : placed.size.h) + (pool.parent === null ? 0 : runs === "across" ? POOL_INSET * 2 : POOL_HEAD + POOL_INSET));
    for (const [id, at] of placed.nodes) moved.set(id, at);
    for (const [id, pair] of placed.sides) sides.set(id, pair);
    for (const id of placed.ranked) ranked.add(id);
    const frame = pool.parent === null ? null : byId.get(pool.parent)!;
    if (!frame) {
      // Lanes on the canvas itself: from its origin, the next pool past them.
      clear(runs === "across" ? placed.size.h : placed.size.w);
      for (const lane of pool.lanes) {
        const at = moved.get(lane.id)!;
        moved.set(lane.id, { ...at, x: at.x! + origin.x + (runs === "across" ? 0 : cursor), y: at.y! + origin.y + (runs === "across" ? cursor : 0) });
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
    if (holderOf(frame) !== null) moved.set(frame.id, { w, h });
    else {
      clear(runs === "across" ? h : w);
      moved.set(frame.id, { x: origin.x + (runs === "across" ? 0 : cursor), y: origin.y + (runs === "across" ? cursor : 0), w, h });
      cursor += (runs === "across" ? h : w) + POOL_GAP;
    }
  }

  for (const id of empty) moved.set(id, { ...moved.get(id)!, ...(runs === "across" ? { w: longest || EMPTY_POOL } : { h: longest || EMPTY_POOL }) });
  const beyond = Math.max(0, cursor - POOL_GAP, ...held.map((h) => h.to)) + LOOSE_GAP;
  standLoose(sized.nodes, moved, { containerKinds, runs, level, origin, from: beyond + (runs === "across" ? origin.y : origin.x) });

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
  return { doc: settleLines(doc, { containerKinds, frames, keepSides: true, ...(options.draft ? { draft: true } : {}) }), runs, rows, sides, turns };
}

/**
 * How far a pool, as it has been set out, has to move for what is locked in it
 * to be where it was; undefined where no one move does that (two steps locked
 * apart, a lane or a group whose size is locked too).
 */
function shiftToLocks(template: DiagramTemplate, pool: Pool, placed: PlacedPool): { x: number; y: number } | undefined {
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const lanes = new Map(pool.lanes.map((l) => [l.id, l]));
  if (pool.lanes.some((l) => l.locked) || (pool.parent !== null && (byId.get(pool.parent)!.locked || byId.get(pool.parent)!.parentId))) return undefined;
  const off = pool.parent === null ? { x: 0, y: 0 } : { x: byId.get(pool.parent)!.x, y: byId.get(pool.parent)!.y };
  let shift: { x: number; y: number } | undefined;
  for (const n of template.nodes) {
    const lane = n.locked && n.parentId ? lanes.get(n.parentId) : undefined;
    const at = lane && placed.nodes.get(n.id);
    const laneAt = lane && placed.nodes.get(lane.id);
    if (!lane || !at || !laneAt) continue;
    const need = { x: off.x + lane.x + n.x - laneAt.x! - at.x!, y: off.y + lane.y + n.y - laneAt.y! - at.y! };
    if (shift && (shift.x !== need.x || shift.y !== need.y)) return undefined;
    shift = need;
  }
  return shift;
}

/**
 * Arrange just these steps, each in its own lane, by the order of the work
 * between them; a lane named stands for every step in it. Steps that lead to
 * one another go together: they start where they started, keep their middle in
 * each lane, and clear everything else there. One that leads to none of the
 * others has no place to be given, and stays. Then the lanes are evened round
 * them all. The lines are the caller's to settle. A pool with something locked
 * in it is left alone.
 */
export function arrangeInLanes(template: DiagramTemplate, ids: ReadonlySet<string>, options: LaneOptions = {}): DiagramTemplate {
  const containerKinds = options.containerKinds ?? CONTAINER_KINDS;
  const spacing = options.spacing ?? template.settings?.layout?.spacing ?? "normal";
  const gaps = { rankGap: options.rankGap ?? template.settings?.layout?.rankGap ?? GAPS[spacing].rank, nodeGap: options.nodeGap ?? template.settings?.layout?.nodeGap ?? GAPS[spacing].node };
  const moved = new Map<string, { x: number; y: number }>();
  const sides = new Map<string, Sides>();
  for (const level of levelsIn(template, "all", containerKinds)) {
    for (const pool of poolsOn(template, level, containerKinds)) {
      if (poolHeld(pool, template)) continue;
      const byLane = new Map(pool.lanes.map((l) => [l.id, template.nodes.filter((n) => n.parentId === l.id && !n.outside && !n.attached)]));
      const chosen = [...byLane].flatMap(([lane, steps]) => steps.filter((n) => ids.has(n.id) || ids.has(lane)));
      const all = chosen.length === [...byLane.values()].flat().length;
      for (const set of all ? [chosen] : joined(chosen, template.edges)) {
        if (set.length < 2) continue;
        /** A step as it stands after the sets before this one. */
        const here = (n: DiagramNode): DiagramNode => (moved.has(n.id) ? { ...n, ...moved.get(n.id) } : n);
        const picked = set.map(here);
        const names = new Set(picked.map((n) => n.id));
        const lanes = pool.lanes.filter((l) => picked.some((n) => n.parentId === l.id));
        const within = { ...template, nodes: [...lanes, ...picked], edges: template.edges.filter((e) => names.has(e.source) && names.has(e.target)) };
        const runs = poolRuns(pool.lanes);
        const placed = arrangePool(within, { parent: pool.parent, lanes }, { runs, ...gaps });
        for (const [id, pair] of placed.sides) sides.set(id, pair);
        const across = runs === "across";
        const leaf = (n: DiagramNode) => !containerKinds.includes(n.kind as string);
        const laneOf = (n: DiagramNode) => lanes.find((l) => l.id === n.parentId)!;
        const along = (n: DiagramNode, lane: { x?: number; y?: number }) => (across ? lane.x! + drawnBox(n, leaf(n)).x : lane.y! + drawnBox(n, leaf(n)).y);
        const put = (n: DiagramNode): DiagramNode => ({ ...n, ...placed.nodes.get(n.id) });
        const start = Math.min(...picked.map((n) => along(n, laneOf(n)))) - Math.min(...picked.map((n) => along(put(n), placed.nodes.get(n.parentId!)!)));
        for (const lane of lanes) {
          const mine = picked.filter((n) => n.parentId === lane.id);
          const middle = (list: DiagramNode[]) => {
            const boxes = list.map((n) => drawnBox(n, leaf(n)));
            return across ? (Math.min(...boxes.map((b) => b.y)) + Math.max(...boxes.map((b) => b.y + b.h))) / 2 : (Math.min(...boxes.map((b) => b.x)) + Math.max(...boxes.map((b) => b.x + b.w))) / 2;
          };
          const shift = middle(mine) - middle(mine.map(put));
          const laneAt = placed.nodes.get(lane.id)!;
          const boxes = byLane.get(lane.id)!.map(here).map((n) => {
            if (!names.has(n.id)) return { id: n.id, ...drawnBox(n, leaf(n)) };
            const at = put(n);
            const now = across ? { ...at, x: at.x + laneAt.x! + start - lane.x, y: at.y + shift } : { ...at, x: at.x + shift, y: at.y + laneAt.y! + start - lane.y };
            return { id: n.id, ...drawnBox(now, leaf(n)) };
          });
          separateBoxes(boxes, Math.round(gaps.nodeGap * 0.6), new Set(boxes.filter((b) => !names.has(b.id)).map((b) => b.id)));
          for (const b of boxes) {
            const n = mine.find((m) => m.id === b.id);
            if (!n) continue;
            const own = drawnBox(n, leaf(n));
            moved.set(n.id, { x: Math.round(b.x + n.x - own.x), y: Math.round(b.y + n.y - own.y) });
          }
        }
      }
    }
  }
  if (!moved.size) return template;
  const doc: DiagramTemplate = {
    ...template,
    nodes: template.nodes.map((n) => (moved.has(n.id) ? { ...n, ...moved.get(n.id) } : n)),
    edges: template.edges.map((e) => {
      if (!moved.has(e.source) && !moved.has(e.target)) return e;
      const { points: _points, ...rest } = e;
      const pair = sides.get(e.id);
      if (rest.start?.auto) delete rest.start;
      if (rest.end?.auto) delete rest.end;
      return { ...rest, ...(pair?.start && !rest.start ? { start: { side: pair.start, auto: true } } : {}), ...(pair?.end && !rest.end ? { end: { side: pair.end, auto: true } } : {}) };
    }),
  };
  return fitLanes(doc, { containerKinds, frames: "all", touching: new Set(moved.keys()) });
}

/** Boxes in the sets their lines join them into, in document order. */
function joined(nodes: readonly DiagramNode[], edges: DiagramTemplate["edges"]): DiagramNode[][] {
  const lead = new Map(nodes.map((n) => [n.id, n.id]));
  const find = (id: string): string => {
    let at = id;
    while (lead.get(at) !== at) at = lead.get(at)!;
    return at;
  };
  for (const e of edges) if (lead.has(e.source) && lead.has(e.target)) lead.set(find(e.source), find(e.target));
  const sets = new Map<string, DiagramNode[]>();
  for (const n of nodes) {
    const key = find(n.id);
    const set = sets.get(key);
    if (set) set.push(n);
    else sets.set(key, [n]);
  }
  return [...sets.values()];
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
  rows: Map<string, { row: number; of: number }>;
  turns: number;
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
  at: { containerKinds: readonly string[]; runs: "across" | "down"; level: string | null; origin: { x: number; y: number }; from: number },
): void {
  const top = nodes.filter((n) => (n.parentId ?? null) === at.level && !n.outside).map((n) => ({ ...n, ...moved.get(n.id) }));
  const meets = (a: DiagramNode, b: DiagramNode) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const stands = top.filter((n) => moved.has(n.id) || n.locked || at.containerKinds.includes(n.kind as string));
  let along = at.runs === "across" ? at.origin.x : at.origin.y;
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

function arrangePool(template: DiagramTemplate, pool: Pool, at: { runs: "across" | "down"; rankGap: number; nodeGap: number; choice?: Choice }): PlacedPool {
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
        const chosen = at.choice?.rows.get(m.node.id);
        if (chosen !== undefined) return chosen;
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
      const later = (m: Member) => (at.choice?.rows.has(m.node.id) ? -1 : Number(aside.has(m.node.id)));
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
  const roomOf = (lane: number) => at.choice?.room.get(pool.lanes[lane]!.id) ?? { before: 0, after: 0 };
  const depthOf = laneRows.map((rows, lane) =>
    roomOf(lane).before + roomOf(lane).after + Math.max(
      MIN_ACROSS,
      // A group's name lies along its top, and asks for no depth.
      pool.plain ? 0 : Math.ceil(approxTextWidth(pool.lanes[lane]!.label, NAME_FONT, "sans") * NAME_BOLD) + NAME_ROOM,
      PAD_ACROSS * 2 + rows.reduce((sum, r) => sum + r.before + r.after, 0) + at.nodeGap * (rows.length - 1),
    ),
  );
  const rowCentre = laneRows.map((rows, lane) => {
    const used = rows.reduce((sum, r) => sum + r.before + r.after, 0) + at.nodeGap * (rows.length - 1);
    let y = (depthOf[lane]! - roomOf(lane).before - roomOf(lane).after - used) / 2 + roomOf(lane).before;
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

  for (const [id, pair] of at.choice?.sides ?? []) if (links.some((l) => l.edge.id === id)) sides.set(id, pair);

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
    rows: new Map(steps.map((id) => [id, { row: members.get(id)!.row, of: rowsOf[members.get(id)!.lane]! }])),
    // Steps on the process's own way that are on the line of none of the steps before them in their lane.
    turns: steps.filter((id) => {
      const m = members.get(id)!;
      const from = ins.get(id)!.map((l) => members.get(l.source)!).filter((p) => p.lane === m.lane);
      return !aside.has(id) && from.length > 0 && !from.some((p) => p.row === m.row);
    }).length,
    ranked: new Set(steps),
    held: members.size > 0,
    size: across ? { w: Math.round(run), h: offset } : { w: offset, h: Math.round(run) },
  };
}
