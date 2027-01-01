/**
 * tree-edit.ts — growing and changing a mind map, a fishbone or an organisation chart.
 *
 * A tree places itself (trees.ts), so an edit only has to say what is under
 * what, and after what. It says so the way the page does: a topic that goes
 * between two others is given a height between theirs, one that goes on the
 * left is put on the left, and settling the tree turns that into its place.
 * Nothing here works out a position.
 *
 * The edits every box has (add beside, add under, move under, reorder, an
 * outline, a line) call these when the box is a topic, so the hierarchy view,
 * the canvas, the command line and an agent all grow a map the same way.
 */
import { addEdge, removeNodes, uniqueId, type NodeInput } from "./edit";
import { knownRelation, relationDressing } from "./relations";
import type { OutlineItem } from "./outline";
import { readPerson, writePerson } from "./people";
import { CONTAINER_KINDS, type DiagramEdge, type DiagramNode, type DiagramTemplate } from "./schema";
import { TREE_STYLES, isTopicKind, topicsOf, treesOf, withTreesSettled, type Tree, type TreeSide, type TreeStyle } from "./trees";

export interface TreeEditOptions {
  containerKinds?: readonly string[];
}

/** Where a topic goes: under another, or beside it. "over" puts it between a topic and what that was under. */
export type TopicPlace = "under" | "before" | "after" | "over";

const kindsOf = (options: TreeEditOptions) => options.containerKinds ?? CONTAINER_KINDS;

/** What a tree of a style and what is in it are called, wherever one is talked about. */
export interface TreeWords {
  /** "mind map". */
  tree: string;
  /** "a topic", and several of them. */
  one: string;
  many: string;
  /** What everything else is under. */
  root: string;
  /** What a new one is called until it is named, and what a new middle is. */
  fresh: string;
  start: string;
}

const TREE_WORDS: Readonly<Record<TreeStyle, TreeWords>> = {
  mind: { tree: "mind map", one: "topic", many: "topics", root: "middle", fresh: "Topic", start: "Mind map" },
  fish: { tree: "fishbone", one: "cause", many: "causes", root: "problem", fresh: "Cause", start: "The problem" },
  org: { tree: "organisation chart", one: "person", many: "people", root: "head", fresh: "Person", start: "Organisation" },
};
export const treeWords = (style: TreeStyle): TreeWords => TREE_WORDS[style];

/** What a style is called in a file, a command and a tool. */
export const TREE_STYLE_NAMES: Readonly<Record<TreeStyle, string>> = { mind: "mind-map", fish: "fishbone", org: "org-chart" };
/** The style by that name, or undefined. */
export const treeStyleNamed = (name: unknown): TreeStyle | undefined => (Object.keys(TREE_STYLE_NAMES) as TreeStyle[]).find((style) => TREE_STYLE_NAMES[style] === name);

/** The tree a topic is in, or undefined for a box that is no topic. */
export function treeHolding(template: Pick<DiagramTemplate, "nodes" | "edges">, id: string): Tree | undefined {
  if (!isTopicKind(template.nodes.find((n) => n.id === id)?.kind)) return undefined;
  return treesOf(template.nodes, template.edges).find((tree) => tree.root === id || tree.parent.has(id));
}

/** Those of some boxes that are topics with none of the others over them: what goes when they go. */
export function topTopics(template: Pick<DiagramTemplate, "nodes" | "edges">, ids: readonly string[]): string[] {
  const wanted = new Set(ids);
  return ids.filter((id) => {
    const tree = treeHolding(template, id);
    if (!tree) return false;
    for (let at = tree.parent.get(id); at !== undefined; at = tree.parent.get(at)) if (wanted.has(at)) return false;
    return true;
  });
}

/** Where a topic would stand to be read as between two neighbours, or at an end of them. */
interface Hint {
  x: number;
  y: number;
}

/**
 * Where to put a topic so that it is read as the one after `index` others of
 * `parent`'s on a side. Undefined where no place says more than having none.
 */
function hintAt(template: DiagramTemplate, tree: Tree, parent: string, beside: { id: string; after: boolean } | undefined, side: TreeSide | undefined, size: { w: number; h: number }): Hint | undefined {
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const root = byId.get(tree.root)!;
  const own = tree.children.get(parent) ?? [];
  if (tree.style === "org") {
    // People are read in columns, so just over or just under somebody is next to them, whichever way their row runs.
    const next = beside ?? (own.length ? { id: own[own.length - 1]!, after: true } : undefined);
    const by = next && byId.get(next.id);
    return by && { x: by.x + (by.w - size.w) / 2, y: by.y + (next.after ? 0.5 : -0.5) };
  }
  const main = parent === tree.root;
  const on = side ?? (beside && main ? tree.side.get(beside.id) : undefined);
  if (main && !on) return undefined;
  const row = main ? own.filter((id) => tree.side.get(id) === on) : own;
  const ribs = main && tree.style === "fish";
  const at = (id: string) => (ribs ? byId.get(id)!.x + byId.get(id)!.w / 2 : byId.get(id)!.y);
  const i = beside ? row.indexOf(beside.id) + (beside.after ? 1 : 0) : row.length;
  const [before, after] = [row[i - 1], row[i]];
  const along = before === undefined ? (after === undefined ? 0 : at(after) - 1) : after === undefined ? at(before) + 1 : (at(before) + at(after)) / 2;
  if (ribs) return { x: along - size.w / 2, y: on === "top" ? root.y - 1000 : root.y + root.h + 1000 };
  return { x: main ? (on === "left" ? root.x - 1000 : root.x + 1000) : byId.get(parent)!.x, y: along };
}

/** A branch line of a style, from a topic to one under it. */
function branchTo(template: DiagramTemplate, style: TreeStyle, source: string, target: string): DiagramTemplate {
  const relation = TREE_STYLES[style].branch;
  return addEdge(template, { source, target, relation, ...relationDressing(knownRelation(relation)!) } as DiagramEdge);
}

export interface AddTopicResult {
  template: DiagramTemplate;
  nodeId: string;
  /** The line it hangs by. Undefined for a new middle. */
  edgeId?: string;
}

/**
 * A new topic under another, before or after it, or over it. Beside the
 * middle there is nothing, so a topic asked for there goes under it. Null when
 * `at` is no topic. Throws when `node.id` is taken.
 */
export function addTopic(template: DiagramTemplate, at: string, place: TopicPlace, node: NodeInput = {}, options: TreeEditOptions & { side?: TreeSide } = {}): AddTopicResult | null {
  const tree = treeHolding(template, at);
  if (!tree) return null;
  const parent = tree.parent.get(at);
  const over = place === "over";
  const under = place === "under" || (parent === undefined && !over) ? at : parent;
  const anchor = template.nodes.find((n) => n.id === at)!;
  // "Ana Ruiz, Head of Ops" is somebody and their job.
  const said = tree.style === "org" && node.label && !node.description ? readPerson(node.label) : undefined;
  const label = said?.label ?? node.label ?? treeWords(tree.style).fresh;
  const id = node.id ?? uniqueId(template, label);
  if (template.nodes.some((n) => n.id === id)) throw new Error(`A node with id "${id}" already exists`);
  // Whoever joins a team is in it.
  const joins = tree.style === "org" ? template.nodes.find((n) => n.id === (over ? at : under))!.team : undefined;
  const size = { w: 44, h: 28 };
  const beside = under === at ? undefined : { id: at, after: place !== "before" };
  // One set over another takes its place, and that goes under it.
  const spot = over ? { x: anchor.x, y: anchor.y } : hintAt(template, tree, under!, beside, options.side, size);
  const made = {
    label,
    icon: "none",
    description: "",
    ...(joins ? { team: joins } : {}),
    ...Object.fromEntries(Object.entries(node).filter(([key, v]) => v !== undefined && !["x", "y", "w", "h", "attached", "outside"].includes(key))),
    ...said,
    id,
    kind: TREE_STYLES[tree.style].kind,
    parentId: anchor.parentId ?? null,
    ...(anchor.zoneId ? { zoneId: anchor.zoneId } : {}),
    x: spot?.x ?? 0,
    y: spot?.y ?? 0,
    ...size,
  } as DiagramNode;
  let doc: DiagramTemplate = { ...template, nodes: [...template.nodes, made] };
  // A topic that was folded away is opened, or the new one would be made where nobody sees it.
  if (under === at && anchor.collapsed) doc = { ...doc, nodes: doc.nodes.map((n) => (n.id === at ? without(n, "collapsed") : n)) };
  let edgeId: string | undefined;
  if (over) {
    const line = tree.edge.get(at);
    if (line) doc = { ...doc, edges: doc.edges.map((e) => (e.id === line ? { ...e, target: id } : e)) };
    edgeId = line;
    doc = branchTo(doc, tree.style, id, at);
  } else {
    doc = branchTo(doc, tree.style, under!, id);
    edgeId = doc.edges[doc.edges.length - 1]!.id;
  }
  doc = withTreesSettled(doc, { containerKinds: kindsOf(options), ...(spot ? {} : { fresh: new Set([id]) }) });
  return { template: doc, nodeId: id, ...(edgeId ? { edgeId } : {}) };
}

function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> & Partial<Pick<T, K>> {
  const { [key]: _gone, ...rest } = value;
  return rest as Omit<T, K> & Partial<Pick<T, K>>;
}

/** What each topic under `ids` is drawn as in another style: a branch dropped on a fishbone is made of causes. */
function asStyle(template: DiagramTemplate, ids: ReadonlySet<string>, style: TreeStyle): DiagramTemplate {
  const own = TREE_STYLES[style];
  const others = Object.values(TREE_STYLES).filter((s) => s !== own);
  if (!template.nodes.some((n) => ids.has(n.id) && others.some((s) => s.kind === n.kind))) return template;
  const reads = style === "org";
  return {
    ...template,
    nodes: template.nodes.map((n) => {
      if (!ids.has(n.id) || !others.some((s) => s.kind === n.kind)) return n;
      const { wrap: _wrap, ...rest } = n;
      // "Ana Ruiz, Head of Ops" in a map is a name and a job in a chart.
      const said = reads && !n.description ? readPerson(n.label) : undefined;
      return { ...rest, ...(said ?? {}), kind: own.kind as DiagramNode["kind"] };
    }),
    edges: template.edges.map((e) => {
      const was = others.find((s) => s.branch === e.relation || s.link === e.relation);
      if (!was || !ids.has(e.source) || !ids.has(e.target)) return e;
      const relation = e.relation === was.branch ? own.branch : own.link;
      const { points: _points, start: _start, end: _end, routing: _routing, ...rest } = e;
      return { ...rest, relation, ...relationDressing(knownRelation(relation)!) };
    }),
  };
}

/** Those of a branch who were in their old manager's team are in the new one's. A team of their own goes with them. */
function changeTeam(template: DiagramTemplate, branch: ReadonlySet<string>, was: string | undefined, now: string | undefined): DiagramTemplate {
  if (!now || was === now) return template;
  return { ...template, nodes: template.nodes.map((n) => (branch.has(n.id) && (n.team ?? "") === (was ?? "") ? { ...n, team: now } : n)) };
}

export interface MoveTopicsResult {
  template: DiagramTemplate;
  /** The topics that moved, each with its branch. */
  moved: string[];
  /** The line each hangs by now, by its id. */
  edges: Record<string, string>;
}

/**
 * Move topics, each with everything under it, under another topic or beside
 * one, in the order given. A map's own middle can go too, and becomes a branch
 * of the other. Null when none can: a topic can't go under itself.
 */
export function moveTopics(template: DiagramTemplate, ids: readonly string[], at: string, place: Exclude<TopicPlace, "over">, options: TreeEditOptions & { side?: TreeSide } = {}): MoveTopicsResult | null {
  let doc = template;
  const moved: string[] = [];
  const edges: Record<string, string> = {};
  let [next, how] = [at, place];
  for (const id of topTopics(template, ids)) {
    const from = treeHolding(doc, id)!;
    const branch = new Set(topicsOf(from, id));
    const into = treeHolding(doc, next);
    if (!into || branch.has(next)) continue;
    const under = how === "under" || !into.parent.has(next) ? next : into.parent.get(next)!;
    const node = doc.nodes.find((n) => n.id === id)!;
    const beside = under === next ? undefined : { id: next, after: how === "after" };
    // Read with the topic gone from where it was: among its own neighbours, that is what "after" counts.
    const bare: Tree = { ...into, children: new Map([...into.children].map(([p, own]) => [p, own.filter((c) => c !== id)])) };
    const stays = !beside && from.parent.get(id) === under && !options.side;
    if (stays && options.side === undefined) {
      moved.push(id);
      edges[id] = from.edge.get(id)!;
      continue;
    }
    const spot = hintAt(doc, bare, under, beside, options.side, node);
    const line = from.edge.get(id);
    doc = {
      ...asStyle(doc, branch, into.style),
    };
    const home = doc.nodes.find((n) => n.id === into.root)!;
    doc = {
      ...doc,
      nodes: doc.nodes.map((n) =>
        n.id === id
          ? { ...n, ...(spot ?? {}), parentId: home.parentId ?? null }
          : // What it goes under is opened, so that it is seen to arrive.
            n.id === under && n.collapsed
            ? (without(n, "collapsed") as DiagramNode)
            : n,
      ),
      edges: line ? doc.edges.map((e) => (e.id === line ? { ...e, source: under } : e)) : doc.edges,
    };
    if (!line) doc = branchTo(doc, into.style, under, id);
    if (into.style === "org") doc = changeTeam(doc, branch, template.nodes.find((n) => n.id === from.parent.get(id))?.team, doc.nodes.find((n) => n.id === under)!.team);
    edges[id] = line ?? doc.edges[doc.edges.length - 1]!.id;
    doc = withTreesSettled(doc, { containerKinds: kindsOf(options), ...(spot ? {} : { fresh: new Set([id]) }) });
    moved.push(id);
    [next, how] = [id, "after"];
  }
  return moved.length ? { template: doc, moved, edges } : null;
}

/** Put topics under one other in the order given: each takes the place of the one that stood there. Null unless they are all under the same topic. */
export function reorderTopics(template: DiagramTemplate, ids: readonly string[], options: TreeEditOptions = {}): { template: DiagramTemplate; moved: string[] } | null {
  const tree = ids.length > 1 ? treeHolding(template, ids[0]!) : undefined;
  const parent = tree?.parent.get(ids[0]!);
  if (!tree || parent === undefined || ids.some((id) => tree.parent.get(id) !== parent)) return null;
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const slots = (tree.children.get(parent) ?? []).filter((id) => ids.includes(id));
  const at = new Map(ids.map((id, i) => [id, byId.get(slots[i]!)!]));
  const ribs = tree.style === "fish" && parent === tree.root;
  const moved = ids.filter((id, i) => slots[i] !== id);
  if (!moved.length) return { template, moved };
  const nodes = template.nodes.map((n) => {
    const slot = at.get(n.id);
    return slot ? { ...n, x: ribs ? slot.x + slot.w / 2 - n.w / 2 : slot.x, y: slot.y } : n;
  });
  return { template: withTreesSettled({ ...template, nodes }, { containerKinds: kindsOf(options) }), moved };
}

/** Take topics out, each with everything under it, and close up what is left. */
export function removeTopics(template: DiagramTemplate, ids: readonly string[], options: TreeEditOptions = {}): DiagramTemplate {
  return withTreesSettled(removeNodes(template, ids), { containerKinds: kindsOf(options) });
}

/** Take one topic out and leave what was under it, in its place under what it was under. Null for the middle, or no topic. */
export function liftTopic(template: DiagramTemplate, id: string, options: TreeEditOptions = {}): DiagramTemplate | null {
  const tree = treeHolding(template, id);
  if (!tree?.parent.has(id)) return null;
  const own = tree.children.get(id) ?? [];
  const lifted = own.length ? moveTopics(template, own, id, "after", options) : { template };
  return lifted && withTreesSettled(removeNodes(lifted.template, [id]), { containerKinds: kindsOf(options) });
}

/** A branch made a map of its own, set down clear of the one it was in. Null for a middle, or no topic. */
export function detachTopic(template: DiagramTemplate, id: string, options: TreeEditOptions = {}): DiagramTemplate | null {
  const tree = treeHolding(template, id);
  const line = tree?.edge.get(id);
  if (!tree || !line) return null;
  const all = topicsOf(tree).map((t) => template.nodes.find((n) => n.id === t)!);
  const free = withTreesSettled({ ...template, edges: template.edges.filter((e) => e.id !== line) }, { containerKinds: kindsOf(options) });
  const branch = new Set(topicsOf(tree, id));
  const top = Math.min(...free.nodes.filter((n) => branch.has(n.id)).map((n) => n.y));
  const down = Math.max(...all.map((n) => n.y + n.h)) + 72 - top;
  return withTreesSettled({ ...free, nodes: free.nodes.map((n) => (branch.has(n.id) ? { ...n, y: n.y + down } : n)) }, { containerKinds: kindsOf(options) });
}

/** Fold away what is under some topics, or show it again. A topic with nothing under it stays as it is. */
export function foldTopics(template: DiagramTemplate, ids: readonly string[], folded: boolean, options: TreeEditOptions = {}): DiagramTemplate {
  const wanted = new Set(ids.filter((id) => !folded || treeHolding(template, id)?.children.get(id)?.length));
  const nodes = template.nodes.map((n) => (wanted.has(n.id) && isTopicKind(n.kind) && !!n.collapsed !== folded ? (folded ? { ...n, collapsed: true } : (without(n, "collapsed") as DiagramNode)) : n));
  return withTreesSettled({ ...template, nodes }, { containerKinds: kindsOf(options) });
}

/** Fold a whole map to its main branches, or to as many levels as `level` says; null shows all of it. */
export function foldToLevel(template: DiagramTemplate, id: string, level: number | null, options: TreeEditOptions = {}): DiagramTemplate {
  const tree = treeHolding(template, id);
  if (!tree) return template;
  const deep = new Map<string, number>();
  for (const topic of topicsOf(tree)) deep.set(topic, tree.parent.has(topic) ? deep.get(tree.parent.get(topic)!)! + 1 : 0);
  const shut = level === null ? [] : [...deep].filter(([, at]) => at === level).map(([topic]) => topic);
  const open = foldTopics(template, [...deep.keys()], false, options);
  return foldTopics(open, shut, true, options);
}

/** Share a map's main branches out between its two sides again, in the order they read, or put them all on one. */
export function balanceTree(template: DiagramTemplate, id: string, how: "both" | "right" | "left" = "both", options: TreeEditOptions = {}): DiagramTemplate {
  const tree = treeHolding(template, id);
  if (!tree || tree.style === "org" || (tree.style === "fish" && how !== "both")) return template;
  const root = template.nodes.find((n) => n.id === tree.root)!;
  const mains = tree.children.get(tree.root) ?? [];
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const weigh = (t: string): number => (tree.style === "fish" ? 1 : Math.max(1, (byId.get(t)!.collapsed ? [] : (tree.children.get(t) ?? [])).reduce((sum, c) => sum + weigh(c), 0)));
  const total = mains.reduce((sum, t) => sum + weigh(t), 0);
  let sofar = 0;
  const at = new Map(
    mains.map((t, i) => {
      const w = weigh(t);
      const first = how === "both" ? i === 0 || sofar + w / 2 <= total / 2 : how === "right";
      sofar += w;
      return [t, tree.style === "fish" ? { x: root.x - 1e5 + i * 1000, y: first ? root.y - 1000 : root.y + 1000 } : { x: first ? root.x + 1000 : root.x - 1000, y: i }] as const;
    }),
  );
  return withTreesSettled({ ...template, nodes: template.nodes.map((n) => (at.has(n.id) ? { ...n, ...at.get(n.id)! } : n)) }, { containerKinds: kindsOf(options) });
}

/** A tree drawn as one of another style (a mind map as a fishbone, say), every topic in the order it stood. */
export function restyleTree(template: DiagramTemplate, id: string, style: TreeStyle, options: TreeEditOptions = {}): DiagramTemplate {
  const tree = treeHolding(template, id);
  if (!tree || tree.style === style) return template;
  const doc = asStyle(template, new Set(topicsOf(tree)), style);
  const root = doc.nodes.find((n) => n.id === tree.root)!;
  if (style === "org") {
    // One under another in that order, which is one column to read.
    const at = new Map([...tree.children].flatMap(([, children]) => children.map((id, i) => [id, { x: root.x, y: i }] as const)));
    return withTreesSettled({ ...doc, nodes: doc.nodes.map((n) => (at.has(n.id) ? { ...n, ...at.get(n.id)! } : n)) }, { containerKinds: kindsOf(options) });
  }
  // All to one side in that order, for `balanceTree` to share out as the new style does.
  const at = new Map(
    [...tree.children].flatMap(([parent, children]) =>
      children.map((id, i) => [id, parent !== tree.root ? { y: i } : style === "fish" ? { x: root.x - 1e5 + i * 1000, y: root.y - 1000 } : { x: root.x + 1000, y: i }] as const),
    ),
  );
  return balanceTree({ ...doc, nodes: doc.nodes.map((n) => (at.has(n.id) ? { ...n, ...at.get(n.id)! } : n)) }, tree.root, "both", options);
}

/** A topic and what is under it as an indented Markdown list, as `parseOutline` reads one. */
export function outlineOf(template: Pick<DiagramTemplate, "nodes" | "edges">, id: string): string {
  const tree = treeHolding(template, id);
  if (!tree) return "";
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const lines: string[] = [];
  const say = (t: string, depth: number) => {
    const node = byId.get(t)!;
    lines.push(`${"  ".repeat(depth)}- ${tree.style === "org" ? writePerson(node) : node.label.replace(/\s+/g, " ").trim()}`);
    tree.children.get(t)?.forEach((c) => say(c, depth + 1));
  };
  say(id, 0);
  return `${lines.join("\n")}\n`;
}

export interface AddTopicsResult {
  template: DiagramTemplate;
  nodeIds: string[];
  edgeIds: string[];
}

/** Build an outline under a topic, or, with `at` null, as a tree of its own with nothing under it yet but what it says. */
function growOutline(template: DiagramTemplate, items: readonly OutlineItem[], at: string | null, style: TreeStyle, parentId: string | null, rootId?: string, team?: string): { doc: DiagramTemplate; nodeIds: string[]; edgeIds: string[]; tops: string[] } {
  let doc = template;
  const nodeIds: string[] = [];
  const edgeIds: string[] = [];
  const make = (item: OutlineItem, under: string | null): string => {
    const said = style === "org" ? readPerson(item.label) : { label: item.label.trim() };
    const label = said.label || treeWords(style).fresh;
    const id = !nodeIds.length && rootId ? rootId : uniqueId(doc, label);
    doc = { ...doc, nodes: [...doc.nodes, { id, icon: "none", description: "", ...(team ? { team } : {}), ...said, label, kind: TREE_STYLES[style].kind, parentId, x: 0, y: 0, w: 44, h: 28 } as DiagramNode] };
    nodeIds.push(id);
    if (under) {
      doc = branchTo(doc, style, under, id);
      edgeIds.push(doc.edges[doc.edges.length - 1]!.id);
    }
    for (const child of item.children) make(child, id);
    return id;
  };
  const tops = items.map((item) => make(item, at));
  return { doc, nodeIds, edgeIds, tops };
}

/** An outline built under a topic, after what is there. Null when there is nothing to build or `at` is no topic. */
export function addTopics(template: DiagramTemplate, items: readonly OutlineItem[], at: string, options: TreeEditOptions = {}): AddTopicsResult | null {
  const tree = treeHolding(template, at);
  if (!tree || !items.length) return null;
  const opened = foldTopics(template, [at], false, options);
  const home = template.nodes.find((n) => n.id === at)!;
  const { doc, nodeIds, edgeIds } = growOutline(opened, items, at, tree.style, home.parentId ?? null, undefined, tree.style === "org" ? home.team : undefined);
  return { template: withTreesSettled(doc, { containerKinds: kindsOf(options), fresh: new Set(nodeIds) }), nodeIds, edgeIds };
}

export interface NewTreeOptions extends TreeEditOptions {
  /** What the middle says, when the outline has more than one item at its top. */
  label?: string;
  /** The middle's id, which nothing in the document may have. Default: made from what it says. */
  id?: string;
  /** The frame it goes in. */
  parentId?: string | null;
  /** Where the middle goes. Without it, the tree stands at the canvas's corner, for something else to place. */
  at?: { x: number; y: number };
}

/**
 * A new mind map, fishbone or organisation chart from an outline. Its one top item is the middle;
 * with several, `label` is, and they are the main branches.
 */
export function newTree(template: DiagramTemplate, style: TreeStyle, items: readonly OutlineItem[], options: NewTreeOptions = {}): AddTopicsResult & { rootId: string } {
  const one = items.length === 1 && options.label === undefined;
  const all: OutlineItem[] = one ? [...items] : [{ label: options.label?.trim() || treeWords(style).start, children: [...items] }];
  const { doc, nodeIds, edgeIds, tops } = growOutline(template, all, null, style, options.parentId ?? null, options.id);
  const root = tops[0]!;
  const settled = withTreesSettled(
    options.at ? { ...doc, nodes: doc.nodes.map((n) => (n.id === root ? { ...n, ...options.at! } : n)) } : doc,
    { containerKinds: kindsOf(options), fresh: new Set(nodeIds.filter((id) => id !== root)) },
  );
  return { template: settled, nodeIds, edgeIds, rootId: root };
}

const LIST = (...labels: string[]): OutlineItem[] => labels.map((label) => ({ label, children: [] }));

/** What each ready-made tree starts with. */
export const TREE_STARTERS: ReadonlyArray<{ id: string; label: string; description: string; style: TreeStyle; root: string; items: OutlineItem[] }> = /* @__PURE__ */ (() => [
  { id: "mind-map", label: "Mind map", description: "A middle, and branches out from it", style: "mind" as const, root: "Main idea", items: LIST("Branch 1", "Branch 2", "Branch 3", "Branch 4") },
  { id: "fishbone", label: "Fishbone", description: "A problem, and what may be behind it: people, process, equipment…", style: "fish" as const, root: "The problem", items: LIST("People", "Process", "Equipment", "Materials", "Measurement", "Environment") },
  { id: "fishbone-service", label: "Fishbone for a service", description: "A problem, by place, people, process and policy", style: "fish" as const, root: "The problem", items: LIST("Policy", "Process", "People", "Place") },
  { id: "fishbone-support", label: "Fishbone for support work", description: "A problem, by surroundings, suppliers, systems and skills", style: "fish" as const, root: "The problem", items: LIST("Surroundings", "Suppliers", "Systems", "Skills") },
  {
    id: "org-chart",
    label: "Organisation chart",
    description: "Who reports to whom, each with their job",
    style: "org" as const,
    root: "Name, Director",
    items: ["Operations", "Product", "Finance"].map((team, i) => ({ label: `Name, Head of ${team}`, children: i < 2 ? LIST(`Name, ${team}`, `Name, ${team}`) : [] })),
  },
])();

/** The boxes that stand somewhere else after an edit, or are another size. */
export function movedBetween(before: DiagramTemplate, after: DiagramTemplate): string[] {
  const was = new Map(before.nodes.map((n) => [n.id, n]));
  return after.nodes.flatMap((n) => {
    const b = was.get(n.id);
    return b && (b.x !== n.x || b.y !== n.y || b.w !== n.w || b.h !== n.h) ? [n.id] : [];
  });
}

/** Which way a key points. */
export type Toward = "left" | "right" | "up" | "down";

/** The topic a key moves to from another: out along the branch, back along it, or to the next one up or down. Undefined where there is none. */
export function topicToward(template: Pick<DiagramTemplate, "nodes" | "edges">, id: string, way: Toward): string | undefined {
  const tree = treeHolding(template, id);
  if (!tree) return undefined;
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const shown = topicsOf({ root: tree.root, children: new Map([...tree.children].filter(([t]) => !byId.get(t)!.collapsed)) });
  const middle = (t: string) => ({ x: byId.get(t)!.x + byId.get(t)!.w / 2, y: byId.get(t)!.y + byId.get(t)!.h / 2 });
  const from = middle(id);
  const nearest = (ids: readonly string[], far: (p: Hint) => number) => [...ids].sort((a, b) => far(middle(a)) - far(middle(b)))[0];
  if (tree.style === "mind") {
    const sideOf = (t: string): TreeSide | undefined => {
      for (let at: string | undefined = t; at !== undefined; at = tree.parent.get(at)) if (tree.side.has(at)) return tree.side.get(at);
      return undefined;
    };
    const depth = (t: string) => {
      let d = 0;
      for (let at = tree.parent.get(t); at !== undefined; at = tree.parent.get(at)) d += 1;
      return d;
    };
    const side = sideOf(id);
    if (way === "left" || way === "right") {
      if (side && side !== way) return tree.parent.get(id);
      const out = (byId.get(id)!.collapsed ? [] : (tree.children.get(id) ?? [])).filter((c) => side || tree.side.get(c) === way);
      return nearest(out, (p) => Math.abs(p.y - from.y));
    }
    const beside = shown.filter((t) => t !== id && depth(t) === depth(id) && sideOf(t) === side && (way === "up" ? middle(t).y < from.y : middle(t).y > from.y));
    return nearest(beside, (p) => Math.abs(p.y - from.y));
  }
  if (tree.style === "org") return towardPerson(tree, byId, shown, id, way);
  // Along bones, whatever is nearest that way.
  const ahead = shown.filter((t) => {
    const p = middle(t);
    const [dx, dy] = [p.x - from.x, p.y - from.y];
    if (t === id) return false;
    return way === "left" ? dx < 0 && Math.abs(dy) <= Math.abs(dx) : way === "right" ? dx > 0 && Math.abs(dy) <= Math.abs(dx) : way === "up" ? dy < 0 && Math.abs(dx) <= Math.abs(dy) * 2 : dy > 0 && Math.abs(dx) <= Math.abs(dy) * 2;
  });
  return nearest(ahead, (p) => (way === "left" || way === "right" ? Math.abs(p.x - from.x) + 2 * Math.abs(p.y - from.y) : Math.abs(p.y - from.y) + Math.abs(p.x - from.x))) ?? (way === "right" ? tree.parent.get(id) : undefined);
}

/** Whether somebody stands in a column of those they are level with (their line comes in at their side), and not in a row. */
export const inColumn = (tree: Tree, edges: readonly Pick<DiagramEdge, "id" | "end">[], id: string): boolean => {
  const side = edges.find((e) => e.id === tree.edge.get(id))?.end?.side;
  return side === "left" || side === "right";
};

/** The person a key goes to: up to who they report to, down to who reports to them, along to whoever stands beside them; in a column, the one over and the one under first. */
function towardPerson(tree: Tree, byId: ReadonlyMap<string, DiagramNode>, shown: readonly string[], id: string, way: Toward): string | undefined {
  const from = byId.get(id)!;
  const parent = tree.parent.get(id);
  const least = (ids: readonly string[], far: (n: DiagramNode) => number) => [...ids].sort((a, b) => far(byId.get(a)!) - far(byId.get(b)!))[0];
  if (way === "up" || way === "down") {
    const own = way === "down" && !from.collapsed ? (tree.children.get(id) ?? []) : [];
    if (own.length) return least(own, (n) => Math.abs(n.x - from.x) + 4 * Math.abs(n.y - from.y));
    const column = (parent === undefined ? [] : tree.children.get(parent)!).filter((c) => c !== id && Math.abs(byId.get(c)!.x - from.x) < from.w / 2 && (way === "up" ? byId.get(c)!.y < from.y : byId.get(c)!.y > from.y));
    return least(column, (n) => Math.abs(n.y - from.y)) ?? (way === "up" ? parent : undefined);
  }
  const ahead = shown.filter((t) => (way === "left" ? byId.get(t)!.x < from.x : byId.get(t)!.x > from.x) && Math.abs(byId.get(t)!.y - from.y) < from.h);
  return least(ahead, (n) => Math.abs(n.x - from.x) + 4 * Math.abs(n.y - from.y)) ?? (parent !== undefined && (way === "left" ? byId.get(parent)!.x < from.x : byId.get(parent)!.x > from.x) ? parent : undefined);
}

type Rect = { x: number; y: number; w: number; h: number };

/** What letting go of a dragged topic does: it goes under another, or beside one. */
export interface TopicDrop {
  at: string;
  place: "under" | "before" | "after";
  /** Set when before and after are to its left and right, and not over and under it. */
  across?: true;
}

/** How far past a topic's end still counts as going under it, and how near above or below one as going beside it. */
const DROP_OUT = 40;
const DROP_BESIDE = 12;

/**
 * Where a topic held at `p` would go: under the topic it is over or just past
 * the end of, or between two it is held between. Null over open canvas, where
 * it stays under what it was under and only its place among those is read.
 * `boxes` are the topics as they are drawn, without those being dragged.
 */
export function topicDropAt(template: Pick<DiagramTemplate, "nodes" | "edges">, boxes: ReadonlyMap<string, Rect>, p: { x: number; y: number }): TopicDrop | null {
  let best: (TopicDrop & { far: number }) | null = null;
  const offer = (drop: TopicDrop, far: number) => {
    if (!best || far < best.far) best = { ...drop, far };
  };
  for (const tree of treesOf(template.nodes, template.edges)) {
    for (const id of topicsOf(tree)) {
      const b = boxes.get(id);
      if (!b) continue;
      const root = id === tree.root;
      if (tree.style === "org") {
        // Over somebody, or just under them, is reporting to them; near an edge is beside them, whichever way those they are level with run.
        const across = !root && !inColumn(tree, template.edges, id);
        const [aside, below] = across ? [DROP_BESIDE, DROP_OUT] : [0, DROP_BESIDE];
        if (p.x < b.x - aside || p.x > b.x + b.w + aside || p.y < b.y - (across || root ? 0 : DROP_BESIDE) || p.y > b.y + b.h + (root ? DROP_OUT : below)) continue;
        const share = across ? (p.x - b.x) / b.w : (p.y - b.y) / b.h;
        const place = root ? "under" : share < (across ? 0.2 : 0.25) ? "before" : share > (across ? 0.8 : 0.75) ? "after" : "under";
        offer({ at: id, place, ...(across && place !== "under" ? { across: true } : {}) }, Math.hypot(p.x - b.x - b.w / 2, p.y - b.y - b.h / 2));
        continue;
      }
      const main = tree.side.get(id);
      let side = main;
      for (let at = tree.parent.get(id); !side && at !== undefined; at = tree.parent.get(at)) side = tree.side.get(at);
      const left = tree.style === "fish" || side === "left";
      const [from, to] = root ? [b.x, b.x + b.w] : [b.x - (left ? DROP_OUT : 0), b.x + b.w + (left ? 0 : DROP_OUT)];
      if (p.x < from || p.x > to) continue;
      const far = Math.abs(p.y - b.y - b.h / 2);
      // The middle, and a category on its rib, only take what goes under them.
      if (root || (tree.style === "fish" && main)) {
        if (p.y >= b.y && p.y <= b.y + b.h) offer({ at: id, place: "under" }, far);
        continue;
      }
      if (p.y < b.y - DROP_BESIDE || p.y > b.y + b.h + DROP_BESIDE) continue;
      const share = (p.y - b.y) / b.h;
      offer({ at: id, place: share < 0.25 ? "before" : share > 0.75 ? "after" : "under" }, far);
    }
  }
  if (!best) return null;
  const { at, place, across } = best as TopicDrop;
  return { at, place, ...(across ? { across } : {}) };
}
