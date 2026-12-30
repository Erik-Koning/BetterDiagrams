/**
 * lane-fit.ts — keeping a swimlane a swimlane.
 *
 * What makes a few frames one chart is what they are to each other: every lane
 * as long as the process, each against the next, and a step's place along its
 * lane read across all of them. `laneLayout` sets a process out that way. This
 * is for everything else that moves or adds a box (Polish, arranging a
 * selection, a new step, a new lane): it keeps where the steps are, and puts
 * the lanes round them even again.
 */
import { drawnBox } from "./arrange";
import { cardParentIdsOf, frameResolver } from "./layout-frames";
import { CONTAINER_KINDS, LANE_KINDS, type DiagramNode, type DiagramTemplate } from "./schema";
import { LANE_BAND, laneRuns } from "./shapes";

/** Lanes that share a parent, on one level. */
export interface LanePool {
  /** The group round them, or null for lanes on the level itself. */
  parent: string | null;
  lanes: DiagramNode[];
}

/** A pool's frame round its lanes: its name chip above them, a margin round the rest. */
export const POOL_HEAD = 30;
export const POOL_INSET = 10;
/** The least depth of a lane, and the room round its steps where it has to be given some. */
export const MIN_ACROSS = 96;
const PAD_ALONG = 30;
const PAD_ACROSS = 22;
/** A step nearer its lane's edge than this has spilt. */
const TIGHT = 8;

export const isLane = (n: Pick<DiagramNode, "kind"> | undefined): boolean => !!n && LANE_KINDS.includes(n.kind as string);

/** The pools on one level: null for the canvas, or the box whose inside it is. */
export function poolsOn(template: DiagramTemplate, frame: string | null, containerKinds: readonly string[] = CONTAINER_KINDS): LanePool[] {
  if (!template.nodes.some(isLane)) return [];
  const frameOf = frameResolver(template, cardParentIdsOf(template, containerKinds));
  const pools: LanePool[] = [];
  for (const n of template.nodes) {
    if (!isLane(n) || n.outside || frameOf(n.id) !== frame) continue;
    const parent = (n.parentId ?? null) === frame ? null : n.parentId!;
    const pool = pools.find((p) => p.parent === parent);
    if (pool) pool.lanes.push(n);
    else pools.push({ parent, lanes: [n] });
  }
  return pools;
}

type Frames = "root" | "all" | { drill: string } | undefined;

/** The levels `frames` asks for, as `poolsOn` takes them. */
export function levelsIn(template: DiagramTemplate, frames: Frames, containerKinds: readonly string[] = CONTAINER_KINDS): Array<string | null> {
  if (frames === "all") return [null, ...cardParentIdsOf(template, containerKinds)];
  return [typeof frames === "object" ? frames.drill : null];
}

/** Which way a pool's lanes run: the way most of their length says, so that one new lane doesn't turn the rest. */
export function poolRuns(lanes: ReadonlyArray<{ w: number; h: number }>): "across" | "down" {
  const across = lanes.reduce((sum, l) => sum + (laneRuns(l) === "across" ? l.w : -l.h), 0);
  return across >= 0 ? "across" : "down";
}

/** Whether something in a pool is locked: nothing may move it, or what it is in. */
export function poolHeld(pool: LanePool, template: DiagramTemplate): boolean {
  const ids = new Set(pool.lanes.map((l) => l.id));
  return template.nodes.some((n) => n.locked && (ids.has(n.id) || n.id === pool.parent || (!!n.parentId && ids.has(n.parentId))));
}

/**
 * Even the lanes of one pool round the steps in them, in place: one start and
 * one length, each deep enough for its own steps and lying against the one
 * before it. A step stays where it is on the canvas along the process; no lane
 * is made smaller. `last` are lanes with no place of their own yet: they go
 * after the others.
 */
export function evenPool(lanes: DiagramNode[], stepsOf: (lane: string) => DiagramNode[], isFrame: (id: string) => boolean, last: ReadonlySet<string> = new Set()): void {
  if (!lanes.length) return;
  const settled = lanes.filter((l) => !last.has(l.id));
  const across = poolRuns(settled.length ? settled : lanes) === "across";
  const [at, size, sideAt, side] = across ? (["x", "w", "y", "h"] as const) : (["y", "h", "x", "w"] as const);
  const seated = settled.length ? settled : lanes;
  for (const l of lanes) {
    if (!last.has(l.id) || !settled.length) continue;
    const depth = Math.max(MIN_ACROSS, Math.min(l.w, l.h));
    l[at] = Math.min(...seated.map((o) => o[at]));
    l[size] = 0;
    l[side] = depth;
  }
  const turn = (l: DiagramNode) => l[sideAt] + l[side] / 2;
  const order = [...lanes].sort((a, b) => Number(last.has(a.id)) - Number(last.has(b.id)) || turn(a) - turn(b));

  let start = Math.min(...lanes.map((l) => l[at]));
  let end = Math.max(...lanes.map((l) => l[at] + l[size]));
  const drawn = (lane: DiagramNode) => stepsOf(lane.id).map((n) => drawnBox(n, !isFrame(n.id)));
  let lead = Infinity;
  let reach = -Infinity;
  for (const lane of lanes) {
    for (const b of drawn(lane)) {
      lead = Math.min(lead, lane[at] + b[at]);
      reach = Math.max(reach, lane[at] + b[at] + b[size]);
    }
  }
  // Every lane moves its start together, so a hand-off stays level with what it leads to.
  if (lead < start + LANE_BAND + TIGHT) start = lead - LANE_BAND - PAD_ALONG;
  if (reach > end - TIGHT) end = reach + PAD_ALONG;
  let next = order[0]![sideAt];
  const depths = order.map((lane) => {
    const boxes = drawn(lane);
    const near = boxes.length ? Math.min(...boxes.map((b) => b[sideAt])) : Infinity;
    const far = boxes.length ? Math.max(...boxes.map((b) => b[sideAt] + b[side])) : -Infinity;
    const before = near < TIGHT ? PAD_ACROSS - near : 0;
    const after = far > lane[side] - TIGHT ? far + PAD_ACROSS - lane[side] : 0;
    return { before, depth: Math.max(MIN_ACROSS, lane[side] + before + after) };
  });
  // Long enough to still read as a lane lying this way (see `laneRuns`).
  end = Math.max(end, start + Math.max(...depths.map((d) => d.depth)) + (across ? 0 : 1));
  order.forEach((lane, i) => {
    const { before, depth } = depths[i]!;
    const along = lane[at] - start;
    for (const n of stepsOf(lane.id)) {
      n[at] = Math.round(n[at] + along);
      n[sideAt] = Math.round(n[sideAt] + before);
    }
    lane[at] = Math.round(start);
    lane[size] = Math.round(end - start);
    lane[sideAt] = Math.round(next);
    lane[side] = Math.round(depth);
    next = lane[sideAt] + lane[side];
  });
}

/** Set the lanes of a pool inside its group, in place: the group grows to hold them, and moves out to where they start. */
export function holdLanes(group: DiagramNode, members: DiagramNode[], lanes: readonly DiagramNode[]): void {
  const dx = POOL_INSET - Math.min(...lanes.map((l) => l.x));
  const dy = POOL_HEAD - Math.min(...lanes.map((l) => l.y));
  // Only a lane that has come out of the group moves it.
  const shift = { x: dx > POOL_INSET - TIGHT ? dx : 0, y: dy > POOL_HEAD - TIGHT ? dy : 0 };
  if (shift.x || shift.y) {
    group.x -= shift.x;
    group.y -= shift.y;
    group.w += shift.x;
    group.h += shift.y;
    for (const m of members) {
      m.x += shift.x;
      m.y += shift.y;
    }
  }
  group.w = Math.max(group.w, ...lanes.map((l) => l.x + l.w + POOL_INSET));
  group.h = Math.max(group.h, ...lanes.map((l) => l.y + l.h + POOL_INSET));
}

export interface FitLanesOptions {
  containerKinds?: readonly string[];
  /** Which canvases' pools. Default the visible one's. */
  frames?: Frames;
  /** New lanes, with no place of their own yet: each goes after the others in its pool. */
  last?: readonly string[];
  /** Only the pools that have one of these boxes in them. Default every pool. */
  touching?: ReadonlySet<string>;
}

/**
 * Put the lanes of every pool even round what is in them, and make room for
 * what grew: its group, the frames that is in, and whatever stands past it.
 * A pool with something locked in it is left as it is. Pure; the lines are the
 * caller's to settle.
 */
export function fitLanes(template: DiagramTemplate, options: FitLanesOptions = {}): DiagramTemplate {
  const containerKinds = options.containerKinds ?? CONTAINER_KINDS;
  if (!template.nodes.some(isLane)) return template;
  const last = new Set(options.last);
  const nodes = template.nodes.map((n) => ({ ...n }));
  const zones = template.zones?.map((z) => ({ ...z }));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const inside = new Map<string, DiagramNode[]>();
  for (const n of nodes) {
    if (!n.parentId || n.outside || n.attached) continue;
    const list = inside.get(n.parentId);
    if (list) list.push(n);
    else inside.set(n.parentId, [n]);
  }
  const frames = new Set(nodes.filter((n) => containerKinds.includes(n.kind as string)).map((n) => n.id));

  for (const level of levelsIn(template, options.frames, containerKinds)) {
    for (const pool of poolsOn(template, level, containerKinds)) {
      if (poolHeld(pool, template)) continue;
      const { touching } = options;
      if (touching && !pool.lanes.some((l) => touching.has(l.id) || inside.get(l.id)?.some((n) => touching.has(n.id)))) continue;
      const lanes = pool.lanes.map((l) => byId.get(l.id)!);
      const group = pool.parent === null ? undefined : byId.get(pool.parent);
      let grown = group ? [group] : lanes;
      // A lane with no place yet takes up none: what stands below the pool has to make room for it.
      const placed = lanes.filter((l) => !last.has(l.id));
      let was = boundsOf(group || !placed.length ? grown : placed);
      evenPool(lanes, (id) => inside.get(id) ?? [], (id) => frames.has(id), last);
      if (group) holdLanes(group, inside.get(group.id) ?? [], lanes);
      // Outwards: what stands past the thing that grew moves along, and the frame it is in grows round it.
      for (;;) {
        const now = boundsOf(grown);
        const holder: string | null = grown[0]!.parentId ?? null;
        const peers = nodes.filter((n) => (n.parentId ?? null) === holder && !grown.includes(n) && !n.locked && !n.outside && !n.attached);
        past(peers, was, now);
        if (holder === null && zones) past(zones.filter((z) => !z.locked), was, now);
        const frame = holder !== null && holder !== level ? byId.get(holder) : undefined;
        if (!frame || frame.locked) break;
        was = boundsOf([frame]);
        frame.w = Math.max(frame.w, ...(inside.get(frame.id) ?? []).map((n) => n.x + n.w + PAD_ALONG));
        frame.h = Math.max(frame.h, ...(inside.get(frame.id) ?? []).map((n) => n.y + n.h + PAD_ALONG));
        grown = [frame];
      }
    }
  }
  const same = nodes.every((n, i) => {
    const o = template.nodes[i]!;
    return n.x === o.x && n.y === o.y && n.w === o.w && n.h === o.h;
  });
  return same ? template : { ...template, nodes, ...(zones ? { zones } : {}) };
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function boundsOf(boxes: readonly Rect[]): Rect {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** Move whatever stood wholly past an edge of `was` along by as much as that edge has moved. */
function past(boxes: ReadonlyArray<{ x: number; y: number }>, was: Rect, now: Rect): void {
  const right = now.x + now.w - (was.x + was.w);
  const down = now.y + now.h - (was.y + was.h);
  for (const b of boxes) {
    if (right > 0 && b.x >= was.x + was.w - 1) b.x += right;
    if (down > 0 && b.y >= was.y + was.h - 1) b.y += down;
  }
}
