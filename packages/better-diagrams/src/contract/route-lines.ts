/**
 * route-lines.ts — lines and their words, once the boxes have settled.
 *
 * Placement leaves two things only the finished picture can answer: a line that
 * still has to pass a box on its way, and a label sitting on something. Both
 * are solved here with the document's own vocabulary — waypoints and `labelT`
 * — so the result is ordinary data: every exporter draws it, a person can drag
 * it, and Clear routes removes it.
 *
 * A line with a clear run keeps no waypoints at all, so it goes on floating as
 * its boxes move. A route is added only where the drawn line would hit a box.
 */
import { withHeldSides } from "./relations";
import { WIDE_SIDE, edgeGeometryFor, endSides, type Box } from "./geometry";
import {
  boundsOf,
  crossingsBetween,
  straddles,
  buildScene,
  edgeWordsRect,
  polylineHitsRect,
  rectsOverlap,
  sampleGeometry,
  type Rect,
  roomOfEnd,
  titleRect,
  zoneTitleRect,
  type Scene,
  type SceneBox,
  type SceneLine,
} from "./layout-lint";
import { CONTAINER_KINDS, fieldAnchors, KIND_SHAPES, resolveRouting, runsThrough, type DiagramEdge, type DiagramTemplate, type EdgeAnchor, type EdgeAnchorSide, type EdgeRouting } from "./schema";
import { routeOrthogonal } from "./route-orthogonal";
import { endOffsets, stepBetween } from "./line-ends";
import { isDiamondShape, isPointedShape } from "./shapes";
import { isotonic } from "./isotonic";
import { cardParentIdsOf } from "./layout-frames";
import { aimedOnChart } from "./charts";
import { retraceTrees } from "./trees";
import { hasAssigneeStrip } from "./tasks";
import { approxTextWidth } from "./text";

type Pt = { x: number; y: number };

export interface SettleOptions {
  containerKinds?: readonly string[];
  frames?: "root" | "all" | { drill: string };
  /** Leave words where they are. */
  keepWords?: boolean;
  /**
   * Keep a line between table rows close to what it goes round. One bend reads
   * as one stroke, but a line from a row leaves its table sideways, and to clear
   * a table standing right beside it the bend has to be far out: a swing down
   * the page and back. There, a way round by the table's corners is taken if it
   * is plainly shorter and crosses no more lines.
   */
  tight?: boolean;
  /**
   * One of several pictures being compared, not the one to keep: right-angle
   * connectors are left to the general steps, which is enough to tell a good
   * arrangement from a bad one and a hundredth of the work. Whoever compares
   * settles the winner again without this.
   */
  draft?: boolean;
  /**
   * The sides the arrangement gave each line (`auto`) are where a right-angle
   * connector is first tried, whether or not the arrangement drew the way
   * between them. For an arrangement whose sides are its picture: in
   * swimlanes, which point of a gateway a branch leaves by says which lane it
   * is going to.
   */
  keepSides?: boolean;
}

/**
 * How much routing a canvas gets: offending lines × boxes on the canvas. A route
 * is a visibility graph over the boxes nearby, so this is what its cost grows
 * with. Past the first figure a route takes the first clean way through instead
 * of hunting for the middle of the gap; past the second, the boxes are the problem
 * and no amount of routing will make a picture of it. Keeps Tidy on a very large
 * model about the boxes, and quick.
 */
const MAX_TITLE_DETOUR = 1.15;
const ROUTE_POLISH_BUDGET = 500;
const ROUTE_BUDGET = 6000;
/** Past this far from anything, a route is clear enough, and moving it further gains nothing. */
const CLEARANCE_HORIZON = 80;

/** Give every line a clear way through, and every label a clear place to sit. */
export function settleLines(template: DiagramTemplate, opts: SettleOptions = {}): DiagramTemplate {
  return retraceTrees(settled(template, opts), opts.containerKinds ?? CONTAINER_KINDS);
}

function settled(template: DiagramTemplate, opts: SettleOptions): DiagramTemplate {
  const frames = opts.frames ?? "root";
  const canvases: Array<string | null> =
    frames === "root"
      ? [null]
      : frames === "all"
        ? [null, ...cardParentIdsOf(template, opts.containerKinds)]
        : [frames.drill];
  let doc = template;
  for (const frame of canvases) {
    // Right-angle connectors have a router of their own: runs on tracks, a
    // place for each end, runs that share a track set side by side. What it
    // leaves alone (a canvas too large, a line of another style, one somebody
    // routed by hand) goes through the general steps below as before.
    const before = new Map(doc.edges.map((e) => [e.id, e]));
    if (!opts.draft) doc = routeOrthogonal(doc, frame, opts);
    // Their ends have their places, which their first and last runs were drawn from.
    const squared = new Set(doc.edges.filter((e) => before.get(e.id) !== e).map((e) => e.id));
    doc = routeCanvas(doc, frame, opts);
    doc = spreadEnds(doc, frame, opts, squared);
    // Giving lines their own places can walk one into a box it was only just
    // clearing, so what that broke gets a route of its own.
    doc = routeCanvas(doc, frame, opts);
    doc = turnLoops(doc, frame, opts);
    if (!opts.keepWords) doc = placeWords(doc, frame, opts);
  }
  return doc;
}

/**
 * Change how a document's lines are drawn, and route them for it.
 *
 * A route is made for a style: corners for right-angle connectors, a point or
 * two to bend round for curves. Drawn in the other style it is a different
 * line — a curve wandering through four corners, an elbow guessed either side
 * of a point meant to be swept past. So the lines an arrangement routed (both
 * sides its own choice) are routed again; a line somebody drew by hand, or
 * pinned a side of, keeps what they gave it.
 */
export function restyleLines(template: DiagramTemplate, routing: EdgeRouting, opts: SettleOptions = {}): DiagramTemplate {
  const was = resolveRouting(template.meta?.routing);
  const doc: DiagramTemplate = { ...template, meta: { ...template.meta, routing } };
  if (was === routing || (was !== "orthogonal" && routing !== "orthogonal")) return doc;
  const placed = (a: EdgeAnchor | undefined) => !!a && a.auto === true && !a.through;
  const boxes = new Map(doc.nodes.map((n) => [n.id, n]));
  const freed: DiagramTemplate = {
    ...doc,
    edges: doc.edges.map((e) => {
      if (e.routing || !e.points?.length || !placed(e.start) || !placed(e.end)) return e;
      const { points: _points, start: _start, end: _end, ...rest } = e;
      return withHeldSides(rest, boxes);
    }),
  };
  return settleLines(freed, { ...opts, keepWords: true });
}

/** Past this many boxes and lines a moved box's connectors are let go, not routed again: see `rerouteAfterMove`. */
const REROUTE_PAST = 90;

/**
 * Put right the right-angle connectors of boxes that were just moved.
 *
 * A routed connector is corners at fixed places on the canvas. Move one of
 * its boxes and the corners stay where they were: still joined up, by way of
 * wherever the box used to be. So the connectors an arrangement routed — never
 * one somebody drew by hand, or pinned a side of — that touch a moved box
 * forget their route, and the canvas's right-angle connectors are routed
 * again. The others had sides of their own already, which the router takes as
 * a wish, so what did not move mostly stays as it was.
 *
 * On a very large canvas, where routing takes seconds, the moved connectors
 * are only let go: they float as connectors did before they were routed, and
 * the next Tidy routes them. Curved and straight lines are not touched, and a
 * document with nothing to do comes back as itself.
 */
export function rerouteAfterMove(template: DiagramTemplate, moved: Iterable<string>, opts: SettleOptions = {}): DiagramTemplate {
  const routing = resolveRouting(template.meta?.routing);
  const parentOf = new Map(template.nodes.map((n) => [n.id, n.parentId ?? null]));
  const movedIds = new Set(moved);
  const onEdge = new Map(template.nodes.flatMap((n) => (n.attached ? [[n.id, n.attached.to] as const] : [])));
  // What is inside a moved group moved with it, and what is on a moved box's edge.
  const carried = (id: string): boolean => {
    if (movedIds.has(onEdge.get(id) ?? "")) return true;
    const guard = new Set<string>();
    for (let at: string | null = id; at && !guard.has(at); at = parentOf.get(at) ?? null) {
      if (movedIds.has(at)) return true;
      guard.add(at);
    }
    return false;
  };
  const placed = (a: EdgeAnchor | undefined) => !a || (a.auto === true && !a.through);
  const stale = (e: DiagramEdge) =>
    // A loop on one box goes where the box goes.
    e.source !== e.target && (e.routing ?? routing) === "orthogonal" && placed(e.start) && placed(e.end) && !!(e.points?.length || e.start || e.end) && (carried(e.source) || carried(e.target));
  const containerKinds = opts.containerKinds ?? CONTAINER_KINDS;
  if (!template.edges.some(stale)) return retraceTrees(template, containerKinds);
  const boxes = new Map(template.nodes.map((n) => [n.id, n]));
  const freed: DiagramTemplate = {
    ...template,
    edges: template.edges.map((e) => {
      if (!stale(e)) return e;
      const { points: _points, start: _start, end: _end, ...rest } = e;
      return withHeldSides(rest, boxes);
    }),
  };
  if (template.nodes.length + template.edges.length > REROUTE_PAST) return retraceTrees(freed, containerKinds);
  const frames = opts.frames ?? "root";
  const canvases: Array<string | null> =
    frames === "root" ? [null] : frames === "all" ? [null, ...cardParentIdsOf(template, opts.containerKinds)] : [frames.drill];
  let doc = freed;
  for (const frame of canvases) doc = routeOrthogonal(doc, frame, opts);
  return retraceTrees(doc, containerKinds);
}

function withEdges(
  doc: DiagramTemplate,
  change: ReadonlyMap<string, (edge: DiagramEdge) => DiagramEdge>,
): DiagramTemplate {
  if (!change.size) return doc;
  const edges = doc.edges.map((e) => change.get(e.id)?.(e) ?? e);
  return edges.every((e, i) => e === doc.edges[i]) ? doc : { ...doc, edges };
}

// ─── Loops ──────────────────────────────────────────────────────────────────

/** The places a loop on one box can stand, the one it takes of itself first. */
const LOOP_PLACES: ReadonlyArray<readonly [EdgeAnchorSide, EdgeAnchorSide]> = [
  ["right", "top"],
  ["top", "top"],
  ["left", "top"],
  ["right", "bottom"],
  ["bottom", "bottom"],
  ["left", "bottom"],
  ["right", "right"],
  ["left", "left"],
];
/** A loop end this near another line's end reads as the same line. */
const LOOP_CLEAR = 10;

/**
 * A loop on one box stands at its top right corner, unless something is there:
 * then at the freest of the other corners and sides. One somebody placed or
 * shaped stays.
 */
function turnLoops(doc: DiagramTemplate, frame: string | null, opts: SettleOptions): DiagramTemplate {
  const free = (e: DiagramEdge) => e.source === e.target && !e.points?.length && (!e.start || e.start.auto) && (!e.end || e.end.auto);
  if (!doc.edges.some(free)) return doc;
  const sceneOf = (d: DiagramTemplate) => buildScene(d, { containerKinds: opts.containerKinds, frame });
  let out = doc;
  for (const line of sceneOf(doc).lines.filter((l) => free(l.edge))) {
    const at = (place: (typeof LOOP_PLACES)[number], first: boolean) => {
      const { start: _start, end: _end, ...bare } = line.edge;
      const edge: DiagramEdge = first ? bare : { ...bare, start: { side: place[0], auto: true }, end: { side: place[1], auto: true } };
      return withEdges(out, new Map([[edge.id, () => edge]]));
    };
    let best: { doc: DiagramTemplate; trouble: number } | null = null;
    for (const [i, place] of LOOP_PLACES.entries()) {
      const turned = at(place, i === 0);
      const trouble = loopTrouble(line.edge.id, sceneOf(turned));
      if (!best || trouble < best.trouble) best = { doc: turned, trouble };
      if (!best.trouble) break;
    }
    const was = line.edge;
    const now = best!.doc.edges.find((e) => e.id === was.id)!;
    if (now.start?.side !== was.start?.side || now.end?.side !== was.end?.side) out = best!.doc;
  }
  return out;
}

/** What a loop, as it is drawn, is in the way of. */
function loopTrouble(id: string, scene: Scene): number {
  const line = scene.lines.find((l) => l.edge.id === id);
  if (!line) return 0;
  const mine = [boundsOf(line.samples), ...(line.words ? [line.words] : [])];
  const hits = (r: Rect) => mine.some((m) => rectsOverlap(m, r));
  let trouble = 0;
  for (const b of scene.boxes) {
    if (b.id === line.source.id) continue;
    if (!b.frame) trouble += hits(b) ? 3 : 0;
    else if (line.source.ancestors.includes(b.id)) {
      // Out of the frame its box is in, or over that frame's name.
      if (mine.some((m) => m.x < b.x || m.y < b.y || m.x + m.w > b.x + b.w || m.y + m.h > b.y + b.h)) trouble += 2;
      if (hits(titleRect(b))) trouble += 2;
    }
  }
  for (const c of scene.captions) trouble += hits(c) ? 2 : 0;
  const ends = [line.samples[0]!, line.samples[line.samples.length - 1]!];
  for (const other of scene.lines) {
    if (other === line) continue;
    trouble += 2 * crossingsBetween(line.samples, other.samples);
    if (line.words && polylineHitsRect(other.samples, line.words, 0)) trouble += 2;
    if (other.words && hits(other.words)) trouble += 2;
    const near = [other.samples[0]!, other.samples[other.samples.length - 1]!];
    if (ends.some((a) => near.some((b) => Math.hypot(a.x - b.x, a.y - b.y) < LOOP_CLEAR))) trouble += 1;
  }
  return trouble;
}

// ─── Routes ──────────────────────────────────────────────────────────────────

/** What a line must not pass through: the boxes it doesn't touch, and every container's name. */
function obstaclesFor(line: SceneLine, scene: Scene): Rect[] {
  const exempt = new Set([line.source.id, line.target.id, ...line.source.ancestors, ...line.target.ancestors]);
  return [
    ...scene.boxes.filter((b) => !b.frame && b.node.kind !== "point" && !exempt.has(b.id)),
    ...scene.boxes
      .filter((b) => b.frame && b.id !== line.source.id && b.id !== line.target.id)
      .map((b) => titleRect(b)),
    ...scene.zones.map((z) => zoneTitleRect(z)),
  ];
}

function routeCanvas(doc: DiagramTemplate, frame: string | null, opts: SettleOptions): DiagramTemplate {
  const scene = buildScene(doc, { containerKinds: opts.containerKinds, frame });
  const hitsOf = (line: SceneLine) => {
    const reach = boundsOf(line.samples);
    return obstaclesFor(line, scene).filter((b) => rectsOverlap(reach, b) && polylineHitsRect(line.samples, b, 2));
  };
  const offenders = scene.lines.filter((line) => !line.lifted && line.source.id !== line.target.id && !runsThrough(line.edge) && hitsOf(line).length > 0);
  /** Whether a real box is in the way, rather than only a container's name. */
  const blockedByBox = (line: SceneLine) => hitsOf(line).some((b) => "id" in b);
  const effort = offenders.length * scene.boxes.length;
  if (!offenders.length || effort > ROUTE_BUDGET) return doc;
  const polishRoutes = effort <= ROUTE_POLISH_BUDGET;

  const routing = resolveRouting(doc.meta?.routing);
  const routed: Pt[][] = scene.lines.filter((l) => !offenders.includes(l)).map((l) => l.samples);
  const change = new Map<string, (edge: DiagramEdge) => DiagramEdge>();
  // Shortest first: a short line has the fewest ways round, a long one can move over.
  for (const line of [...offenders].sort((a, b) => a.length - b.length)) {
    // First, keeping the sides it already leaves and arrives by: left to choose for
    // itself, a line faces its first waypoint, and a line that was leaving a box
    // sideways sets off out of the top to swing round to where it was going anyway.
    const held = holdSides(line);
    let drawnLine = held;
    let points = routeAround(held, scene, routing, routed, polishRoutes, opts.tight);
    if (!points) {
      drawnLine = line;
      points = routeAround(line, scene, routing, routed, polishRoutes, opts.tight);
    }
    if (!points && (line.edge.start?.auto || line.edge.end?.auto)) {
      // The side the placer chose may be what's boxing it in: let the route choose.
      const { start, end, ...rest } = line.edge;
      drawnLine = {
        ...line,
        edge: { ...rest, ...(start && !start.auto ? { start } : {}), ...(end && !end.auto ? { end } : {}) },
      };
      points = routeAround(drawnLine, scene, routing, routed, polishRoutes, opts.tight);
    }
    if (!points) continue;
    const drawn = sampleGeometry(lineGeometry(drawnLine, routing, points), 36);
    // Going round a box is worth a detour. Going round a name isn't worth a hook:
    // a line briefly over a title is a smaller fault than a line that doubles back.
    if (!blockedByBox(line) && lengthOf(drawn) > line.length * MAX_TITLE_DETOUR) continue;
    const { start, end } = drawnLine.edge;
    change.set(line.edge.id, (e) => {
      const { start: _s, end: _e, ...rest } = e;
      return { ...rest, ...(start ? { start } : {}), ...(end ? { end } : {}), points };
    });
    routed.push(drawn);
  }
  return withEdges(doc, change);
}

/** The line with its ends pinned, for the placer's own purposes, to the sides it's on now. */
function holdSides(line: SceneLine): SceneLine {
  const { edge, source, target } = line;
  if (edge.startField || edge.endField) return line;
  const sides = endSides(asBox(source), asBox(target), { start: edge.start, end: edge.end, points: edge.points });
  return {
    ...line,
    edge: {
      ...edge,
      start: edge.start ?? { side: sides.start, auto: true },
      end: edge.end ?? { side: sides.end, auto: true },
    },
  };
}

function lengthOf(points: readonly Pt[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  }
  return total;
}

function asBox(b: SceneBox): Box {
  return { x: b.x, y: b.y, width: b.w, height: b.h };
}

/** The line as it would draw through these waypoints. Row anchors still apply; bundling moves it a few pixels at most. */
function lineGeometry(line: SceneLine, routing: ReturnType<typeof resolveRouting>, points: Array<[number, number]>) {
  const anchorNode = (b: SceneBox) => ({
    fields: b.node.fields,
    description: b.node.description,
    h: b.h,
    centerX: b.x + b.w / 2,
  });
  return edgeGeometryFor(line.edge.routing ?? routing, asBox(line.source), asBox(line.target), line.edge.labelT ?? 0.5, {
    ...fieldAnchors(line.edge, anchorNode(line.source), anchorNode(line.target)),
    points,
    startShape: KIND_SHAPES[line.source.node.kind as string],
    endShape: KIND_SHAPES[line.target.node.kind as string],
    aimed: aimedOnChart(line.edge, line.source.node, line.target.node),
  });
}

/**
 * The shortest way round: a visibility graph over the corners of the boxes
 * nearby, inflated so a route has room to curve. Then every waypoint it can do
 * without is dropped, and what is left slides toward the middle of its gap.
 *
 * Tries wider clearances first, and returns null when no route draws clean —
 * better an honest line through a box, which lint reports, than a tangle.
 */
function routeAround(
  line: SceneLine,
  scene: Scene,
  routing: ReturnType<typeof resolveRouting>,
  others: readonly Pt[][],
  polish: boolean,
  tight = false,
): Array<[number, number]> | null {
  const obstacles = obstaclesFor(line, scene);
  const otherReach = polish ? others.map((points) => ({ points, bounds: boundsOf(points) })) : [];
  const start = line.samples[0]!;
  const end = line.geo.tip;
  const span = Math.hypot(end.x - start.x, end.y - start.y);

  const frame = sharedFrame(line, scene);
  const insideFrame = (samples: readonly Pt[]) =>
    !frame ||
    samples.every(
      (p) => p.x >= frame.x + 4 && p.x <= frame.x + frame.w - 4 && p.y >= frame.y + 4 && p.y <= frame.y + frame.h - 4,
    );
  const drawsClean = (points: Array<[number, number]>, margin = 4) => {
    const geo = lineGeometry(line, routing, points);
    const samples = sampleGeometry(geo, Math.min(64, Math.max(24, Math.ceil(line.length / 10))));
    return {
      samples,
      clean:
        !obstacles.some((b) => polylineHitsRect(samples, b, -margin)) &&
        !polylineHitsRect(samples.slice(2, -2), line.source, 1) &&
        !polylineHitsRect(samples.slice(2, -2), line.target, 1) &&
        insideFrame(samples),
    };
  };

  // One clean bend, if there is one: a single point off to the side of the straight
  // run, as close to it as will clear everything. Threading corner to corner finds a
  // shorter line, but a line with one bend reads as one stroke, and one with three
  // wobbles. Of the two sides, the one that crosses the fewest other lines.
  // The one bend found, where it is far enough out that a way round by the corners is worth a look.
  let swing: { points: Array<[number, number]>; length: number; crossings: number } | null = null;
  if (span > 0) {
    const nx = -(end.y - start.y) / span;
    const ny = (end.x - start.x) / span;
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    for (const off of SINGLE_BEND_OFFSETS) {
      let best: { points: Array<[number, number]>; crossings: number; samples: Pt[] } | null = null;
      for (const sign of [1, -1]) {
        const points: Array<[number, number]> = [[Math.round(mid.x + nx * off * sign), Math.round(mid.y + ny * off * sign)]];
        const { clean, samples } = drawsClean(points, SINGLE_BEND_CLEARANCE);
        if (!clean) continue;
        const crossings = others.reduce((sum, other) => sum + crossingsBetween(samples, other), 0);
        if (!best || crossings < best.crossings) best = { points, crossings, samples };
      }
      if (!best) continue;
      if (!tight || off <= TIGHT_BEND || !(line.edge.startField || line.edge.endField)) return best.points;
      swing = { points: best.points, length: lengthOf(best.samples), crossings: best.crossings };
      break;
    }
  }

  for (const clearance of [26, 18, 12, 8]) {
    const margin = Math.max(320, span * 0.6);
    const region: Rect = {
      x: Math.min(start.x, end.x) - margin,
      y: Math.min(start.y, end.y) - margin,
      w: Math.abs(end.x - start.x) + margin * 2,
      h: Math.abs(end.y - start.y) + margin * 2,
    };
    const nearby = obstacles.filter((b) => rectsOverlap(region, b));
    const path = shortestPath(start, end, nearby, line.source, line.target, clearance, sharedFrame(line, scene));
    if (!path) continue;

    let points: Array<[number, number]> = path.slice(1, -1).map((p) => [Math.round(p.x), Math.round(p.y)]);
    if (!points.length || !drawsClean(points).clean) continue;

    // Drop what it can do without: fewer bends is what makes a route read as one stroke.
    for (let i = points.length - 1; i >= 0 && points.length > 1; i -= 1) {
      const without = points.filter((_, n) => n !== i);
      if (drawsClean(without).clean) points = without;
    }
    if (swing) {
      // Plainly shorter, and across no more lines than the bend: or the bend stands.
      const { samples } = drawsClean(points);
      const crossings = others.reduce((sum, other) => sum + crossingsBetween(samples, other), 0);
      if (lengthOf(samples) > swing.length * TIGHT_GAIN || crossings > swing.crossings) return swing.points;
    }

    if (!polish) return points;

    // Toward the middle of the gap, away from the boxes and the lines already drawn.
    const clearanceOf = (candidate: Array<[number, number]>): number => {
      const { samples, clean } = drawsClean(candidate);
      if (!clean) return -Infinity;
      // Only what's close enough to matter: anything further off than the clearance
      // this could possibly win isn't worth measuring to.
      const reach = boundsOf(samples);
      const close = nearby.filter((b) => rectsOverlap(reach, b, CLEARANCE_HORIZON));
      let least = CLEARANCE_HORIZON;
      for (let i = 0; i < samples.length; i += 2) {
        const p = samples[i]!;
        for (const b of close) least = Math.min(least, distanceToRect(p, b));
      }
      for (const other of otherReach) {
        if (!rectsOverlap(reach, other.bounds, CLEARANCE_HORIZON)) continue;
        for (let i = 0; i < samples.length; i += 3) {
          const p = samples[i]!;
          for (let j = 0; j < other.points.length; j += 3) {
            // A line a little apart reads as two; one on top reads as one.
            least = Math.min(least, Math.hypot(p.x - other.points[j]!.x, p.y - other.points[j]!.y) * 1.6);
          }
        }
      }
      return least;
    };
    let score = clearanceOf(points);
    for (let round = 0; round < 1; round += 1) {
      for (let i = 0; i < points.length; i += 1) {
        for (const step of [24, 12]) {
          for (const [dx, dy] of [
            [step, 0],
            [-step, 0],
            [0, step],
            [0, -step],
          ] as const) {
            const candidate = points.map((p, n): [number, number] => (n === i ? [p[0] + dx, p[1] + dy] : p));
            const s = clearanceOf(candidate);
            if (s > score + 0.5) {
              score = s;
              points = candidate;
            }
          }
        }
      }
    }
    return points;
  }
  return swing?.points ?? null;
}

function distanceToRect(p: Pt, r: Rect): number {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w));
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h));
  return Math.hypot(dx, dy);
}

/** Dijkstra over the start, the end and the inflated corners of each obstacle. */
function shortestPath(
  start: Pt,
  end: Pt,
  obstacles: readonly Rect[],
  source: Rect,
  target: Rect,
  clearance: number,
  within?: Rect,
): Pt[] | null {
  const inflated = obstacles.map((b) => ({
    x: b.x - clearance,
    y: b.y - clearance,
    w: b.w + clearance * 2,
    h: b.h + clearance * 2,
  }));
  // A corner sitting inside another inflated box is no way through.
  const outside = (x: number, y: number) =>
    !!within && (x < within.x + 6 || x > within.x + within.w - 6 || y < within.y + 6 || y > within.y + within.h - 6);
  const corner = (x: number, y: number): Pt | null =>
    outside(x, y) || inflated.some((r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) ? null : { x, y };
  const nodes: Pt[] = [start, end];
  // The source and target can be walked around too: a line may have to leave
  // from the far side of its own box.
  for (const r of [...inflated, inflate(source, clearance), inflate(target, clearance)]) {
    for (const p of [
      corner(r.x, r.y),
      corner(r.x + r.w, r.y),
      corner(r.x, r.y + r.h),
      corner(r.x + r.w, r.y + r.h),
    ]) {
      if (p) nodes.push(p);
    }
  }
  // The boxes in order of their left edge, so a step need only be tested against
  // those that reach across its own span: on a large canvas that is a handful of
  // the hundred, and this is asked of every pair of corners.
  const byLeft = [...inflated].sort((p, q) => p.x - q.x);
  const lefts = byLeft.map((r) => r.x);
  const widest = byLeft.reduce((most, r) => Math.max(most, r.w), 0);
  const clear = (a: Pt, b: Pt) => {
    const from = Math.min(a.x, b.x) - widest;
    const to = Math.max(a.x, b.x);
    let lo = 0;
    let hi = lefts.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (lefts[mid]! < from) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < byLeft.length && lefts[i]! <= to; i += 1) if (segmentCrossesOpenRect(a, b, byLeft[i]!)) return false;
    return !segmentCrossesOpenRect(a, b, source) && !segmentCrossesOpenRect(a, b, target);
  };

  const dist = new Array<number>(nodes.length).fill(Infinity);
  const prev = new Array<number>(nodes.length).fill(-1);
  const done = new Array<boolean>(nodes.length).fill(false);
  dist[0] = 0;
  for (;;) {
    let u = -1;
    let least = Infinity;
    for (let i = 0; i < nodes.length; i += 1) {
      if (!done[i] && dist[i]! < least) {
        least = dist[i]!;
        u = i;
      }
    }
    if (u < 0) return null;
    if (u === 1) break;
    done[u] = true;
    for (let v = 0; v < nodes.length; v += 1) {
      if (done[v]) continue;
      const a = nodes[u]!;
      const b = nodes[v]!;
      const step = Math.hypot(a.x - b.x, a.y - b.y);
      // A small charge per bend: of two near-equal routes, the straighter one.
      const next = dist[u]! + step + 18;
      if (next < dist[v]! && clear(a, b)) {
        dist[v] = next;
        prev[v] = u;
      }
    }
  }
  const path: Pt[] = [];
  for (let at = 1; at !== -1; at = prev[at]!) path.unshift(nodes[at]!);
  return path;
}

/**
 * The container both ends of a line sit in, if they share one. A line between two
 * members of a frame has no business leaving it: going out and back reads as
 * traffic to somewhere else.
 */
function sharedFrame(line: SceneLine, scene: Scene): Rect | undefined {
  const { source, target } = line;
  const parent = source.ancestors.find((id) => target.ancestors.includes(id));
  if (parent) return scene.boxes.find((b) => b.id === parent);
  const zoneId = source.node.zoneId;
  if (zoneId && !source.ancestors.length && zoneId === target.node.zoneId && !target.ancestors.length) {
    return scene.zones.find((z) => z.id === zoneId);
  }
  return undefined;
}

function inflate(r: Rect, by: number): Rect {
  return { x: r.x - by, y: r.y - by, w: r.w + by * 2, h: r.h + by * 2 };
}

/** How far off the straight run a single bend may go, nearest first, and how much room it wants. */
const SINGLE_BEND_OFFSETS = [24, 40, 60, 84, 112, 144, 180, 224, 280, 350, 440];
const SINGLE_BEND_CLEARANCE = 12;
/** How far out one bend may be before a `tight` route looks for a way that keeps to the boxes. */
const TIGHT_BEND = 144;
/** How much shorter that way has to be to replace the bend. */
const TIGHT_GAIN = 0.85;

/** Whether a segment passes through a rectangle's interior; running along an edge doesn't count. */
function segmentCrossesOpenRect(a: Pt, b: Pt, r: Rect): boolean {
  const inset = 0.5;
  const left = r.x + inset;
  const right = r.x + r.w - inset;
  const top = r.y + inset;
  const bottom = r.y + r.h - inset;
  // Wholly to one side: the clipping below would find no length inside either.
  // Asked of every pair of corners a route might join, so it is kept cheap.
  if (Math.max(a.x, b.x) <= left || Math.min(a.x, b.x) >= right || Math.max(a.y, b.y) <= top || Math.min(a.y, b.y) >= bottom) return false;
  let lo = 0;
  let hi = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  // Liang–Barsky, one face at a time: [p, q] for left, right, top, bottom.
  for (let face = 0; face < 4; face += 1) {
    const p = face === 0 ? -dx : face === 1 ? dx : face === 2 ? -dy : dy;
    const q = face === 0 ? a.x - left : face === 1 ? right - a.x : face === 2 ? a.y - top : bottom - a.y;
    if (p === 0) {
      if (q <= 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) lo = Math.max(lo, t);
    else hi = Math.min(hi, t);
    if (lo >= hi) return false;
  }
  return true;
}

// ─── Ends ────────────────────────────────────────────────────────────────────

/** Space between the ends sharing a side, within what the side has room for. */
const END_SPACING = 20;
const END_MIN_SPACING = 10;
export const END_INSET = 12;
/** Ends nearer each other than this on one side read as one: past it, some go round the corner. */
const END_CLEAR = 13;
/** How far an end will slide along its side so its line runs dead level. */
const LEVEL_REACH = 22;

/**
 * Every line gets its own place on a box. Lines bundled tight leave a box as one
 * thick stroke and split somewhere further on, and a reader can't tell which way
 * each goes; a little apart, in the order they head off in, each can be followed
 * from the start. Then a line that's nearly level between its two ends is made
 * level, where that keeps it clear of its neighbours.
 *
 * Only what's the placer's to decide: a fraction a person dragged, a row a foreign
 * key belongs on, and a diamond's points all stay as they are. The result is an
 * `auto` anchor, so the next Tidy can decide again.
 */
function spreadEnds(doc: DiagramTemplate, frame: string | null, opts: SettleOptions, squared: ReadonlySet<string> = new Set()): DiagramTemplate {
  // Bundled is the renderer's own way with a shared side, so all this has to do is
  // leave it to it, and clear out any places an earlier spread gave them.
  if (doc.settings?.layout?.ends === "bundled") {
    return {
      ...doc,
      edges: doc.edges.map((e) => {
        if (e.start?.t === undefined && e.end?.t === undefined) return e;
        const drop = (a: EdgeAnchor | undefined) => (a?.auto && a.t !== undefined ? { side: a.side, auto: true } : a);
        const start = drop(e.start);
        const end = drop(e.end);
        const { start: _s, end: _e, ...rest } = e;
        return { ...rest, ...(start ? { start } : {}), ...(end ? { end } : {}) };
      }),
    };
  }
  const scene = buildScene(doc, { containerKinds: opts.containerKinds, frame });
  type End = { line: SceneLine; which: "start" | "end"; box: SceneBox; side: "top" | "right" | "bottom" | "left"; far: number };
  const roomOf = (end: End) => roomOfEnd(end.line, end.which, end.side);
  const groups = new Map<string, End[]>();
  // A side someone chose stays theirs, and bundles with its neighbours as ever.
  const freeToMove = (a: EdgeAnchor | undefined) => !a || (a.auto === true && !a.through);
  for (const line of scene.lines) {
    const { edge, source, target } = line;
    // An end inside a box that is shut here is drawn to that box, wherever its line heads.
    if (line.lifted || source.id === target.id || squared.has(edge.id)) continue;
    const sides = endSides(asBox(source), asBox(target), { start: edge.start, end: edge.end, points: edge.points });
    const points = edge.points ?? [];
    const consider = (which: "start" | "end", box: SceneBox, other: SceneBox) => {
      const anchor = which === "start" ? edge.start : edge.end;
      const field = which === "start" ? edge.startField : edge.endField;
      if (field || !freeToMove(anchor) || isPointedShape(KIND_SHAPES[box.node.kind as string])) return;
      const side = sides[which];
      const [x, y] = points.length
        ? which === "start"
          ? points[0]!
          : points[points.length - 1]!
        : [other.x + other.w / 2, other.y + other.h / 2];
      const key = `${box.id}|${side}`;
      const end: End = { line, which, box, side, far: side === "left" || side === "right" ? y! : x! };
      const group = groups.get(key);
      if (group) group.push(end);
      else groups.set(key, [end]);
    };
    consider("start", source, target);
    consider("end", target, source);
  }

  const placed = new Map<string, { start?: EdgeAnchor; end?: EdgeAnchor }>();
  const set = (end: End, anchor: EdgeAnchor) => {
    const entry = placed.get(end.line.edge.id) ?? {};
    entry[end.which] = anchor;
    placed.set(end.line.edge.id, entry);
  };
  // More ends than a side has room for: the outermost go round the corner.
  // Twelve lines off the 76 pixels of a box's side sit five pixels apart, and
  // their arrowheads are one blot. The ones heading furthest up leave by the
  // top instead, and the ones heading furthest down by the bottom — the corner
  // nearest the side they would have used, nearest target outermost so they
  // nest — until what is left has room. Only onto a side nothing else uses.
  for (const [key, group] of [...groups]) {
    const { box, side } = group[0]!;
    const vertical = side === "left" || side === "right";
    const length = vertical ? box.h : box.w;
    const across = vertical ? box.w : box.h;
    const usable = Math.max(0, length - END_INSET * 2);
    const crowded = () => {
      if (group.length < 2) return false;
      const rooms = [...group].sort((a, b) => a.far - b.far).map(roomOf);
      return usable < rooms.slice(1).reduce((sum, room, i) => sum + Math.max(END_CLEAR, stepBetween(rooms[i]!, room)), 0);
    };
    if (!crowded()) continue;
    const low = vertical ? box.y : box.x;
    const before = (vertical ? "top" : "left") as End["side"];
    const after = (vertical ? "bottom" : "right") as End["side"];
    const room = Math.max(0, Math.floor((across / 2 - END_INSET) / END_SPACING) + 1);
    const moved: Record<string, End[]> = { [before]: [], [after]: [] };
    const open = (to: End["side"]) => !groups.has(`${box.id}|${to}`) && moved[to]!.length < room;
    group.sort((a, b) => a.far - b.far);
    for (let turn = 0; crowded() && turn < group.length * 2; turn += 1) {
      const first = group[0]!;
      const last = group[group.length - 1]!;
      const canBefore = first.far < low && open(before);
      const canAfter = last.far > low + length && open(after);
      if (!canBefore && !canAfter) break;
      // Whichever end has more still to shed, so the two corners fill evenly.
      if (canBefore && (!canAfter || moved[before]!.length <= moved[after]!.length)) moved[before]!.push(group.shift()!);
      else moved[after]!.push(group.pop()!);
    }
    for (const to of [before, after]) {
      const ends = moved[to]!;
      if (!ends.length) continue;
      // Furthest first was how they were taken; nearest the corner goes the nearest target.
      ends.reverse();
      const offsets = endOffsets(ends.map((end) => roomOf({ ...end, side: to })), END_SPACING, Math.max(0, across - END_INSET * 2));
      ends.forEach((end, i) => {
        const fromCorner = END_INSET + offsets[i]!;
        const at = side === "right" || side === "bottom" ? across - fromCorner : fromCorner;
        set(end, { side: to, t: Math.round((at / across) * 1000) / 1000, auto: true });
      });
    }
    if (!group.length) groups.delete(key);
  }

  for (const group of groups.values()) {
    const { box, side } = group[0]!;
    const length = side === "left" || side === "right" ? box.h : box.w;
    const wide = length >= WIDE_SIDE;
    if (group.length < 2 && !wide) continue;
    const usable = Math.max(0, length - END_INSET * 2);
    const alongCentre = side === "left" || side === "right" ? box.y + box.h / 2 : box.x + box.w / 2;
    const reachOf = (end: End) => {
      const other = end.which === "start" ? end.line.target : end.line.source;
      return side === "left" || side === "right"
        ? Math.abs(other.x + other.w / 2 - (box.x + box.w / 2))
        : Math.abs(other.y + other.h / 2 - (box.y + box.h / 2));
    };
    // In the order they head off in. Two from the same direction: the one with
    // further to come swings wider, so it takes the outer place, or they cross.
    const order = [...group].sort((a, b) => {
      if (Math.abs(a.far - b.far) > 1) return a.far - b.far;
      return a.far < alongCentre ? reachOf(a) - reachOf(b) : reachOf(b) - reachOf(a);
    });
    // A badge, or words that stand by the box, take more of the side than an arrowhead.
    const offsets = endOffsets(order.map(roomOf), END_SPACING, usable);
    const total = offsets[offsets.length - 1]!;
    if (wide) {
      const low = side === "left" || side === "right" ? box.y : box.x;
      const room = length - END_INSET - total;
      const slid = isotonic(order.map((end, i) => end.far - low - offsets[i]!), order.map(() => 1));
      order.forEach((end, i) => {
        const at = Math.min(Math.max(room, END_INSET), Math.max(END_INSET, slid[i]!)) + offsets[i]!;
        set(end, { side, t: Math.round((at / length) * 10000) / 10000, auto: true });
      });
      continue;
    }
    let first = length / 2 - total / 2;
    // A line going straight across to a box level with this one is the main line:
    // it stays dead centre, and the rest sit around it. Spreading them evenly would
    // knock it a few pixels off, and the box after that a few the other way.
    const vertical = side === "left" || side === "right";
    const centreOf = (b: SceneBox) => (vertical ? b.y + b.h / 2 : b.x + b.w / 2);
    const straight = order.findIndex((end) => {
      const other = end.which === "start" ? end.line.target : end.line.source;
      return !end.line.edge.points?.length && Math.abs(centreOf(other) - centreOf(box)) <= 1;
    });
    if (straight >= 0) {
      const wanted = length / 2 - offsets[straight]!;
      const low = END_INSET;
      const high = length - END_INSET - total;
      first = Math.min(high, Math.max(low, wanted));
      if (high < low) first = length / 2 - total / 2;
    }
    order.forEach((end, i) => {
      const at = first + offsets[i]!;
      set(end, { side, t: Math.round((at / length) * 1000) / 1000, auto: true });
    });
  }

  // Dead level where nearly level: each line that faces straight across.
  const positionOf = (box: SceneBox, side: End["side"], t: number) =>
    side === "left" || side === "right" ? box.y + box.h * t : box.x + box.w * t;
  const siblingsOn = new Map<string, Array<{ end: End; t: number }>>();
  for (const [key, group] of groups) {
    if (group.length < 2) continue;
    siblingsOn.set(
      key,
      group.map((end) => ({ end, t: placed.get(end.line.edge.id)?.[end.which]?.t ?? 0.5 })),
    );
  }
  for (const line of scene.lines) {
    const { edge, source, target } = line;
    if (edge.points?.length || source.id === target.id) continue;
    const anchors = placed.get(edge.id);
    if (!anchors?.start || !anchors.end) continue;
    const a = anchors.start;
    const b = anchors.end;
    const facing =
      (a.side === "right" && b.side === "left") ||
      (a.side === "left" && b.side === "right") ||
      (a.side === "bottom" && b.side === "top") ||
      (a.side === "top" && b.side === "bottom");
    if (!facing) continue;
    const pa = positionOf(source, a.side, a.t ?? 0.5);
    const pb = positionOf(target, b.side, b.t ?? 0.5);
    const delta = pa - pb;
    if (delta === 0 || Math.abs(delta) > LEVEL_REACH) continue;
    const length = b.side === "left" || b.side === "right" ? target.h : target.w;
    const moved = (b.t ?? 0.5) + delta / length;
    const key = `${target.id}|${b.side}`;
    const others = (siblingsOn.get(key) ?? []).filter(({ t }) => t !== (b.t ?? 0.5));
    const room = roomOfEnd(line, "end", b.side);
    const tooNear = (other: { end: End; t: number }) => {
      const theirs = roomOf(other.end);
      const need = other.t < moved ? stepBetween(theirs, room) : stepBetween(room, theirs);
      return Math.abs(other.t - moved) * length < Math.max(END_MIN_SPACING, need);
    };
    if (moved * length < END_INSET || moved * length > length - END_INSET) continue;
    if (others.some(tooNear)) {
      // Blocked by a neighbour on the side: the whole group can slide instead,
      // keeping its spacing, if there's room for all of it.
      const group = groups.get(key) ?? [];
      const slid = group.map((end) => {
        const anchor = placed.get(end.line.edge.id)?.[end.which];
        return { end, anchor, t: (anchor?.t ?? 0.5) + delta / length };
      });
      if (slid.every(({ t }) => t * length >= END_INSET && t * length <= length - END_INSET)) {
        for (const { end, anchor, t } of slid) if (anchor) set(end, { ...anchor, t: Math.round(t * 1000) / 1000 });
        siblingsOn.set(key, slid.map(({ end, t }) => ({ end, t })));
      }
      continue;
    }
    anchors.end = { ...b, t: Math.round(moved * 1000) / 1000 };
  }

  if (!placed.size) return doc;
  const change = new Map<string, (edge: DiagramEdge) => DiagramEdge>();
  // The middle is where an end is when nothing is said, so nothing is: the file a tool writes is the one the editor would.
  const said = ({ t, ...end }: EdgeAnchor): EdgeAnchor => (t === undefined || t === 0.5 ? end : { ...end, t });
  for (const [id, { start, end }] of placed) change.set(id, (e) => ({ ...e, ...(start ? { start: said(start) } : {}), ...(end ? { end: said(end) } : {}) }));
  return withEdges(doc, change);
}

// ─── Words ───────────────────────────────────────────────────────────────────

const WORD_LINE_LIMIT = 150;
/** Another line this near a label makes it anyone's. */
const WORD_BESIDE = 9;

/** Where along its line a label may sit, nearest the middle first. */
const WORD_SLOTS = [0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7, 0.25, 0.75, 0.2, 0.8, 0.16, 0.84];

/** About where a task's people are, under its card. */
function assigneeRect(box: Rect, names: readonly string[]): Rect {
  const w = names.reduce((sum, name) => sum + approxTextWidth(name, 10, "sans") + 18, 0);
  return { x: box.x + 8, y: box.y + box.h - 2, w: Math.min(w, box.w), h: 14 };
}

/**
 * Slide each label along its line to the spot that collides with the least.
 * Two passes, so the first label placed gets to reconsider once it can see
 * where the others went. A label already clear of everything stays exactly
 * where it is, including one a person dragged there.
 */
function placeWords(doc: DiagramTemplate, frame: string | null, opts: SettleOptions, only?: (edge: DiagramEdge) => boolean): DiagramTemplate {
  const scene = buildScene(doc, { containerKinds: opts.containerKinds, frame });
  const worded = scene.lines
    .filter((l) => l.words && l.source.id !== l.target.id && (!only || only(l.edge)))
    .sort((a, b) => b.words!.w * b.words!.h - a.words!.w * a.words!.h);
  if (!worded.length) return doc;
  const solids = scene.boxes.filter((b) => !b.frame);

  const rects = new Map<string, Rect>(worded.map((l) => [l.edge.id, l.words!]));
  const badges = scene.lines.flatMap((l) => l.badges ?? []);
  const chosen = new Map<string, number>();
  const rectAt = (line: SceneLine, t: number) => {
    const point = line.geo.at(t);
    return edgeWordsRect({ ...line.geo, label: point }, t, line.edge, scene.notation)!;
  };
  const titles = [
    ...scene.boxes.filter((b) => b.frame).map((b) => titleRect(b)),
    ...scene.zones.map((z) => zoneTitleRect(z)),
    // The people a task is given to hang under its card.
    ...solids.flatMap((b) => (hasAssigneeStrip(b.node) ? [assigneeRect(b, b.node.assignees!)] : [])),
  ];
  const frames: Rect[] = [...scene.boxes.filter((b) => b.frame), ...scene.zones];
  const reach = scene.lines.map((l) => ({ line: l, bounds: boundsOf(l.samples) }));
  const costOf = (line: SceneLine, rect: Rect) => {
    let cost = 0;
    for (const b of solids) {
      if (rectsOverlap(rect, b)) cost += 100;
      else if (rectsOverlap(rect, b, 6)) cost += 12;
    }
    for (const t of titles) if (rectsOverlap(rect, t, 4)) cost += 100;
    for (const c of scene.captions) if (rectsOverlap(rect, c, 2)) cost += 100;
    for (const b of badges) if (rectsOverlap(rect, b, 2)) cost += 100;
    const roomy = { x: rect.x - 6, y: rect.y - 6, w: rect.w + 12, h: rect.h + 12 };
    for (const f of frames) {
      if (straddles(rect, f)) cost += 40;
      else if (straddles(roomy, f)) cost += 14;
    }
    for (const [id, other] of rects) if (id !== line.edge.id && rectsOverlap(rect, other, 3)) cost += 100;
    // On a big model, boxes and other labels are what matter; lines through words
    // aren't worth checking every label against every line for.
    if (reach.length > WORD_LINE_LIMIT) return cost;
    // Through the words is worst; right beside them is nearly as hard to read,
    // because then the words sit between two lines and belong to neither.
    const beside = { x: rect.x - WORD_BESIDE, y: rect.y - WORD_BESIDE, w: rect.w + WORD_BESIDE * 2, h: rect.h + WORD_BESIDE * 2 };
    for (const { line: other, bounds } of reach) {
      if (!rectsOverlap(beside, bounds)) continue;
      if (polylineHitsRect(other.samples, rect, 1)) cost += other === line ? 8 : 30;
      else if (other !== line && polylineHitsRect(other.samples, beside, 1)) cost += 14;
    }
    return cost;
  };

  // A "yes" or a "no" answers the decision it leaves, so it reads right next to it.
  // Anywhere else it's a label on a line, and the middle is as good as anywhere.
  const homeOf = (line: SceneLine) => (isDiamondShape(KIND_SHAPES[line.source.node.kind as string]) ? 0.2 : 0.5);
  for (let pass = 0; pass < 2; pass += 1) {
    for (const line of worded) {
      // Kept at an end of its line, it has nowhere to slide to.
      if (line.edge.labelAlign) continue;
      const home = homeOf(line);
      const current = chosen.get(line.edge.id) ?? line.edge.labelT ?? home;
      if (home === 0.5 && costOf(line, rectAt(line, current)) === 0) continue;
      let best = current;
      let bestCost = Infinity;
      for (const t of WORD_SLOTS) {
        const cost = costOf(line, rectAt(line, t)) + Math.abs(t - home) * 2;
        if (cost < bestCost) {
          best = t;
          bestCost = cost;
        }
      }
      chosen.set(line.edge.id, best);
      rects.set(line.edge.id, rectAt(line, best));
    }
  }
  const change = new Map<string, (edge: DiagramEdge) => DiagramEdge>();
  for (const [id, t] of chosen) {
    change.set(id, (e) => {
      if (t === (e.labelT ?? 0.5)) return e;
      return { ...e, labelT: t };
    });
  }
  return withEdges(doc, change);
}

/** The words of the lines `only` picks slid along them to clear ground, and nothing else moved. */
export function placeLineWords(doc: DiagramTemplate, only: (edge: DiagramEdge) => boolean, opts: SettleOptions = {}): DiagramTemplate {
  return doc.edges.some(only) ? placeWords(doc, null, opts, only) : doc;
}
