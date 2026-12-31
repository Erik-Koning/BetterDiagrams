/**
 * route-orthogonal.ts — right-angle connectors, routed as right-angle connectors.
 *
 * The orthogonal style used to be drawn over routes found for curves: a
 * waypoint in the middle of a gap, an elbow guessed either side of it. So
 * connectors shared a segment and read as one line, jogged a few pixels on
 * the way into a box, ran along a box's edge, and piled their ends on one
 * spot. A connector made of straight runs needs its runs chosen: this is the
 * router that chooses them.
 *
 * Four steps, per canvas:
 *
 *   1. A grid of the tracks a run may take: beside every box, through every
 *      box's middle (to leave and arrive by), down the middle of every gap.
 *   2. Each line finds the cheapest way along the grid from the middle of one
 *      box to the middle of the other — length, plus a price for each corner,
 *      each line crossed, and each stretch shared with a line already drawn.
 *      Which side it leaves by is whichever side the cheapest way goes out of.
 *   3. Ends that share a side are given places along it, in the order that
 *      keeps them from crossing as they leave.
 *   4. Runs that ended up on one track are set side by side in the room
 *      there is between the boxes either side.
 *
 * The result is ordinary data, as in `route-lines.ts`: sides, places along
 * them, and waypoints at the corners. Every exporter draws it and a person
 * can drag it. A line someone routed by hand (waypoints, with no side an
 * arrangement chose) is left exactly as it is.
 */
import { METHOD_RELATION_KINDS } from "./methods";
import { buildScene, roomOfEnd, titleRect, zoneTitleRect, type Rect, type Scene, type SceneBox, type SceneLine } from "./layout-lint";
import { descriptionOverRows, fieldRowT, KIND_SHAPES, resolveRouting, runsThrough, type DiagramEdge, type DiagramTemplate, type EdgeAnchor, type EdgeAnchorSide } from "./schema";
import { alignedReach, endOffsets, endReach } from "./line-ends";
import { heldSideTo } from "./relations";
import { isPointedShape } from "./shapes";
import { TREE_STYLES, isBranch } from "./trees";

type Pt = { x: number; y: number };

/**
 * How far a track stays off a box: the nearest a run may pass, and where it
 * would rather be. Both are tracks; the near one costs more to run along, so
 * it is taken through a narrow gap and left alone in the open.
 */
const NEAR = 12;
const CLEAR = 28;
/** How many times its length a run costs while it is nearer a box than it would rather be. */
const HUG = 1.6;
/**
 * How far a line runs out of a box before it may turn: room for the arrowhead
 * to be seen pointing at something, and — where the end carries a marker (a
 * crow's foot, a cardinality) — room for the marker to sit on a straight run.
 */
const STUB = 22;
const STUB_MARKED = 44;
/** What a corner costs, in pixels of length: a connector would rather run 40 further than turn again. */
const BEND = 40;
/** What crossing a line already drawn costs. */
const CROSS = 30;
/** How many times its length a stretch shared with another line costs. */
const SHARE = 5;
/** How far apart ends sit on a side, and runs on a track. */
const PORT_PITCH = 18;
const TRACK_PITCH = 14;
const PORT_INSET = 12;
/** Past this many grid points a search settles for a good way over the best one. */
const BIG_GRID = 40_000;
/** How far round its two boxes a line looks for a way before it looks everywhere. */
const NEARBY = 220;
/** Past this many grid points a canvas is left to the general router: it is the boxes that need work. */
const GRID_LIMIT = 220_000;

interface Obstacle extends Rect {
  id: string;
}

interface Route {
  line: SceneLine;
  /** Port, corners, port. Every consecutive pair shares an x or a y. */
  pts: Pt[];
  startSide: EdgeAnchorSide;
  endSide: EdgeAnchorSide;
  /** An end whose place along its side is not this router's to choose: a table row, a person's pin. */
  startFixed: boolean;
  endFixed: boolean;
  /** The table rows it leaves and arrives at: lines with one in common may run as one trunk. */
  rows: string[];
}

const horizontalSide = (side: EdgeAnchorSide) => side === "left" || side === "right";
const inside = (p: Pt, r: Rect, pad = 0) => p.x > r.x - pad && p.x < r.x + r.w + pad && p.y > r.y - pad && p.y < r.y + r.h + pad;

/** How far a line runs straight out of a box: out of its left or right, and out of its top or bottom. */
interface Stub {
  x: number;
  y: number;
}
const NO_STUB: Stub = { x: 0, y: 0 };

/**
 * The gap between two boxes that face each other, too narrow for both ends'
 * straight runs: how wide it is, and where its middle is. Each end then has
 * half of it, and the line turns in the middle, where it would else go round
 * the outside to find the room.
 */
function tightGap(a: Rect, b: Rect, stubs: { start: Stub; end: Stub }): { along: "x" | "y"; half: number; mid: number } | undefined {
  for (const along of ["y", "x"] as const) {
    const [size, side, width] = along === "y" ? (["h", "x", "w"] as const) : (["w", "y", "h"] as const);
    if (a[side] >= b[side] + b[width] || b[side] >= a[side] + a[width]) continue;
    const [first, second] = a[along] < b[along] ? [a, b] : [b, a];
    const from = first[along] + first[size];
    const gap = second[along] - from;
    if (gap >= NEAR * 2 && gap < stubs.start[along] + stubs.end[along]) return { along, half: Math.floor(gap / 2), mid: from + Math.floor(gap / 2) };
  }
  return undefined;
}
const within = (p: Pt, r: Rect, { x, y }: Stub, more = 0) => inside(p, { x: r.x - x, y: r.y - y, w: r.w + x * 2, h: r.h + y * 2 }, more);

/** Whether a method's line has no more at this end than any line has: nothing, or an arrowhead. */
function bareEnd(relation: string, which: "start" | "end"): boolean {
  const def = METHOD_RELATION_KINDS[relation];
  if (!def) return false;
  const head = which === "start" ? (def.startHead ?? "none") : (def.endHead ?? "arrow");
  return head === "none" || head === "arrow" || head === "open";
}

/**
 * The straight run an end wants before its line may turn: the arrowhead and
 * whatever marks it, its badge, and, with `words`, a label that stands there.
 */
function stubOf({ edge, marks }: SceneLine, which: "start" | "end", words = true): Stub {
  const start = which === "start";
  const marked = !!(start ? edge.startField || edge.startLabel : edge.endField || edge.endLabel) || (!!edge.relation && !bareEnd(edge.relation, which));
  const least = marked ? STUB_MARKED : STUB;
  const mine = marks[which];
  const aligned = words && edge.labelAlign === which;
  if (!mine.badge && !aligned) return { x: least, y: least };
  const reach = (side: EdgeAnchorSide) =>
    Math.max(least, mine.badge ? endReach(mine, side) + NEAR : 0, aligned ? alignedReach(mine, side, edge) : 0);
  return { x: reach("right"), y: reach("bottom") };
}
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** Whether this router draws a line: an orthogonal one, between two boxes, that nobody routed by hand. */
function routable(line: SceneLine, routing: string): boolean {
  const { edge, source, target } = line;
  if ((edge.routing ?? routing) !== "orthogonal") return false;
  // An organisation chart draws its own (org-layout.ts).
  if (isBranch(edge.relation) || edge.relation === TREE_STYLES.org.link) return false;
  if (source.id === target.id || overlaps(source, target)) return false;
  // Straight out of its group is a route too, and one the line draws for itself.
  if (runsThrough(edge)) return false;
  const placed = (a: EdgeAnchor | undefined) => !a || a.auto === true;
  // Waypoints with a side somebody pinned are a route somebody drew.
  if (edge.points?.length && !(placed(edge.start) && placed(edge.end))) return false;
  return true;
}

/**
 * Sorted, whole, and without near-duplicates: two tracks a pixel apart are one
 * track. `exact` are the ones the other gives way to: the point of a ring or a
 * diamond, where a line meets it and nowhere beside it.
 */
function tracks(values: number[], exact: readonly number[]): number[] {
  const held = new Set(exact.map((v) => Math.round(v)));
  const sorted = [...new Set([...values.map((v) => Math.round(v)), ...held])].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    if (!out.length || v - out[out.length - 1]! >= 2) out.push(v);
    else if (held.has(v) && !held.has(out[out.length - 1]!)) out[out.length - 1] = v;
  }
  // The middle of every gap wide enough to hold a run of its own.
  const withMiddles = [...out];
  for (let i = 0; i + 1 < out.length; i += 1) {
    if (out[i + 1]! - out[i]! >= TRACK_PITCH * 2) withMiddles.push(Math.round((out[i]! + out[i + 1]!) / 2));
  }
  return withMiddles.sort((a, b) => a - b);
}

class Heap {
  private items: Array<{ key: number; cost: number }> = [];
  get size() {
    return this.items.length;
  }
  push(key: number, cost: number) {
    const items = this.items;
    items.push({ key, cost });
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent]!.cost <= items[i]!.cost) break;
      [items[parent], items[i]] = [items[i]!, items[parent]!];
      i = parent;
    }
  }
  pop(): { key: number; cost: number } {
    const items = this.items;
    const top = items[0]!;
    const last = items.pop()!;
    if (items.length) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < items.length && items[l]!.cost < items[m]!.cost) m = l;
        if (r < items.length && items[r]!.cost < items[m]!.cost) m = r;
        if (m === i) break;
        [items[m], items[i]] = [items[i]!, items[m]!];
        i = m;
      }
    }
    return top;
  }
}

/** East, south, west, north. */
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];
const SIDE_OF_DIR: EdgeAnchorSide[] = ["right", "bottom", "left", "top"];
const DIR_OF_SIDE: Record<EdgeAnchorSide, number> = { right: 0, bottom: 1, left: 2, top: 3 };

/**
 * Route every orthogonal line of one canvas. Returns the document unchanged
 * when the canvas has none, or is too large to be worth it.
 */
export function routeOrthogonal(
  doc: DiagramTemplate,
  frame: string | null,
  opts: { containerKinds?: readonly string[]; keepSides?: boolean } = {},
): DiagramTemplate {
  const routing = resolveRouting(doc.meta?.routing);
  const scene = buildScene(doc, { containerKinds: opts.containerKinds, frame });
  const lines = scene.lines.filter((line) => routable(line, routing));
  if (!lines.length) return doc;

  // ── What a run must stay off ──────────────────────────────────────────────
  const obstacles: Obstacle[] = [
    ...scene.boxes.filter((b) => !b.frame && b.node.kind !== "point").map((b) => ({ id: b.id, x: b.x, y: b.y, w: b.w, h: b.h })),
    ...scene.boxes.filter((b) => b.frame).map((b) => ({ id: `title:${b.id}`, ...titleRect(b) })),
    ...scene.zones.map((z) => ({ id: `zone:${z.id}`, ...zoneTitleRect(z) })),
  ];
  const ends = new Map<string, SceneBox>();
  for (const line of lines) {
    ends.set(line.source.id, line.source);
    ends.set(line.target.id, line.target);
  }

  /** The height a line leaves a table at: its row's, when it names one. */
  const rowY = (box: SceneBox, field: string | undefined, anchor: EdgeAnchor | undefined): number | undefined => {
    if (!field || anchor?.side === "top" || anchor?.side === "bottom") return undefined;
    const t = fieldRowT({ fields: box.node.fields, description: descriptionOverRows(box.node), h: box.h }, field);
    return t === undefined ? undefined : Math.round(box.y + t * box.h);
  };

  // ── The grid ──────────────────────────────────────────────────────────────
  const xsRaw: number[] = [];
  const ysRaw: number[] = [];
  for (const o of obstacles) {
    for (const off of [NEAR, CLEAR]) {
      xsRaw.push(o.x - off, o.x + o.w + off);
      ysRaw.push(o.y - off, o.y + o.h + off);
    }
  }
  for (const frameBox of [...scene.boxes.filter((b) => b.frame), ...scene.zones]) {
    xsRaw.push(frameBox.x - NEAR, frameBox.x + NEAR, frameBox.x + frameBox.w - NEAR, frameBox.x + frameBox.w + NEAR);
    ysRaw.push(frameBox.y - NEAR, frameBox.y + frameBox.h - NEAR, frameBox.y + frameBox.h + NEAR);
  }
  // Past a badge, or words kept by the box, before a line may turn: its own track out there.
  for (const line of lines) {
    for (const [box, which] of [[line.source, "start"], [line.target, "end"]] as const) {
      const { x, y } = stubOf(line, which);
      if (x > STUB_MARKED) xsRaw.push(box.x - x - 2, box.x + box.w + x + 2);
      if (y > STUB_MARKED) ysRaw.push(box.y - y - 2, box.y + box.h + y + 2);
    }
  }
  for (const box of ends.values()) {
    xsRaw.push(box.x + box.w / 2);
    ysRaw.push(box.y + box.h / 2);
    for (const off of [NEAR, CLEAR, STUB_MARKED + 2]) {
      xsRaw.push(box.x - off, box.x + box.w + off);
      ysRaw.push(box.y - off, box.y + box.h + off);
    }
  }
  for (const line of lines) {
    const a = rowY(line.source, line.edge.startField, line.edge.start);
    const b = rowY(line.target, line.edge.endField, line.edge.end);
    if (a !== undefined) ysRaw.push(a);
    if (b !== undefined) ysRaw.push(b);
  }
  const points = [...ends.values()].filter((box) => isPointedShape(KIND_SHAPES[box.node.kind as string]));
  for (const line of lines) {
    const tight = tightGap(line.source, line.target, { start: stubOf(line, "start"), end: stubOf(line, "end") });
    if (tight) (tight.along === "x" ? xsRaw : ysRaw).push(tight.mid);
  }
  const xs = tracks(xsRaw, points.map((box) => box.x + box.w / 2));
  const ys = tracks(ysRaw, points.map((box) => box.y + box.h / 2));
  const nx = xs.length;
  const ny = ys.length;
  if (nx * ny > GRID_LIMIT) return doc;
  const nearest = (list: number[], v: number) => {
    let best = 0;
    for (let i = 1; i < list.length; i += 1) if (Math.abs(list[i]! - v) < Math.abs(list[best]! - v)) best = i;
    return best;
  };

  // Which boxes stand across each step of the grid. A step is from one grid
  // point to the next: `h` steps run east from (i, j), `v` steps south.
  const hBlock: Array<string[] | undefined> = new Array(nx * ny);
  const vBlock: Array<string[] | undefined> = new Array(nx * ny);
  /** And which it passes nearer than it would like. */
  const hHug: Array<string[] | undefined> = new Array(nx * ny);
  const vHug: Array<string[] | undefined> = new Array(nx * ny);
  const mark = (h: Array<string[] | undefined>, v: Array<string[] | undefined>, o: Obstacle, pad: number) => {
    const left = o.x - pad;
    const right = o.x + o.w + pad;
    const top = o.y - pad;
    const bottom = o.y + o.h + pad;
    for (let j = 0; j < ny; j += 1) {
      const y = ys[j]!;
      if (y <= top - 1 && (j + 1 >= ny || ys[j + 1]! <= top)) continue;
      if (y >= bottom) break;
      for (let i = 0; i < nx; i += 1) {
        const x = xs[i]!;
        if (x >= right) break;
        if (y > top && y < bottom && i + 1 < nx && x < right && xs[i + 1]! > left) (h[j * nx + i] ??= []).push(o.id);
        if (x > left && x < right && j + 1 < ny && y < bottom && ys[j + 1]! > top) (v[j * nx + i] ??= []).push(o.id);
      }
    }
  };
  for (const o of obstacles) {
    mark(hBlock, vBlock, o, NEAR - 2);
    mark(hHug, vHug, o, CLEAR - 2);
  }
  // A group's border is a line too: a connector may cross it, and would rather
  // not run along it, where the two read as one stroke or as a frame with a
  // double edge. (The room kept round a box is about a group's own padding,
  // so the track beside a box at the edge of a group is exactly its border.)
  const boxNodes = new Map(scene.boxes.map((b) => [b.id, b.node]));
  const framed: Array<Rect & { id: string }> = [...scene.boxes.filter((b) => b.frame), ...scene.zones.map((z) => ({ id: `zone:${z.id}`, x: z.x, y: z.y, w: z.w, h: z.h }))];
  for (const frameBox of framed) {
    const { id, x, y, w, h } = frameBox;
    const edges: Obstacle[] = [
      { id: `border:${id}`, x, y, w, h: 0 },
      { id: `border:${id}`, x, y: y + h, w, h: 0 },
      { id: `border:${id}`, x, y, w: 0, h },
      { id: `border:${id}`, x: x + w, y, w: 0, h },
    ];
    for (const edge of edges) mark(hHug, vHug, edge, 7);
  }
  /**
   * How hard a search leans toward the far end. A shade over 1 on an ordinary
   * canvas, so of two ways as good the one nearer the end is followed first.
   * On a big one, more: the cheapest way is no longer guaranteed, only one
   * within that factor of it, and the search looks at a tenth of the grid
   * instead of most of it. Sixty boxes and fifty lines took two seconds a
   * time otherwise, and an arrangement asks for the lines several times over.
   */
  const eager = nx * ny > BIG_GRID ? 1.5 : 1.002;
  // What each search knows, by (grid point, direction): one set of arrays for the canvas.
  const bestCost = new Float64Array(nx * ny * 5);
  const cameFrom = new Int32Array(nx * ny * 5);
  const stamp = new Uint32Array(nx * ny * 5);
  const done = new Uint32Array(nx * ny * 5);
  let stampNow = 0;
  /** How many lines already run along each step. */
  const hUsed = new Uint16Array(nx * ny);
  const vUsed = new Uint16Array(nx * ny);
  /**
   * What every line on a step has in common: the table row they all leave, or
   * all arrive at. Three foreign keys into one primary key are one fact, and
   * drawn as one trunk into the row they read as it; made to keep apart, the
   * third went round the far side of the table to find a way in of its own.
   */
  const hCommon: Array<string[] | undefined> = new Array(nx * ny);
  const vCommon: Array<string[] | undefined> = new Array(nx * ny);

  // ── One line at a time, shortest first ────────────────────────────────────
  const centre = (b: SceneBox) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
  const order = [...lines].sort((a, b) => {
    const span = (l: SceneLine) => Math.abs(centre(l.source).x - centre(l.target).x) + Math.abs(centre(l.source).y - centre(l.target).y);
    return span(a) - span(b) || (a.edge.id < b.edge.id ? -1 : 1);
  });
  const routes: Route[] = [];

  for (const line of order) {
    const { edge, source, target } = line;
    const exempt = new Set([source.id, target.id, `title:${source.id}`, `title:${target.id}`]);
    const free = (blockers: string[] | undefined) => !blockers || blockers.every((id) => exempt.has(id));
    const nodeOf = (id: string) => (id === source.id ? source.node : id === target.id ? target.node : boxNodes.get(id));
    // A mark on a box's edge stands in that box's own margin: its line is let out through it, and no further along it.
    const hosts = [source.node.attached?.to, target.node.attached?.to].filter((id): id is string => !!id);
    const letOut = (blockers: string[] | undefined) => !blockers || blockers.every((id) => exempt.has(id) || hosts.includes(id));
    const rows = [
      ...(edge.startField ? [`${source.id}\u0000${edge.startField}`] : []),
      ...(edge.endField ? [`${target.id}\u0000${edge.endField}`] : []),
    ];
    const kin = (common: string[] | undefined) => !!common && rows.some((row) => common.includes(row));
    const startRow = rowY(source, edge.startField, edge.start);
    const endRow = rowY(target, edge.endField, edge.end);
    const pinned = (a: EdgeAnchor | undefined) => (a && !a.auto ? a : undefined);
    // A table row leaves sideways, by the side asked for if one was.
    // What some kinds of line mean is the side they meet a box by (`heldSide`):
    // that side is not this router's to choose, though the place along it is.
    const sideOf = (which: "start" | "end") => pinned(edge[which])?.side ?? heldSideTo({ ...edge, source: source.id, target: target.id }, which, nodeOf);
    const [leaveBy, arriveBy] = [sideOf("start"), sideOf("end")];
    const startDirs = leaveBy ? [DIR_OF_SIDE[leaveBy]] : startRow !== undefined ? [0, 2] : [0, 1, 2, 3];
    // Arriving by a side is travelling the other way.
    const endDirs = (arriveBy ? [DIR_OF_SIDE[arriveBy]] : endRow !== undefined ? [0, 2] : [0, 1, 2, 3]).map((d) => (d + 2) % 4);
    // A pinned place along a side is a place to leave from, not the middle.
    const placeOf = (box: SceneBox, anchor: EdgeAnchor | undefined, row: number | undefined): Pt => {
      const mid = centre(box);
      if (row !== undefined) return { x: mid.x, y: row };
      const pin = pinned(anchor);
      if (!pin || pin.t === undefined) return mid;
      return horizontalSide(pin.side) ? { x: mid.x, y: box.y + box.h * pin.t } : { x: box.x + box.w * pin.t, y: mid.y };
    };
    const from = placeOf(source, edge.start, startRow);
    const to = placeOf(target, edge.end, endRow);
    const si = nearest(xs, from.x);
    const sj = nearest(ys, from.y);
    const ti = nearest(xs, to.x);
    const tj = nearest(ys, to.y);
    // A way back the arrangement drew over or under the flow keeps the side it
    // was given: which side was chosen with the other arcs, so that they nest.
    const hinted = !!edge.points?.length && !!edge.start?.auto && !!edge.end?.auto;
    // An arrangement whose sides are its picture (`keepSides`) may have given
    // one end a side and left the other to be found.
    const wished = (a: EdgeAnchor | undefined) => hinted || (!!opts.keepSides && !!a?.auto);
    const stubs = { start: stubOf(line, "start"), end: stubOf(line, "end") };
    // A label at an end has a straight run to stand on where there is room for one.
    const shorter = edge.labelAlign ? { start: stubOf(line, "start", false), end: stubOf(line, "end", false) } : undefined;

    // A* over (grid point, direction arrived by). Direction 4 is "just started".
    const keyOf = (i: number, j: number, d: number) => (j * nx + i) * 5 + d;
    const guess = (i: number, j: number) => Math.abs(xs[i]! - xs[ti]!) + Math.abs(ys[j]! - ys[tj]!);
    let goal = -1;
    /**
     * `reach` keeps the search to the part of the grid round the two boxes: on
     * a big canvas most lines are short, and looking for the way from one box
     * to its neighbour across every track of sixty others is where the time went.
     */
    const search = (leave: number[], arrive: number[], stubStart: Stub, stubEnd: Stub, reach: number) => {
      const loX = Math.min(source.x, target.x) - reach;
      const hiX = Math.max(source.x + source.w, target.x + target.w) + reach;
      const loY = Math.min(source.y, target.y) - reach;
      const hiY = Math.max(source.y + source.h, target.y + target.h) + reach;
      // A fresh search: what an earlier one found is forgotten by its stamp, not by clearing a million cells.
      stampNow += 1;
      const best = { get: (key: number) => (stamp[key] === stampNow ? bestCost[key]! : undefined), set: (key: number, value: number) => ((stamp[key] = stampNow), (bestCost[key] = value)) };
      const heap = new Heap();
      const startKey = keyOf(si, sj, 4);
      best.set(startKey, 0);
      cameFrom[startKey] = -1;
      heap.push(startKey, 0);
      goal = -1;
      while (heap.size) {
        const { key } = heap.pop();
        const d = key % 5;
        const cell = (key - d) / 5;
        const i = cell % nx;
        const j = (cell - i) / nx;
        const known = best.get(key)!;
        // Each (point, direction) is gone on from once. With the plain distance
        // as the guess that loses nothing; leaning harder, it is what keeps the
        // search from coming back to the same point again and again.
        if (done[key] === stampNow) continue;
        done[key] = stampNow;
        if (i === ti && j === tj && d !== 4 && arrive.includes(d)) {
          goal = key;
          return true;
        }
        const here = { x: xs[i]!, y: ys[j]! };
        const inSource = inside(here, source);
        const inTarget = inside(here, target);
        // In its own box, and for a stub's length outside it, a line runs
        // straight: it leaves square to a side and arrives square to one, with
        // room for its arrowhead and whatever marks its end.
        const noTurn = within(here, source, stubStart) || within(here, target, stubEnd);
        for (let nd = 0; nd < 4; nd += 1) {
          if (d !== 4 && nd === (d + 2) % 4) continue;
          if (d === 4 && !leave.includes(nd)) continue;
          const turning = d !== 4 && nd !== d;
          if (turning && noTurn) continue;
          const ni = i + DX[nd]!;
          const nj = j + DY[nd]!;
          if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
          const step = nd === 0 ? j * nx + i : nd === 2 ? j * nx + ni : nd === 1 ? j * nx + i : nj * nx + i;
          const along = nd === 0 || nd === 2;
          const next = { x: xs[ni]!, y: ys[nj]! };
          const blockers = along ? hBlock[step] : vBlock[step];
          if (!free(blockers)) {
            const atMark = hosts.length > 0 && ((within(here, source, stubStart, 1) && within(next, source, stubStart, 1)) || (within(here, target, stubEnd, 1) && within(next, target, stubEnd, 1)));
            if (!atMark || !letOut(blockers)) continue;
          }
          if (next.x < loX || next.x > hiX || next.y < loY || next.y > hiY) continue;
          // Into the target only by a way it may be arrived at, and never back into the source.
          if (inside(next, target) && !inTarget && !arrive.includes(nd)) continue;
          if (inside(next, source) && !inSource) continue;
          // And not on through the target: a line that has arrived has arrived.
          if (inTarget && !inside(next, target)) continue;
          const length = Math.abs(next.x - here.x) + Math.abs(next.y - here.y);
          // Beside its own box a line is on its way to a place along the side
          // that it hasn't been given yet: every line into a box arrives up the
          // middle here, and is moved off it after. Charging for the company
          // sent a line round three corners to avoid a neighbour it never meets.
          const atHome = (within(here, source, stubStart, 1) && within(next, source, stubStart, 1)) || (within(here, target, stubEnd, 1) && within(next, target, stubEnd, 1));
          const shared = !atHome && (along ? hUsed[step]! : vUsed[step]!) > 0 && !kin(along ? hCommon[step] : vCommon[step]);
          const hugging = !free(along ? hHug[step] : vHug[step]);
          // Passing straight over a line that runs the other way is a crossing.
          const cell2 = nj * nx + ni;
          const crosses = along
            ? nj > 0 && vUsed[(nj - 1) * nx + ni]! > 0 && vUsed[cell2]! > 0
            : ni > 0 && hUsed[nj * nx + ni - 1]! > 0 && hUsed[cell2]! > 0;
          const total = known + length * (shared ? SHARE : hugging ? HUG : 1) + (turning ? BEND : 0) + (crosses && !atHome ? CROSS : 0);
          const nextKey = keyOf(ni, nj, nd);
          if (done[nextKey] === stampNow || total >= (best.get(nextKey) ?? Infinity)) continue;
          best.set(nextKey, total);
          cameFrom[nextKey] = key;
          // A shade over the distance left, so of two ways as good the one nearer the end is followed first.
          heap.push(nextKey, total + guess(ni, nj) * eager);
        }
      }
      return false;
    };
    const hintStart = wished(edge.start) ? [DIR_OF_SIDE[edge.start!.side]].filter((d) => startDirs.includes(d)) : [];
    const hintEnd = wished(edge.end) ? [(DIR_OF_SIDE[edge.end!.side] + 2) % 4].filter((d) => endDirs.includes(d)) : [];
    type Try = [number[], number[], Stub, Stub];
    const asked = (leave: number[], arrive: number[]): Try[] => [
      [leave, arrive, stubs.start, stubs.end],
      ...(shorter ? [[leave, arrive, shorter.start, shorter.end] satisfies Try] : []),
    ];
    const wishes: Try[] = opts.keepSides
      ? hintStart.length || hintEnd.length
        ? asked(hintStart.length ? hintStart : startDirs, hintEnd.length ? hintEnd : endDirs)
        : []
      : hintStart.length && hintEnd.length
        ? asked(hintStart, hintEnd)
        : [];
    // Boxes that stand near each other share what room there is between them.
    const tight = tightGap(source, target, stubs);
    const halved = (stub: Stub): Stub => (tight ? { ...stub, [tight.along]: Math.min(stub[tight.along], tight.half - 1) } : stub);
    const near: Try[] = tight ? [[hintStart.length ? hintStart : startDirs, hintEnd.length ? hintEnd : endDirs, halved(stubs.start), halved(stubs.end)]] : [];
    // With everything asked for; then without the arrangement's sides; then
    // without the stubs, for boxes too close together to have room for one.
    // … and each first nearby, then anywhere.
    const tries: Try[] = [...near, ...wishes, ...asked(startDirs, endDirs), [startDirs, endDirs, NO_STUB, NO_STUB]];
    // Every way of asking nearby before any of them everywhere: a search that
    // fails has looked at every track it was allowed, and "everywhere" on a big
    // canvas is half a million of them. The arrangement's sides are a wish, and
    // are not gone looking for across the whole canvas.
    let found = false;
    for (const [leave, arrive, stubStart, stubEnd] of tries) {
      found = search(leave, arrive, stubStart, stubEnd, NEARBY);
      if (found) break;
    }
    for (const [leave, arrive, stubStart, stubEnd] of found ? [] : tries.slice(-2)) {
      found = search(leave, arrive, stubStart, stubEnd, Infinity);
      if (found) break;
    }
    if (!found) continue;

    // Back along the way it came, keeping the corners.
    const cells: Array<{ i: number; j: number }> = [];
    for (let key = goal; key >= 0; key = cameFrom[key]!) {
      const cell = (key - (key % 5)) / 5;
      cells.push({ i: cell % nx, j: (cell - (cell % nx)) / nx });
    }
    cells.reverse();
    for (let k = 0; k + 1 < cells.length; k += 1) {
      const a = cells[k]!;
      const b = cells[k + 1]!;
      const along = a.j === b.j;
      const step = along ? a.j * nx + Math.min(a.i, b.i) : Math.min(a.j, b.j) * nx + a.i;
      const used = along ? hUsed : vUsed;
      const common = along ? hCommon : vCommon;
      common[step] = used[step]! > 0 ? (common[step] ?? []).filter((row) => rows.includes(row)) : rows;
      used[step]! += 1;
    }
    const path: Pt[] = [];
    cells.forEach((cell, k) => {
      const p = { x: xs[cell.i]!, y: ys[cell.j]! };
      const prev = path[path.length - 1];
      const before = path[path.length - 2];
      if (k > 0 && prev && before && ((before.x === prev.x && prev.x === p.x) || (before.y === prev.y && prev.y === p.y))) path[path.length - 1] = p;
      else path.push(p);
    });
    if (path.length < 2) continue;
    // The ends are where the first and last runs cross their boxes' sides.
    const first = path[1]!;
    const startDir = first.x > path[0]!.x ? 0 : first.x < path[0]!.x ? 2 : first.y > path[0]!.y ? 1 : 3;
    const lastFrom = path[path.length - 2]!;
    const lastTo = path[path.length - 1]!;
    const endDir = lastTo.x > lastFrom.x ? 0 : lastTo.x < lastFrom.x ? 2 : lastTo.y > lastFrom.y ? 1 : 3;
    const startSide = SIDE_OF_DIR[startDir]!;
    const endSide = SIDE_OF_DIR[(endDir + 2) % 4]!;
    const onSide = (box: SceneBox, side: EdgeAnchorSide, p: Pt): Pt =>
      side === "right" ? { x: box.x + box.w, y: p.y } : side === "left" ? { x: box.x, y: p.y } : side === "bottom" ? { x: p.x, y: box.y + box.h } : { x: p.x, y: box.y };
    path[0] = onSide(source, startSide, path[0]!);
    path[path.length - 1] = onSide(target, endSide, lastTo);
    routes.push({
      line,
      pts: path,
      startSide,
      endSide,
      startFixed: startRow !== undefined || pinned(edge.start)?.t !== undefined,
      endFixed: endRow !== undefined || pinned(edge.end)?.t !== undefined,
      rows,
    });
  }
  if (!routes.length) return doc;

  // Tracks first: an end's place along its side follows from how far out its
  // line turns, and two lines on one track turn at the same distance until
  // they have been set side by side.
  spreadTracks(routes, obstacles);
  spreadPorts(routes);
  tidyCorners(routes, obstacles);
  for (const route of routes) route.pts = squared(route.pts);
  uncrossPorts(routes);
  for (const route of routes) route.pts = squared(route.pts);
  clearOfPortRuns(routes, obstacles);
  for (const route of routes) route.pts = squared(route.pts);

  // ── As the document says it ───────────────────────────────────────────────
  const change = new Map<string, (edge: DiagramEdge) => DiagramEdge>();
  for (const route of routes) {
    const { line, pts } = route;
    const tOf = (box: SceneBox, side: EdgeAnchorSide, p: Pt) => {
      const t = horizontalSide(side) ? (p.y - box.y) / box.h : (p.x - box.x) / box.w;
      return Math.round(Math.min(0.97, Math.max(0.03, t)) * 10000) / 10000;
    };
    const anchor = (box: SceneBox, side: EdgeAnchorSide, p: Pt, fixed: boolean, was: EdgeAnchor | undefined): EdgeAnchor =>
      // A pin keeps what it says; a row finds its own height, and only needs the side.
      was && !was.auto ? was : fixed ? { side, auto: true } : { side, t: tOf(box, side, p), auto: true };
    const start = anchor(line.source, route.startSide, pts[0]!, route.startFixed, line.edge.start);
    const end = anchor(line.target, route.endSide, pts[pts.length - 1]!, route.endFixed, line.edge.end);
    const points = pts.slice(1, -1).map((p): [number, number] => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]);
    change.set(line.edge.id, (e) => {
      const { start: _s, end: _e, points: _p, ...rest } = e;
      return { ...rest, start, end, ...(points.length ? { points } : {}) };
    });
  }
  return { ...doc, edges: doc.edges.map((e) => change.get(e.id)?.(e) ?? e) };
}

/**
 * The same line with nothing in it that isn't a corner: no point twice, none
 * in the middle of a straight run, and no spike — a run that goes out past
 * its corner and comes back, which is what moving two near tracks apart can
 * leave behind.
 */
function squared(pts: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.5 && Math.abs(last.y - p.y) < 0.5) continue;
    const before = out[out.length - 2];
    if (last && before) {
      const inLine = (Math.abs(before.x - last.x) < 0.5 && Math.abs(last.x - p.x) < 0.5) || (Math.abs(before.y - last.y) < 0.5 && Math.abs(last.y - p.y) < 0.5);
      // In line with the two before it, the middle one is no corner — whether the run carries on or doubles back.
      if (inLine && out.length > 1) {
        out[out.length - 1] = p;
        continue;
      }
    }
    out.push(p);
  }
  return out;
}

/** A route's end as the port step sees it. */
interface PortEnd {
  route: Route;
  which: "start" | "end";
  box: SceneBox;
  side: EdgeAnchorSide;
}

/**
 * Give the ends that share a side places along it. The order is the one that
 * keeps them from crossing on the way out: those that turn back along the
 * side first (the nearest turn outermost), then those that run straight on,
 * then those that turn the other way (the nearest turn outermost again).
 */
function spreadPorts(routes: Route[]): void {
  const groups = new Map<string, PortEnd[]>();
  for (const route of routes) {
    const add = (which: "start" | "end") => {
      if (which === "start" ? route.startFixed : route.endFixed) return;
      const box = which === "start" ? route.line.source : route.line.target;
      if (isPointedShape(KIND_SHAPES[box.node.kind as string])) return; // a decision's branches leave by its points
      const side = which === "start" ? route.startSide : route.endSide;
      const key = `${box.id}|${side}`;
      const list = groups.get(key);
      const end = { route, which, box, side };
      if (list) list.push(end);
      else groups.set(key, [end]);
    };
    add("start");
    add("end");
  }

  /** The run out of the box, and the corner it ends at, seen from this end. */
  const outward = (end: PortEnd) => {
    const pts = end.which === "start" ? end.route.pts : [...end.route.pts].reverse();
    const across = horizontalSide(end.side);
    const port = pts[0]!;
    const corner = pts[1]!;
    const after = pts[2];
    const reach = across ? Math.abs(corner.x - port.x) : Math.abs(corner.y - port.y);
    const turn = !after ? 0 : Math.sign(across ? after.y - corner.y : after.x - corner.x);
    const far = pts[pts.length - 1]!;
    return { turn, reach, far: across ? far.y : far.x };
  };

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const { box, side } = group[0]!;
    const across = horizontalSide(side);
    const length = across ? box.h : box.w;
    const origin = across ? box.y : box.x;
    // A pill's ends are round: a line onto the top of one, near its end, lands on the curve.
    const round = !across && KIND_SHAPES[box.node.kind as string] === "pipe" ? box.h / 2 : 0;
    const inset = Math.max(PORT_INSET, round);
    const usable = Math.max(0, length - inset * 2);
    const ordered = group
      .map((end) => ({ end, ...outward(end) }))
      .sort((a, b) => a.turn - b.turn || (a.turn < 0 ? a.reach - b.reach : a.turn > 0 ? b.reach - a.reach : a.far - b.far) || (a.end.route.line.edge.id < b.end.route.line.edge.id ? -1 : 1));
    // Further apart where an end has a badge, or words standing by the box.
    const offsets = endOffsets(ordered.map(({ end }) => roomOfEnd(end.route.line, end.which, side)), PORT_PITCH, usable);
    const total = offsets[offsets.length - 1]!;
    let first = origin + length / 2 - total / 2;
    // A line running straight across to a box level with this one stays in the
    // middle, and the rest sit round it: moved, it would need a jog to arrive.
    const straight = ordered.findIndex((o) => o.end.route.pts.length === 2);
    if (straight >= 0) {
      const wanted = origin + length / 2 - offsets[straight]!;
      first = Math.min(origin + length - inset - total, Math.max(origin + inset, wanted));
      if (total > usable) first = origin + length / 2 - total / 2;
    }
    ordered.forEach(({ end }, i) => {
      const at = Math.round(first + offsets[i]!);
      const pts = end.route.pts;
      // The run out of the box moves with its port: both its points share the place along the side.
      const [port, corner] = end.which === "start" ? [pts[0]!, pts[1]!] : [pts[pts.length - 1]!, pts[pts.length - 2]!];
      if (across) {
        port.y = at;
        if (pts.length > 2) corner.y = at;
      } else {
        port.x = at;
        if (pts.length > 2) corner.x = at;
      }
    });
  }

  // A straight line whose two ends were given different places needs a step in
  // the middle to stay square: out, across the middle of the gap, and in.
  for (const route of routes) {
    if (route.pts.length !== 2) continue;
    const [a, b] = route.pts as [Pt, Pt];
    const across = horizontalSide(route.startSide);
    if (across ? Math.abs(a.y - b.y) < 0.5 : Math.abs(a.x - b.x) < 0.5) continue;
    if (across) {
      // Where neither end is held to its place, one height serves both.
      if (!route.endFixed && Math.abs(a.y - b.y) <= PORT_PITCH && a.y > route.line.target.y + PORT_INSET && a.y < route.line.target.y + route.line.target.h - PORT_INSET) {
        b.y = a.y;
        continue;
      }
      const mid = (a.x + b.x) / 2;
      route.pts = [a, { x: mid, y: a.y }, { x: mid, y: b.y }, b];
    } else {
      if (!route.endFixed && Math.abs(a.x - b.x) <= PORT_PITCH && a.x > route.line.target.x + PORT_INSET && a.x < route.line.target.x + route.line.target.w - PORT_INSET) {
        b.x = a.x;
        continue;
      }
      const mid = (a.y + b.y) / 2;
      route.pts = [a, { x: a.x, y: mid }, { x: b.x, y: mid }, b];
    }
  }
}

/** Runs on one track nearer end to end than this are drawn apart, as if they overlapped. */
const TOUCHING = 28;

/** How many times two square routes cross. */
function crossings(a: readonly Pt[], b: readonly Pt[]): number {
  let n = 0;
  for (let i = 0; i + 1 < a.length; i += 1) {
    for (let j = 0; j + 1 < b.length; j += 1) {
      const [p, q, r, t] = [a[i]!, a[i + 1]!, b[j]!, b[j + 1]!];
      const pFlat = Math.abs(p.y - q.y) < 0.5;
      const rFlat = Math.abs(r.y - t.y) < 0.5;
      if (pFlat === rFlat) continue;
      const [flatA, flatB, upA, upB] = pFlat ? [p, q, r, t] : [r, t, p, q];
      const x = upA.x;
      const y = flatA.y;
      if (x > Math.min(flatA.x, flatB.x) + 0.5 && x < Math.max(flatA.x, flatB.x) - 0.5 && y > Math.min(upA.y, upB.y) + 0.5 && y < Math.max(upA.y, upB.y) - 0.5) n += 1;
    }
  }
  return n;
}

/**
 * Trade places between two ends on one side where that takes a crossing out.
 * The places were dealt by how each line set off; what the lines do further
 * on — a track moved over, a staircase straightened — can leave two
 * neighbours crossing right at the box for want of swapping them.
 */
function uncrossPorts(routes: Route[]): void {
  const groups = new Map<string, PortEnd[]>();
  for (const route of routes) {
    for (const which of ["start", "end"] as const) {
      if (which === "start" ? route.startFixed : route.endFixed) continue;
      if (route.pts.length < 3) continue; // a straight line's place is its other end's too
      const box = which === "start" ? route.line.source : route.line.target;
      if (isPointedShape(KIND_SHAPES[box.node.kind as string])) continue;
      const side = which === "start" ? route.startSide : route.endSide;
      const key = `${box.id}|${side}`;
      const list = groups.get(key);
      const end = { route, which, box, side };
      if (list) list.push(end);
      else groups.set(key, [end]);
    }
  }
  const placeOf = (end: PortEnd) => {
    const port = end.which === "start" ? end.route.pts[0]! : end.route.pts[end.route.pts.length - 1]!;
    return horizontalSide(end.side) ? port.y : port.x;
  };
  const setPlace = (end: PortEnd, at: number) => {
    const pts = end.route.pts;
    const [port, corner] = end.which === "start" ? [pts[0]!, pts[1]!] : [pts[pts.length - 1]!, pts[pts.length - 2]!];
    if (horizontalSide(end.side)) port.y = corner.y = at;
    else port.x = corner.x = at;
  };
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const all = () => {
      let n = 0;
      for (let i = 0; i < group.length; i += 1) for (let j = i + 1; j < group.length; j += 1) n += crossings(group[i]!.route.pts, group[j]!.route.pts);
      return n;
    };
    for (let pass = 0; pass < group.length; pass += 1) {
      let swapped = false;
      group.sort((a, b) => placeOf(a) - placeOf(b));
      for (let i = 0; i + 1 < group.length; i += 1) {
        const [a, b] = [group[i]!, group[i + 1]!];
        // The same line at both its ends (a loop back to the box) has nothing to trade.
        if (a.route === b.route) continue;
        const before = all();
        if (!before) return;
        const [pa, pb] = [placeOf(a), placeOf(b)];
        setPlace(a, pb);
        setPlace(b, pa);
        if (all() < before) {
          swapped = true;
          [group[i], group[i + 1]] = [b, a];
        } else {
          setPlace(a, pa);
          setPlace(b, pb);
        }
      }
      if (!swapped) break;
    }
  }
}

/** A step shorter than this between two runs the same way is a jog, not a route. */
const JOG = 60;

/**
 * Take out the small steps the grid and the ports leave behind.
 *
 * A line is routed up the middle of a box's side and then given its own
 * place along it, and the difference shows as a step a few pixels long just
 * before the box. And where the cheapest way down a grid was a staircase, two
 * short runs do what one corner would. Both read as a line somebody nearly
 * got straight.
 */
function tidyCorners(routes: Route[], obstacles: readonly Obstacle[]): void {
  const clearOf = (route: Route, a: Pt, b: Pt) => {
    const own = new Set([route.line.source.id, route.line.target.id, `title:${route.line.source.id}`, `title:${route.line.target.id}`]);
    const run: Rect = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
    const pad = NEAR - 2;
    return !obstacles.some((o) => !own.has(o.id) && run.x < o.x + o.w + pad && run.x + run.w > o.x - pad && run.y < o.y + o.h + pad && run.y + run.h > o.y - pad);
  };
  /** Every place taken along each side, so an end moved to line up doesn't land on another. */
  const taken = new Map<string, number[]>();
  const sideKey = (route: Route, which: "start" | "end") => `${(which === "start" ? route.line.source : route.line.target).id}|${which === "start" ? route.startSide : route.endSide}`;
  const placeOf = (route: Route, which: "start" | "end") => {
    const port = which === "start" ? route.pts[0]! : route.pts[route.pts.length - 1]!;
    return horizontalSide(which === "start" ? route.startSide : route.endSide) ? port.y : port.x;
  };
  for (const route of routes) {
    for (const which of ["start", "end"] as const) {
      const list = taken.get(sideKey(route, which)) ?? [];
      list.push(placeOf(route, which));
      taken.set(sideKey(route, which), list);
    }
  }

  for (const route of routes) {
    // An end's step: out of the box, a short way along it, and on the same way as before.
    for (const which of ["start", "end"] as const) {
      if (which === "start" ? route.startFixed : route.endFixed) continue;
      if (route.pts.length < 4) continue;
      const pts = which === "start" ? route.pts : [...route.pts].reverse();
      const box = which === "start" ? route.line.source : route.line.target;
      if (isPointedShape(KIND_SHAPES[box.node.kind as string])) continue;
      const side = which === "start" ? route.startSide : route.endSide;
      const across = horizontalSide(side);
      const [port, a, b] = [pts[0]!, pts[1]!, pts[2]!];
      const step = across ? Math.abs(b.y - a.y) : Math.abs(b.x - a.x);
      const wanted = across ? b.y : b.x;
      const origin = across ? box.y : box.x;
      const length = across ? box.h : box.w;
      if (step < 0.5 || step > JOG) continue;
      // The run after the step has to carry on the way the line left: a Z, not a U.
      const onward = pts[3]!;
      const out = across ? Math.sign(a.x - port.x) : Math.sign(a.y - port.y);
      const then = across ? Math.sign(onward.x - b.x) : Math.sign(onward.y - b.y);
      if (then !== out || (across ? Math.abs(onward.y - b.y) > 0.5 : Math.abs(onward.x - b.x) > 0.5)) continue;
      if (wanted < origin + PORT_INSET || wanted > origin + length - PORT_INSET) continue;
      const others = taken.get(sideKey(route, which))!;
      const was = across ? port.y : port.x;
      if (others.some((place) => place !== was && Math.abs(place - wanted) < TRACK_PITCH - 2)) continue;
      const moved = across ? { x: port.x, y: wanted } : { x: wanted, y: port.y };
      if (!clearOf(route, moved, onward)) continue;
      others[others.indexOf(was)] = wanted;
      const straightened = [moved, ...pts.slice(3)];
      route.pts = which === "start" ? straightened : straightened.reverse();
    }

    // A staircase: two short runs where one corner would do.
    for (let guard = 0; guard < 8; guard += 1) {
      let changed = false;
      const pts = route.pts;
      for (let k = 0; k + 4 < pts.length; k += 1) {
        const [p0, p1, p2, p3, p4] = [pts[k]!, pts[k + 1]!, pts[k + 2]!, pts[k + 3]!, pts[k + 4]!];
        const firstAcross = Math.abs(p0.y - p1.y) < 0.5;
        const sameWay = firstAcross
          ? Math.sign(p1.x - p0.x) === Math.sign(p3.x - p2.x) && Math.sign(p2.y - p1.y) === Math.sign(p4.y - p3.y)
          : Math.sign(p1.y - p0.y) === Math.sign(p3.y - p2.y) && Math.sign(p2.x - p1.x) === Math.sign(p4.x - p3.x);
        if (!sameWay) continue;
        const middle = Math.min(Math.abs(p2.x - p1.x) + Math.abs(p2.y - p1.y), Math.abs(p3.x - p2.x) + Math.abs(p3.y - p2.y));
        if (middle > JOG) continue;
        const corner = firstAcross ? { x: p4.x, y: p0.y } : { x: p0.x, y: p4.y };
        if (!clearOf(route, p0, corner) || !clearOf(route, corner, p4)) continue;
        route.pts = [...pts.slice(0, k + 1), corner, ...pts.slice(k + 4)];
        changed = true;
        break;
      }
      if (!changed) break;
    }
  }
}

/**
 * Set runs that share a track side by side. Only the runs between corners:
 * the one out of a box and the one into a box are placed by their ports.
 */
function spreadTracks(routes: Route[], obstacles: readonly Obstacle[]): void {
  interface Run {
    route: Route;
    /** Index of the run's first point in `route.pts`. */
    at: number;
    vertical: boolean;
    track: number;
    from: number;
    to: number;
    /** Which way its neighbours lead: both back, one each way, both on. */
    lean: number;
  }
  const runs: Run[] = [];
  for (const route of routes) {
    const pts = route.pts;
    for (let k = 1; k + 2 < pts.length; k += 1) {
      const a = pts[k]!;
      const b = pts[k + 1]!;
      const vertical = Math.abs(a.x - b.x) < 0.5;
      const before = pts[k - 1]!;
      const after = pts[k + 2]!;
      runs.push({
        route,
        at: k,
        vertical,
        track: vertical ? a.x : a.y,
        from: vertical ? Math.min(a.y, b.y) : Math.min(a.x, b.x),
        to: vertical ? Math.max(a.y, b.y) : Math.max(a.x, b.x),
        lean: vertical ? Math.sign(before.x - a.x) + Math.sign(after.x - a.x) : Math.sign(before.y - a.y) + Math.sign(after.y - a.y),
      });
    }
  }
  // Keys into one row are one trunk: runs of theirs a few pixels apart, where
  // two tracks happened to lie close, are one run drawn twice.
  for (const run of runs) {
    if (!run.route.rows.length) continue;
    for (const other of runs) {
      if (other === run || other.vertical !== run.vertical || other.route === run.route) continue;
      if (Math.abs(other.track - run.track) > TRACK_PITCH || Math.abs(other.track - run.track) < 0.5) continue;
      if (other.to < run.from || other.from > run.to) continue;
      if (!run.route.rows.some((row) => other.route.rows.includes(row))) continue;
      const a = other.route.pts[other.at]!;
      const b = other.route.pts[other.at + 1]!;
      if (run.vertical) a.x = b.x = run.track;
      else a.y = b.y = run.track;
      other.track = run.track;
    }
  }
  const byTrack = new Map<string, Run[]>();
  for (const run of runs) {
    const key = `${run.vertical ? "v" : "h"}${Math.round(run.track)}`;
    const list = byTrack.get(key);
    if (list) list.push(run);
    else byTrack.set(key, [run]);
  }
  for (const list of byTrack.values()) {
    if (list.length < 2) continue;
    list.sort((a, b) => a.from - b.from);
    // Runs that overlap, directly or through another, are one bundle.
    const bundles: Run[][] = [];
    let reach = -Infinity;
    for (const run of list) {
      // Or all but: two runs end to end on one track, a hand's width apart, read as one line with a gap in it.
      if (run.from < reach + TOUCHING && bundles.length) bundles[bundles.length - 1]!.push(run);
      else bundles.push([run]);
      reach = Math.max(reach, run.to);
    }
    for (const bundle of bundles) {
      if (bundle.length < 2) continue;
      // Keys into one row are one trunk, and stay one.
      if (bundle[0]!.route.rows.some((row) => bundle.every((run) => run.route.rows.includes(row)))) continue;
      const { vertical, track } = bundle[0]!;
      const from = Math.min(...bundle.map((r) => r.from));
      const to = Math.max(...bundle.map((r) => r.to));
      // The room there is: out to the nearest box either side of the track.
      let low = -Infinity;
      let high = Infinity;
      for (const o of obstacles) {
        const [oFrom, oTo, oLow, oHigh] = vertical ? [o.y, o.y + o.h, o.x, o.x + o.w] : [o.x, o.x + o.w, o.y, o.y + o.h];
        if (oTo < from || oFrom > to) continue;
        if (oHigh <= track) low = Math.max(low, oHigh);
        else if (oLow >= track) high = Math.min(high, oLow);
      }
      // Side by side in the room there is, which is often all on one side: a
      // track beside a box has the box on one hand and the open canvas on the other.
      const floor = low + NEAR - 2;
      const ceiling = high - (NEAR - 2);
      const width = Math.min(ceiling - floor, TRACK_PITCH * (bundle.length - 1));
      if (!(width > 0)) continue;
      const pitch = width / (bundle.length - 1);
      if (pitch < 4) continue;
      const first = Math.min(ceiling - width, Math.max(floor, track - width / 2));
      // Those whose neighbours lead back sit on that side, so they need not cross the rest to get there.
      bundle.sort((a, b) => a.lean - b.lean || a.from - b.from || (a.route.line.edge.id < b.route.line.edge.id ? -1 : 1));
      bundle.forEach((run, i) => {
        const moved = Math.round(first + i * pitch);
        const pts = run.route.pts;
        const a = pts[run.at]!;
        const b = pts[run.at + 1]!;
        // Not past the corner before or after: a run moved beyond the end of
        // its neighbour turns that neighbour round, and leaves a spike.
        const before = pts[run.at - 1]!;
        const after = pts[run.at + 2]!;
        const keeps = (from: Pt, corner: Pt) => {
          const was = vertical ? Math.sign(corner.x - from.x) : Math.sign(corner.y - from.y);
          const now = vertical ? Math.sign(moved - from.x) : Math.sign(moved - from.y);
          return was === 0 || was === now;
        };
        if (!keeps(before, a) || !keeps(after, b)) return;
        if (vertical) a.x = b.x = moved;
        else a.y = b.y = moved;
      });
    }
  }

}

/**
 * Move a run between corners off a run out of a box that it sits right
 * beside. Done last, once every end has its place.
 */
function clearOfPortRuns(routes: Route[], obstacles: readonly Obstacle[]): void {
  const runs: Array<{ route: Route; at: number; vertical: boolean; from: number; to: number }> = [];
  for (const route of routes) {
    const pts = route.pts;
    for (let k = 1; k + 2 < pts.length; k += 1) {
      const a = pts[k]!;
      const b = pts[k + 1]!;
      const vertical = Math.abs(a.x - b.x) < 0.5;
      runs.push({ route, at: k, vertical, from: vertical ? Math.min(a.y, b.y) : Math.min(a.x, b.x), to: vertical ? Math.max(a.y, b.y) : Math.max(a.x, b.x) });
    }
  }

  // The run out of a box is where its port put it and cannot move; the other can, and
  // two connectors seven pixels apart for the length of a box are one fat line.
  const fixed: Array<{ vertical: boolean; track: number; from: number; to: number; route: Route }> = [];
  for (const route of routes) {
    const pts = route.pts;
    if (pts.length < 2) continue;
    for (const k of new Set([0, pts.length - 2])) {
      const a = pts[k]!;
      const b = pts[k + 1]!;
      const vertical = Math.abs(a.x - b.x) < 0.5;
      fixed.push({ vertical, track: vertical ? a.x : a.y, from: vertical ? Math.min(a.y, b.y) : Math.min(a.x, b.x), to: vertical ? Math.max(a.y, b.y) : Math.max(a.x, b.x), route });
    }
  }
  for (const run of runs) {
    const pts = run.route.pts;
    const a = pts[run.at]!;
    const b = pts[run.at + 1]!;
    const track = run.vertical ? a.x : a.y;
    const near = fixed.find((f) => f.route !== run.route && f.vertical === run.vertical && Math.abs(f.track - track) < TRACK_PITCH - 1 && f.from < run.to - 4 && f.to > run.from + 4 && !f.route.rows.some((row) => run.route.rows.includes(row)));
    if (!near) continue;
    const before = pts[run.at - 1]!;
    const after = pts[run.at + 2]!;
    for (const way of track >= near.track ? [1, -1] : [-1, 1]) {
      const moved = Math.round(near.track + way * TRACK_PITCH);
      const keeps = (from: Pt, corner: Pt) => {
        const was = run.vertical ? Math.sign(corner.x - from.x) : Math.sign(corner.y - from.y);
        const now = run.vertical ? Math.sign(moved - from.x) : Math.sign(moved - from.y);
        return was === 0 || was === now;
      };
      if (!keeps(before, a) || !keeps(after, b)) continue;
      const clear = !obstacles.some((o) => {
        if (o.id === run.route.line.source.id || o.id === run.route.line.target.id) return false;
        const [oFrom, oTo, oLow, oHigh] = run.vertical ? [o.y, o.y + o.h, o.x, o.x + o.w] : [o.x, o.x + o.w, o.y, o.y + o.h];
        return oTo > run.from && oFrom < run.to && moved > oLow - (NEAR - 2) && moved < oHigh + (NEAR - 2);
      });
      if (!clear) continue;
      if (run.vertical) a.x = b.x = moved;
      else a.y = b.y = moved;
      break;
    }
  }
}

/** For tests and the linter's curiosity: whether a canvas has anything for this router. */
export function hasOrthogonalLines(doc: DiagramTemplate, scene: Scene): boolean {
  const routing = resolveRouting(doc.meta?.routing);
  return scene.lines.some((line) => routable(line, routing));
}
