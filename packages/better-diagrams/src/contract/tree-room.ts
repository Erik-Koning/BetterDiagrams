/**
 * tree-room.ts — the room a mind map or a fishbone takes as it grows.
 *
 * A tree places its own topics and knows nothing of the boxes round it, so one
 * that is typed into a full page would run over them. What it comes up against
 * is moved along by as much as the tree grew, the way boxes make room for a
 * name that got longer (fit-labels.ts). Boxes it does not reach stay put, and
 * so does one somebody had set on top of it.
 */
import { fitNodeLabels } from "./fit-labels";
import { roomOnly } from "./insert-on-line";
import { treesAsBoxes } from "./outside";
import { rerouteAfterMove } from "./route-lines";
import { CONTAINER_KINDS, type DiagramNode, type DiagramTemplate } from "./schema";
import { hasTrees, topicsOf, treeBounds, treesOf, type Tree } from "./trees";

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The space kept between a topic and a box that is no part of its tree. */
const CLEAR = 10;
/** The space left where a box had to be set down clear of a whole tree. */
const APART = 40;

const meet = (a: Rect, b: Rect, gap = 0) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** The topics of a tree that show: none under a folded one. */
function shownIn(tree: Tree, byId: ReadonlyMap<string, DiagramNode>): DiagramNode[] {
  return topicsOf({ root: tree.root, children: new Map([...tree.children].filter(([id]) => !byId.get(id)?.collapsed)) }).map((id) => byId.get(id)!);
}

/** The boxes that stand with a tree and are no part of it. */
const besideTree = (nodes: readonly DiagramNode[], tree: Tree, home: DiagramNode) => {
  const own = new Set(topicsOf(tree));
  return nodes.filter((n) => (n.parentId ?? null) === (home.parentId ?? null) && !own.has(n.id) && !n.outside && !n.attached);
};

/** Move what a tree grew over out of its way. `before` is the document the edit was made on. The same document when nothing is in the way. */
export function roomForTrees(before: DiagramTemplate, after: DiagramTemplate, opts: { containerKinds?: readonly string[] } = {}): DiagramTemplate {
  if (!hasTrees(after.nodes) || !hasTrees(before.nodes)) return after;
  const containerKinds = opts.containerKinds ?? CONTAINER_KINDS;
  const was = new Map(before.nodes.map((n) => [n.id, n]));
  const now = new Map(after.nodes.map((n) => [n.id, n]));
  const old = new Map(treesOf(before.nodes, before.edges).map((tree) => [tree.root, tree]));
  const given = new Map<string, Rect>();
  let crowded = false;
  for (const tree of treesOf(after.nodes, after.edges)) {
    const then = old.get(tree.root);
    const home = now.get(tree.root)!;
    if (!then || (was.get(tree.root)!.parentId ?? null) !== (home.parentId ?? null)) continue;
    const [from, to] = [treeBounds(then, was), treeBounds(tree, now)];
    if (from.x === to.x && from.y === to.y && from.w === to.w && from.h === to.h) continue;
    given.set(tree.root, from);
    // The frames it is in grew with it, and what is beside those makes room too.
    for (let up = home.parentId; up && now.has(up) && !given.has(up); up = now.get(up)!.parentId) {
      const [a, b] = [was.get(up), now.get(up)!];
      if (!a || (a.w === b.w && a.h === b.h)) continue;
      given.set(up, { x: a.x, y: a.y, w: a.w, h: a.h });
      crowded ||= after.nodes.some((n) => n.id !== up && (n.parentId ?? null) === (b.parentId ?? null) && !n.outside && !n.attached && meet(b, n) && !(was.has(n.id) && meet(a, was.get(n.id)!)));
    }
    const [topics, stood] = [shownIn(tree, now), shownIn(then, was)];
    crowded ||= besideTree(after.nodes, tree, home).some((n) => topics.some((t) => meet(t, n, CLEAR)) && !(was.has(n.id) && stood.some((t) => meet(t, was.get(n.id)!, CLEAR))));
  }
  if (!crowded) return after;
  const containers = new Set(containerKinds);
  let out = treesAsBoxes(
    after,
    (doc) => {
      const roomy = fitNodeLabels(doc, roomOnly((kind) => containers.has(kind), doc.settings?.groupContents === "hide"), given);
      return roomy ? { ...doc, ...roomy } : doc;
    },
    containerKinds,
  );
  // One that stood in a corner the tree had not filled is beside it on neither side: it goes below, or above, whichever is nearer.
  for (const tree of treesOf(out.nodes, out.edges)) {
    if (!given.has(tree.root)) continue;
    const byId = new Map(out.nodes.map((n) => [n.id, n]));
    const topics = shownIn(tree, byId);
    const others = besideTree(out.nodes, tree, byId.get(tree.root)!);
    for (const n of others) {
      if (n.locked || !topics.some((t) => meet(t, n, CLEAR))) continue;
      const all = treeBounds(tree, byId);
      const spots = [all.y + all.h + APART, all.y - n.h - APART].sort((a, b) => Math.abs(a - n.y) - Math.abs(b - n.y));
      const free = spots.find((y) => !others.some((o) => o.id !== n.id && meet({ ...n, y }, byId.get(o.id)!))) ?? spots[0]!;
      const moved = { ...n, y: Math.round(free) };
      byId.set(n.id, moved);
      out = { ...out, nodes: out.nodes.map((o) => (o.id === n.id ? moved : o)) };
    }
  }
  const moved = out.nodes.flatMap((n) => {
    const b = now.get(n.id);
    return b && b.x === n.x && b.y === n.y ? [] : [n.id];
  });
  return moved.length ? rerouteAfterMove(out, moved, { containerKinds }) : out;
}
