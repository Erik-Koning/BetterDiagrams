/**
 * outside.ts — children that stand outside their parent, kept out of the way
 * of whatever arranges the rest.
 *
 * A child marked `outside` ("left", "right", "bottom") is drawn beside its
 * parent's frame on the parent's own level and nowhere else, and its level
 * works out where each time (`scopedView`). To an arrangement it would be one
 * more box at 0,0, in the way of the boxes that are really there. So every
 * arrangement runs through `besideOutside`: it sees the document without
 * those nodes, and they come back afterwards as they were.
 *
 * What a box takes along (the events on its edge, the notes about it) stands
 * aside in the same way: see carried.ts. And a chart is one box to every
 * arrangement: what is in it stands on its values, and nowhere else. So is a
 * mind map or a fishbone, which places its own topics (trees.ts).
 */
import { carriesAny, carrying, type CarryOptions } from "./carried";
import { isChartKind, settleCharts } from "./charts";
import { settleLines } from "./route-lines";
import { CONTAINER_KINDS, type DiagramNode, type DiagramTemplate } from "./schema";
import { hasTrees, retraceTrees, topicsOf, treeBounds, treesOf } from "./trees";

type Frames = "root" | "all" | { drill: string } | undefined;

/** A document in pieces: the diagram itself, then each outside node with what is inside it. */
interface Piece {
  /** The outside node this piece is of; null for the diagram itself. */
  of: string | null;
  ids: Set<string>;
}

function piecesOf(template: DiagramTemplate): Piece[] {
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const homes = new Map<string, string | null>();
  /** The outside node this one is, or is in; null for one that is in none. */
  const homeOf = (id: string): string | null => {
    const path: string[] = [];
    let home: string | null = null;
    for (let at = byId.get(id); at && !path.includes(at.id); at = at.parentId ? byId.get(at.parentId) : undefined) {
      const known = homes.get(at.id);
      if (known !== undefined) {
        home = known;
        break;
      }
      path.push(at.id);
      if (at.outside && at.parentId) {
        home = at.id;
        break;
      }
    }
    for (const step of path) homes.set(step, home);
    return home;
  };
  const pieces = new Map<string | null, Piece>([[null, { of: null, ids: new Set() }]]);
  for (const n of template.nodes) {
    const of = homeOf(n.id);
    let piece = pieces.get(of);
    if (!piece) pieces.set(of, (piece = { of, ids: new Set() }));
    piece.ids.add(n.id);
  }
  return [...pieces.values()];
}

/** Whether a document has a mind map or a fishbone with anything in it, which stands aside as one box. */
export const holdsTrees = (template: DiagramTemplate): boolean => treesIn(template).length > 0;

/** Whether a document has anything `besideOutside` keeps out of an arrangement's way. */
export const standsAside = (template: DiagramTemplate): boolean => template.nodes.some((n) => n.outside || n.at) || carriesAny(template) || holdsTrees(template);

/**
 * Run an arrangement over a document as if nothing in it stood outside its
 * parent, or went along with a box. A document in which nothing does is handed straight to `run`. What
 * is inside an outside node is a canvas like any other, and is arranged when
 * `frames` asks for it.
 */
export function besideOutside(
  template: DiagramTemplate,
  frames: Frames,
  run: (template: DiagramTemplate, frames: Frames) => DiagramTemplate,
  containerKinds?: readonly string[],
  carry: CarryOptions = {},
): DiagramTemplate {
  if (holdsTrees(template)) return treesAsBoxes(template, (doc) => besideOutside(doc, frames, run, containerKinds, carry), containerKinds);
  const charted = inCharts(template, typeof frames === "object" ? frames.drill : undefined);
  if (charted) {
    const settle = carry.settle ?? ((doc: DiagramTemplate) => settleLines(doc, { containerKinds, frames, keepSides: true }));
    return aroundCharts(template, charted, (doc) => besideOutside(doc, frames, run, containerKinds, carry), settle);
  }
  if (carriesAny(template)) {
    return carrying(template, (doc) => insideOnly(doc, frames, run), { settle: (doc) => settleLines(doc, { containerKinds, frames, keepSides: true }), ...carry });
  }
  return insideOnly(template, frames, run);
}

const treesIn = (template: DiagramTemplate) => (hasTrees(template.nodes) ? treesOf(template.nodes, template.edges).filter((tree) => tree.children.size) : []);

/**
 * Run something that places boxes over a document in which every mind map and
 * fishbone is one box, as large as all of it, under the name of its middle.
 * Where that box goes the whole tree goes.
 */
export function treesAsBoxes(template: DiagramTemplate, run: (template: DiagramTemplate) => DiagramTemplate, containerKinds: readonly string[] = CONTAINER_KINDS): DiagramTemplate {
  const trees = treesIn(template);
  if (!trees.length) return run(template);
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const rootOf = new Map(trees.flatMap((tree) => topicsOf(tree).map((id) => [id, tree.root] as const)));
  const box = new Map(trees.map((tree) => [tree.root, treeBounds(tree, byId)]));
  const inTree = (e: DiagramTemplate["edges"][number]) => rootOf.has(e.source) || rootOf.has(e.target);
  const laid = run({
    ...template,
    nodes: template.nodes.flatMap((n) => (rootOf.has(n.id) ? (box.has(n.id) ? [{ ...n, ...box.get(n.id)! }] : []) : [n])),
    edges: template.edges.flatMap((e) => {
      if (!inTree(e)) return [e];
      const [source, target] = [rootOf.get(e.source) ?? e.source, rootOf.get(e.target) ?? e.target];
      if (source === target) return [];
      const { points: _points, start: _start, end: _end, ...rest } = e;
      return [{ ...rest, source, target }];
    }),
  });
  const placed = new Map(laid.nodes.map((n) => [n.id, n]));
  const drawn = new Map(laid.edges.map((e) => [e.id, e]));
  const nodes = template.nodes.flatMap((n) => {
    const root = rootOf.get(n.id);
    if (root === undefined) return placed.get(n.id) ?? [];
    const [from, to] = [box.get(root)!, placed.get(root)!];
    const [x, y] = [n.x + to.x - from.x, n.y + to.y - from.y];
    const [parentId, zoneId] = [to.parentId ?? null, to.zoneId ?? null];
    const stays = parentId === (n.parentId ?? null) && zoneId === (n.zoneId ?? null);
    return x === n.x && y === n.y && stays ? n : { ...n, x, y, ...(stays ? {} : { parentId, zoneId }) };
  });
  // What was made on the way: a frame goes before what it holds.
  for (const n of laid.nodes) {
    if (byId.has(n.id)) continue;
    const at = nodes.findIndex((other) => other.parentId === n.id);
    nodes.splice(at < 0 ? nodes.length : at, 0, n);
  }
  const edges = template.edges.flatMap((e) => {
    if (!inTree(e)) return drawn.get(e.id) ?? [];
    const { points: _points, ...rest } = e;
    if (rest.start?.auto) delete rest.start;
    if (rest.end?.auto) delete rest.end;
    return rest;
  });
  const known = new Set(template.edges.map((e) => e.id));
  edges.push(...laid.edges.filter((e) => !known.has(e.id)));
  return retraceTrees({ ...laid, nodes, edges }, containerKinds);
}

/** Every node that is in a chart, however deep, with the chart it is in; or null, when no arrangement of these frames has one in its way. */
function inCharts(template: DiagramTemplate, drill: string | undefined): Map<string, string> | null {
  if (!template.nodes.some((n) => n.at)) return null;
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const chartOf = (id: string): string | undefined => {
    let chart: string | undefined;
    const seen = new Set<string>();
    for (let at = byId.get(id)?.parentId; at && !seen.has(at); at = byId.get(at)?.parentId) {
      if (isChartKind(byId.get(at)?.kind)) chart = at;
      seen.add(at);
    }
    return chart;
  };
  // The level inside a box that stands on a chart is a canvas like any other.
  if (drill !== undefined && (chartOf(drill) || isChartKind(byId.get(drill)?.kind))) {
    if (!isChartKind(byId.get(drill)?.kind)) return null;
  }
  const out = new Map<string, string>();
  for (const n of template.nodes) {
    const chart = chartOf(n.id);
    if (chart) out.set(n.id, chart);
  }
  return out.size ? out : null;
}

/** Run an arrangement over a document whose charts are boxes with nothing in them, and put back what is in them. */
function aroundCharts(template: DiagramTemplate, charted: ReadonlyMap<string, string>, run: (template: DiagramTemplate) => DiagramTemplate, settle: (template: DiagramTemplate) => DiagramTemplate): DiagramTemplate {
  const joins = (e: DiagramTemplate["edges"][number]) => charted.has(e.source) || charted.has(e.target);
  const laid = run({
    ...template,
    nodes: template.nodes.filter((n) => !charted.has(n.id)),
    edges: template.edges.flatMap((e) => {
      if (!joins(e)) return [e];
      const [source, target] = [charted.get(e.source) ?? e.source, charted.get(e.target) ?? e.target];
      if (source === target) return [];
      const { points: _points, start: _start, end: _end, ...rest } = e;
      return [{ ...rest, source, target }];
    }),
  });
  const placed = new Map(laid.nodes.map((n) => [n.id, n]));
  const drawn = new Map(laid.edges.map((e) => [e.id, e]));
  return settle({
    ...laid,
    nodes: settleCharts(template.nodes.map((n) => placed.get(n.id) ?? n)),
    edges: template.edges.map((e) => {
      if (!joins(e)) return drawn.get(e.id) ?? e;
      const { points: _points, ...rest } = e;
      if (rest.start?.auto) delete rest.start;
      if (rest.end?.auto) delete rest.end;
      return rest;
    }),
  });
}

function insideOnly(template: DiagramTemplate, frames: Frames, run: (template: DiagramTemplate, frames: Frames) => DiagramTemplate): DiagramTemplate {
  if (!template.nodes.some((n) => n.outside && n.parentId)) return run(template, frames);
  const drill = typeof frames === "object" ? frames.drill : null;
  const nodes = new Map<string, DiagramNode>();
  const edges = new Map(template.edges.map((e) => [e.id, e]));
  let out = template;
  for (const { of, ids } of piecesOf(template)) {
    if (drill !== null ? !ids.has(drill) : of !== null && frames !== "all") continue;
    const { zones, ...rest } = template;
    const arranged = run(
      {
        ...rest,
        ...(of === null && zones ? { zones } : {}),
        nodes: template.nodes.flatMap((n) => {
          if (!ids.has(n.id)) return [];
          if (n.id !== of) return [n];
          const { outside: _outside, ...root } = n;
          return [{ ...root, parentId: null }];
        }),
        edges: template.edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
      },
      frames,
    );
    // Settings, zones and the rest of the document are the diagram's own to say.
    if (of === null) out = arranged;
    for (const n of arranged.nodes) if (n.id !== of) nodes.set(n.id, n);
    for (const e of arranged.edges) edges.set(e.id, e);
  }
  return {
    ...out,
    nodes: template.nodes.map((n) => nodes.get(n.id) ?? n),
    edges: template.edges.map((e) => edges.get(e.id) ?? e),
  };
}
