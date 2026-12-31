/**
 * trees.ts — mind maps, fishbones and organisation charts: trees that place
 * themselves.
 *
 * All are ordinary boxes joined by ordinary lines, from what a thing is under
 * to the thing, so everything that reads a diagram reads them: the hierarchy
 * view, the exports, an agent. What is their own is that nobody places them.
 * A mind map's topics stand in columns out from its middle, on both sides; a
 * fishbone's categories hang on a spine that runs to the problem at its head,
 * and its causes stand along the ribs; an organisation chart's people stand in
 * a row under who they report to, or in a column where that reads better
 * (`layOrg`). `settleTrees` works every place, every
 * size and every line out from what is under what, each time a document is
 * read, the way a chart puts its boxes on their values (charts.ts).
 *
 * Two things are said by where a box stands, and by nothing else: the order of
 * what is under one topic (down the page), and which side of the middle, or of
 * the spine, a main branch is on. Reading them back off the page is what makes
 * dragging a branch above its neighbour, or across to the other side, work with
 * nothing else to store. A box with no place yet comes after the one written
 * before it, and new main branches are shared out between the two sides.
 *
 * What a topic looks like comes from how deep it is (`treeLooks`): the middle
 * is solid, a main branch is a tinted box, everything under it is words on a
 * line. In a mind map each main branch has a colour of its own, which what is
 * under it takes, unless somebody gave it one. A person is a card, in the
 * colour of their team. None of that is stored either.
 */
import { fittedBox, type FitContext } from "./fit-labels";
import { layOrg } from "./org-layout";
import { routeOrgLinks } from "./org-links";
import { knownRelation, relationDressing } from "./relations";
import { titleWidthBound } from "./text";
import { wrappedBoxSize, type DiagramEdge, type DiagramNode, type EdgeAnchorSide } from "./schema";

export const TOPIC_KIND = "mind-topic";
export const CAUSE_KIND = "fish-cause";
export const PERSON_KIND = "org-person";
export type TreeStyle = "mind" | "fish" | "org";

interface StyleDef {
  kind: string;
  /** The line from a topic to one under it. */
  branch: string;
  /** Any other line between two of them. */
  link: string;
}
export const TREE_STYLES: Readonly<Record<TreeStyle, StyleDef>> = {
  mind: { kind: TOPIC_KIND, branch: "mind-branch", link: "mind-link" },
  fish: { kind: CAUSE_KIND, branch: "fish-bone", link: "fish-link" },
  org: { kind: PERSON_KIND, branch: "org-line", link: "org-dotted" },
};

export const treeStyleOf = (kind: unknown): TreeStyle | undefined => (kind === TOPIC_KIND ? "mind" : kind === CAUSE_KIND ? "fish" : kind === PERSON_KIND ? "org" : undefined);
/** A box that is part of a mind map, a fishbone or an organisation chart. */
export const isTopicKind = (kind: unknown): boolean => treeStyleOf(kind) !== undefined;
/** A line that says what is under what in one. */
export const isBranch = (relation: string | undefined): boolean => relation === TREE_STYLES.mind.branch || relation === TREE_STYLES.fish.branch || relation === TREE_STYLES.org.branch;

export type TreeSide = "left" | "right" | "top" | "bottom";

type NodeLike = Pick<DiagramNode, "id" | "kind" | "label" | "x" | "y" | "w" | "h"> &
  Partial<Pick<DiagramNode, "parentId" | "zoneId" | "color" | "collapsed" | "attached" | "outside" | "fontSize" | "description" | "icon" | "wrap" | "locked" | "team">>;
type EdgeLike = Pick<DiagramEdge, "id" | "source" | "target"> & Partial<Pick<DiagramEdge, "relation">>;

export interface Tree {
  style: TreeStyle;
  root: string;
  /** Every topic with something under it, and what is under it in order. */
  children: Map<string, string[]>;
  /** What each is under. The root is not in it. */
  parent: Map<string, string>;
  /** The line each hangs by. */
  edge: Map<string, string>;
  /** Which side each main branch is on. An organisation chart has none. */
  side: Map<string, TreeSide>;
}

/** The topics of a tree, each before what is under it. */
export function topicsOf(tree: Pick<Tree, "root" | "children">, from: string = tree.root): string[] {
  const out: string[] = [];
  const walk = (id: string) => {
    out.push(id);
    tree.children.get(id)?.forEach(walk);
  };
  walk(from);
  return out;
}

/** How deep a topic is: the middle is 0. */
export function topicLevel(tree: Pick<Tree, "parent">, id: string): number {
  let level = 0;
  for (let at = tree.parent.get(id); at !== undefined; at = tree.parent.get(at)) level += 1;
  return level;
}

const rowsIn = (load: ReadonlyMap<TreeSide, number>) => [...load.values()].reduce((sum, v) => sum + v, 0);

/** A box on a canvas of its own: not on another's edge, and not kept for a level. */
const stands = (n: NodeLike) => isTopicKind(n.kind) && !n.attached && !n.outside;

/** As deep as a tree goes, which is far deeper than one is read: what is under that starts another, so that no walk down one runs out of stack. */
const DEEPEST = 400;

/** Which lines are branches: the first to each topic that doesn't close a circle. A line that says nothing of itself is one if it can be. */
function branchesOf(nodes: ReadonlyMap<string, NodeLike>, edges: readonly EdgeLike[]): { parent: Map<string, string>; edge: Map<string, string> } {
  const parent = new Map<string, string>();
  const edge = new Map<string, string>();
  const above = (id: string, of: string) => {
    for (let at: string | undefined = of; at !== undefined; at = parent.get(at)) if (at === id) return true;
    return false;
  };
  const take = (e: EdgeLike) => {
    const [from, to] = [nodes.get(e.source), nodes.get(e.target)];
    if (!from || !to || !stands(from) || !stands(to) || from.kind !== to.kind || parent.has(to.id) || above(to.id, from.id)) return;
    parent.set(to.id, from.id);
    edge.set(to.id, e.id);
  };
  for (const e of edges) if (isBranch(e.relation)) take(e);
  for (const e of edges) if (!e.relation) take(e);
  if (parent.size >= DEEPEST) {
    const under = new Map<string, string[]>();
    for (const [id, at] of parent) under.set(at, [...(under.get(at) ?? []), id]);
    let level = [...under.keys()].filter((id) => !parent.has(id));
    for (let deep = 1; level.length; deep += 1) {
      level = level.flatMap((id) => under.get(id) ?? []);
      if (deep % DEEPEST === 0) for (const id of level) (parent.delete(id), edge.delete(id));
    }
  }
  return { parent, edge };
}

/**
 * Every mind map and fishbone in a document: what is under what, in the order
 * it stands. `fresh` has the boxes with no place of their own to read.
 */
export function treesOf(nodes: readonly NodeLike[], edges: readonly EdgeLike[], fresh?: ReadonlySet<string>): Tree[] {
  const topics = nodes.filter(stands);
  if (!topics.length) return [];
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const { parent, edge } = branchesOf(byId, edges);
  const written = new Map<string, string[]>();
  for (const [child, at] of parent) written.set(at, [...(written.get(at) ?? []), child]);
  const isFresh = (id: string) => !!fresh?.has(id);
  /**
   * People read a column at a time, from the left: in a row each is a column
   * of one. What is nearer another's middle than half a card is in its column.
   */
  const inColumns = (ids: readonly string[]): Map<string, number> => {
    const at = ids.map((id) => ({ id, x: byId.get(id)!.x + byId.get(id)!.w / 2, y: byId.get(id)!.y, w: byId.get(id)!.w }));
    const columns: Array<typeof at> = [];
    for (const p of [...at].sort((a, b) => a.x - b.x)) {
      const last = columns[columns.length - 1];
      if (last && p.x - last[0]!.x < Math.min(p.w, last[0]!.w) / 2) last.push(p);
      else columns.push([p]);
    }
    return new Map(columns.flatMap((c) => c.sort((a, b) => a.y - b.y)).map((p, i) => [p.id, i]));
  };
  /** In the order of what `along` reads of those that have a place, the rest each after the one written before it. */
  const ordered = (ids: readonly string[], along: (n: NodeLike) => number): string[] => {
    const placed = ids.filter((id) => !isFresh(id));
    const rank = new Map(placed.map((id, i) => [id, { v: along(byId.get(id)!), i }]));
    const out = [...placed].sort((a, b) => rank.get(a)!.v - rank.get(b)!.v || rank.get(a)!.i - rank.get(b)!.i);
    ids.forEach((id, i) => {
      if (!isFresh(id)) return;
      const before = i ? out.indexOf(ids[i - 1]!) : -1;
      out.splice(before + 1, 0, id);
    });
    return out;
  };
  return topics.flatMap((root): Tree[] => {
    if (parent.has(root.id)) return [];
    const style = treeStyleOf(root.kind)!;
    const children = new Map<string, string[]>();
    const side = new Map<string, TreeSide>();
    /** How many rows a branch takes. */
    const weigh = (id: string): number => Math.max(1, (byId.get(id)!.collapsed ? [] : (written.get(id) ?? [])).reduce((sum, c) => sum + weigh(c), 0));
    const mains = written.get(root.id) ?? [];
    const [first, second]: [TreeSide, TreeSide] = style === "mind" ? ["right", "left"] : ["top", "bottom"];
    const load = new Map<TreeSide, number>([[first, 0], [second, 0]]);
    const put = (id: string, at: TreeSide) => {
      side.set(id, at);
      load.set(at, load.get(at)! + (style === "mind" ? weigh(id) : 1));
    };
    if (style !== "org" && !isFresh(root.id)) {
      for (const id of mains) {
        const n = byId.get(id)!;
        if (!isFresh(id)) put(id, (style === "mind" ? n.x >= root.x : n.y + n.h / 2 < root.y + root.h / 2) ? first : second);
      }
    }
    const rest = style === "org" ? [] : mains.filter((id) => !side.has(id));
    if (!side.size) {
      // A whole new tree fills its first side, then its second; a couple of branches read best on one.
      const total = style === "mind" ? mains.reduce((sum, id) => sum + weigh(id), 0) : mains.length;
      let over = false;
      for (const id of rest) {
        over ||= load.get(first)! > 0 && load.get(first)! + (style === "mind" ? weigh(id) : 1) / 2 > total / 2;
        put(id, over && (style === "fish" || mains.length > 2) ? second : first);
      }
    } else {
      // One more goes where there is less, unless somebody keeps every branch to one side.
      const only = style === "mind" && side.size > 3 ? ([first, second] as const).find((at) => load.get(at) === rowsIn(load)) : undefined;
      for (const id of rest) put(id, only ?? (load.get(second)! < load.get(first)! ? second : first));
    }
    const down = (n: NodeLike) => n.y;
    const across = (n: NodeLike) => n.x + n.w / 2;
    const lay = (id: string) => {
      const own = written.get(id);
      if (!own?.length) return;
      if (style === "org") {
        const turn = inColumns(own.filter((c) => !isFresh(c)));
        children.set(id, ordered(own, (n) => turn.get(n.id)!));
      } else if (id === root.id) {
        const on = (at: TreeSide) => ordered(own.filter((c) => side.get(c) === at), style === "fish" ? across : down);
        children.set(id, [...on(first), ...on(second)]);
      } else children.set(id, ordered(own, down));
      own.forEach(lay);
    };
    lay(root.id);
    const members = new Set(topicsOf({ root: root.id, children }));
    const only = <V>(from: Map<string, V>) => new Map([...from].filter(([id]) => members.has(id)));
    return [{ style, root: root.id, children, parent: only(parent), edge: only(edge), side }];
  });
}

/** Everything that goes with some topics: each with all that is under it. Boxes that are no topics are themselves. */
export function withBranches(template: { nodes: readonly NodeLike[]; edges: readonly EdgeLike[] }, ids: readonly string[]): string[] {
  const topics = new Set(template.nodes.flatMap((n) => (isTopicKind(n.kind) ? [n.id] : [])));
  const picked = ids.filter((id) => topics.has(id));
  if (!picked.length) return [...ids];
  const out = new Set(ids);
  for (const tree of treesOf(template.nodes, template.edges)) {
    for (const id of picked) if (tree.root === id || tree.parent.has(id)) for (const under of topicsOf(tree, id)) out.add(under);
  }
  return [...out];
}

/** Whether a document has a mind map, a fishbone or an organisation chart in it. */
export const hasTrees = (nodes: ReadonlyArray<Pick<NodeLike, "kind">>): boolean => nodes.some((n) => isTopicKind(n.kind));

/** What is folded away: everything under a topic that is `collapsed`. */
export function foldedTopics(nodes: readonly NodeLike[], edges: readonly EdgeLike[]): Set<string> {
  const away = new Set<string>();
  if (!nodes.some((n) => n.collapsed && isTopicKind(n.kind))) return away;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const { parent } = branchesOf(byId, edges);
  for (const id of parent.keys()) {
    for (let at = parent.get(id); at !== undefined; at = parent.get(at)) {
      if (!byId.get(at)?.collapsed) continue;
      away.add(id);
      break;
    }
  }
  return away;
}

// ─── What a topic looks like ─────────────────────────────────────────────────

/** Strong enough to read on a light page and a dark one. */
export const BRANCH_COLORS: readonly string[] = ["#0ea5e9", "#f59e0b", "#10b981", "#f43f5e", "#8b5cf6", "#14b8a6", "#f97316", "#6366f1"];
/** A mind map's middle is set larger than what is round it, and so is a fishbone's problem. */
export const ROOT_FONT = 17;
/** How strong the tint of a main branch is. */
export const BRANCH_TINT = 0.16;

export interface TopicLook {
  style: TreeStyle;
  /** 0 the middle, 1 a main branch, 2 and on what is under those. */
  level: number;
  /** Its own colour, else the one it takes from what it is under. */
  color: string;
  /** Which way its words run to the line it hangs by. */
  align: "left" | "center" | "right";
  /** How many are folded away under it. */
  folded: number;
  /** How many are under it, folded or not: whether there is anything to fold. */
  under: number;
  /** The side what is under it stands on. */
  outward: "left" | "right" | "both" | "down";
}

const FISH_COLOR = "#64748b";
/** The colour of the middle when nobody gave it one. */
const ROOT_COLOR: Record<TreeStyle, string> = { mind: "#475569", fish: "#be123c", org: "#475569" };
/** What the lines of an organisation chart are drawn in: they say who reports to whom, and no more. */
const ORG_LINE = "#64748b";

/** The colour of each team in some charts, by its name, in the order they are first written. */
export function teamColors(nodes: ReadonlyArray<{ kind?: string; team?: string }>): Map<string, string> {
  const out = new Map<string, string>();
  for (const n of nodes) if (n.kind === PERSON_KIND && n.team && !out.has(n.team)) out.set(n.team, BRANCH_COLORS[out.size % BRANCH_COLORS.length]!);
  return out;
}

/**
 * Whether nothing in a document has been put anywhere: it is all at one spot,
 * but for what a tree places round its own middle. Such a document is there to
 * be laid out.
 */
export function placedNowhere(doc: { nodes: readonly NodeLike[]; edges: readonly EdgeLike[] }): boolean {
  const branches = hasTrees(doc.nodes) ? new Set(treesOf(doc.nodes, doc.edges).flatMap((tree) => [...tree.parent.keys()])) : undefined;
  const own = branches ? doc.nodes.filter((n) => !branches.has(n.id)) : doc.nodes;
  return own.length > 1 && own.every((n) => n.x === 0 && n.y === 0);
}

/** The key to those colours: each team, and how many of `shown` are in it. The colours are the whole document's. */
export function teamKey(nodes: ReadonlyArray<{ id: string; kind?: string; team?: string }>, shown: (id: string) => boolean): Array<{ team: string; color: string; count: number }> {
  return [...teamColors(nodes)].flatMap(([team, color]) => {
    const count = nodes.filter((n) => n.kind === PERSON_KIND && n.team === team && shown(n.id)).length;
    return count ? [{ team, color, count }] : [];
  });
}

/** What every topic of a document looks like, by id, and the colour of each branch line, by its id. */
export function treeLooks(nodes: readonly NodeLike[], edges: readonly EdgeLike[]): { nodes: Map<string, TopicLook>; edges: Map<string, string> } {
  const out = { nodes: new Map<string, TopicLook>(), edges: new Map<string, string>() };
  if (!hasTrees(nodes)) return out;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  // A main branch's colour is by when it was written, so that moving one never recolours the rest.
  const written = new Map(edges.map((e, i) => [e.id, i]));
  const teams = teamColors(nodes);
  for (const tree of treesOf(nodes, edges)) {
    // People are in the colour of their team, once anybody has one; until then, of who they report to under the head.
    const org = tree.style === "org";
    const teamed = org && topicsOf(tree).some((id) => byId.get(id)!.team);
    const mains = [...(tree.children.get(tree.root) ?? [])].sort((a, b) => written.get(tree.edge.get(a)!)! - written.get(tree.edge.get(b)!)!);
    const turn = new Map(mains.map((id, i) => [id, BRANCH_COLORS[i % BRANCH_COLORS.length]!]));
    const walk = (id: string, level: number, taken: string, side: TreeSide | undefined, away: boolean): number => {
      const node = byId.get(id)!;
      const color = node.color ?? (teamed ? (teams.get(node.team ?? "") ?? taken) : level === 1 && tree.style !== "fish" && (!org || tree.children.get(id)?.length) ? turn.get(id)! : taken);
      const line = tree.edge.get(id);
      if (line) out.edges.set(line, tree.style === "mind" ? color : org ? ORG_LINE : FISH_COLOR);
      const children = tree.children.get(id) ?? [];
      const hidden = away || !!node.collapsed;
      const next = level === 0 ? (tree.style === "fish" ? FISH_COLOR : color) : color;
      const under = children.reduce((sum, c) => sum + 1 + walk(c, level + 1, next, side ?? tree.side.get(c), hidden), 0);
      out.nodes.set(id, {
        style: tree.style,
        level,
        color,
        align: org || level < 2 ? "center" : tree.style === "fish" || side === "left" ? "right" : "left",
        folded: node.collapsed ? under : 0,
        under,
        outward: org ? "down" : level === 0 && tree.style === "mind" ? "both" : tree.style === "fish" || side === "left" ? "left" : "right",
      });
      return under;
    };
    walk(tree.root, 0, ROOT_COLOR[tree.style], undefined, false);
  }
  return out;
}

/** What the size of a topic starts from, by level: its words only ever widen it, and then wrap. */
const LEAST: ReadonlyArray<{ w: number; h: number }> = [{ w: 120, h: 50 }, { w: 84, h: 36 }, { w: 44, h: 28 }];
/** The least a topic is with more said under its name. */
const TELLING = 176;

/**
 * How much wider a semibold name can draw than its measure, which is of one
 * system's font: DejaVu Sans Bold, what Linux sets it in, is 6 or 7% over it
 * on most names and 13% on the widest. A card has that much to spare, being
 * sized for the larger type of the marketing look too; a topic is set at one
 * size in both, with little air, and would end in an ellipsis there.
 */
const OTHER_FONTS = 1.13;
const semiboldWidth = (text: string, size: number) => Math.ceil(titleWidthBound(text, size) * OTHER_FONTS);

/** How a topic's words are measured: a card, set at one size in every presentation. */
const context: FitContext = {
  shapeOf: () => "card",
  skips: () => false,
  isContainer: () => false,
  isProcess: () => true,
  wrapped: (n, box, hasIcon) => {
    const fit = wrappedBoxSize(
      { label: n.label, description: n.description ?? "", fontSize: n.fontSize ?? 13, kind: n.kind as string, ...(n.date ? { date: n.date } : {}), ...(n.markers ? { markers: n.markers } : {}) },
      box,
      hasIcon,
      "card",
    );
    return { x: box.x, y: box.y, w: fit.w, h: fit.h };
  },
  diamondColumn: (_n, box) => box.w,
  foldAll: false,
};

/** The box a topic's words need, whatever box it has. */
export function topicBox(node: DiagramNode, level: number): Pick<DiagramNode, "w" | "h" | "wrap"> {
  const least = LEAST[Math.min(level, LEAST.length - 1)]!;
  const { wrap: _wrap, ...free } = node;
  const words: DiagramNode = { ...free, ...least, x: 0, y: 0, fontSize: topicFont(node, level) };
  const hasIcon = !!node.icon && node.icon !== "none";
  const fitted = fittedBox({ ...words, description: "" }, context) ?? { ...least, wrap: undefined };
  // In a box of its own a name is semibold and cut at the edge; one that is only words is neither.
  const boxed = level < 2 || !!node.fillColor;
  const roomy = boxed && !fitted.wrap ? 2 * Math.ceil((semiboldWidth(node.label, topicFont(node, level)) + 28 + (hasIcon ? 48 : 0) + (node.url ? 4 : 0)) / 2) : 0;
  const named = { ...fitted, w: Math.max(fitted.w, roomy) };
  // An even height, so that the line to its middle is on a whole pixel and runs level.
  const even = (h: number) => 2 * Math.ceil(h / 2);
  if (!node.description) return { w: named.w, h: even(named.h), ...(named.wrap ? { wrap: true } : {}) };
  const told = context.wrapped({ ...words, wrap: true }, { x: 0, y: 0, w: Math.max(named.w, TELLING), h: least.h }, hasIcon, "card");
  return { w: told.w, h: even(told.h), wrap: true };
}

/** The size a topic's name is set at: its own, else its level's. A person at the top is named as everybody is. */
export const topicFont = (node: Partial<Pick<DiagramNode, "fontSize" | "kind">>, level: number): number =>
  level === 0 && node.kind !== PERSON_KIND && (!node.fontSize || node.fontSize === 13) ? ROOT_FONT : (node.fontSize ?? 13);

/** How wide a person's card is, at the least and the most: everybody's in one chart are as wide as the longest name or job needs. */
const PERSON_WIDTH = { least: 136, most: 204 } as const;
const PERSON_HEIGHT = 48;
const JOB_FONT = 11;

/** The width of every card in an organisation chart. */
export function personWidth(people: readonly DiagramNode[]): number {
  const need = people.map((n) => {
    const chip = n.icon && n.icon !== "none" ? 38 : 0;
    return Math.max(semiboldWidth(n.label, topicFont(n, 1)), n.description ? titleWidthBound(n.description, JOB_FONT) : 0) + 28 + chip;
  });
  return 2 * Math.ceil(Math.min(PERSON_WIDTH.most, Math.max(PERSON_WIDTH.least, ...need)) / 2);
}

/** A person's card, as wide as the rest: the name, and the job under it. */
export function personBox(node: DiagramNode, w: number): Pick<DiagramNode, "w" | "h" | "wrap"> {
  const { wrap: _wrap, ...free } = node;
  const hasIcon = !!node.icon && node.icon !== "none";
  const told = context.wrapped({ ...free, wrap: true, x: 0, y: 0, w, h: 34, fontSize: topicFont(node, 1) }, { x: 0, y: 0, w, h: 34 }, hasIcon, "card");
  return { w, h: 2 * Math.ceil(Math.max(PERSON_HEIGHT, told.h) / 2), wrap: true };
}

/** The size of the mark that says how many are folded away, and how far out from the topic it stands. */
export const FOLD_CHIP = { h: 16, gap: 4 } as const;

/**
 * A topic as it is drawn: its look put in the terms every card is drawn in,
 * a background, a colour, which way its words run. What somebody gave it
 * itself still wins. The canvas and every picture draw this.
 */
export function topicStyle<N extends Partial<Pick<DiagramNode, "kind" | "color" | "fillColor" | "opacity" | "textAlign" | "fontSize">>>(node: N, look: TopicLook): N {
  const card = look.style === "org";
  return {
    ...node,
    color: look.color,
    ...(node.fillColor || (look.level > 1 && !card) ? {} : look.level === 0 && !card ? { fillColor: look.color } : { fillColor: look.color, opacity: BRANCH_TINT }),
    textAlign: node.textAlign ?? look.align,
    fontSize: topicFont(node, look.level),
  };
}

/** Whether a topic is only its words, with no box drawn round them. */
export const wordsOnly = (node: Partial<Pick<DiagramNode, "fillColor">>, look: TopicLook): boolean => look.level > 1 && look.style !== "org" && !node.fillColor;

// ─── Where everything stands ─────────────────────────────────────────────────

export interface Size {
  w: number;
  h: number;
}
export interface Spot {
  x: number;
  y: number;
}
export interface Laid {
  /** The top left corner of each box, on the canvas the tree is on. */
  places: Map<string, Spot>;
  /** How each line runs, by the id of the box it goes to. */
  lines: Map<string, { start: EdgeAnchorSide; /** How far along that side, when not its middle. */ from?: number; end: EdgeAnchorSide; points?: Array<[number, number]> }>;
}

/** Between a topic and those under it. */
const COLUMN = 44;
const FIRST_COLUMN = 64;
const ROW = 8;
const MAIN_ROW = 22;

function layMind(tree: Tree, root: Spot & Size, size: (id: string) => Size, shut: (id: string) => boolean): Laid {
  const places = new Map<string, Spot>([[tree.root, { x: root.x, y: root.y }]]);
  const lines: Laid["lines"] = new Map();
  const heights = new Map<string, number>();
  /** The room under one takes, whether or not it is folded. */
  const spread = (ids: readonly string[], gap: number) => ids.reduce((sum, id) => sum + tall(id), 0) + gap * Math.max(0, ids.length - 1);
  const tall = (id: string): number => {
    const known = heights.get(id);
    if (known !== undefined) return known;
    const own = shut(id) ? [] : (tree.children.get(id) ?? []);
    const h = Math.max(size(id).h, spread(own, ROW));
    heights.set(id, h);
    return h;
  };
  const stack = (ids: readonly string[], at: "left" | "right", edge: number, middle: number, gap: number) => {
    let y = middle - spread(ids, gap) / 2;
    for (const id of ids) {
      const { w, h } = size(id);
      const room = tall(id);
      const spot = { x: Math.round(at === "right" ? edge : edge - w), y: Math.round(y + (room - h) / 2) };
      places.set(id, spot);
      lines.set(id, { start: at, end: at === "right" ? "left" : "right" });
      stack(tree.children.get(id) ?? [], at, at === "right" ? spot.x + w + COLUMN : spot.x - COLUMN, y + room / 2, ROW);
      y += room + gap;
    }
  };
  const mains = tree.children.get(tree.root) ?? [];
  const middle = root.y + root.h / 2;
  stack(mains.filter((id) => tree.side.get(id) !== "left"), "right", root.x + root.w + FIRST_COLUMN, middle, MAIN_ROW);
  stack(mains.filter((id) => tree.side.get(id) === "left"), "left", root.x - FIRST_COLUMN, middle, MAIN_ROW);
  return { places, lines };
}

/** How far a rib leans for each pixel it rises. */
const LEAN = 0.42;
/** From a cause's words to the bone it joins, and back along its line to where the bone of what is under it starts. */
const STUB = 28;
const TWIG = 14;
const CAUSE_ROW = 6;
const RIB_GAP = 34;
const HEAD_GAP = 46;
/** The least a rib is, from its category to the spine, and the room kept clear at each end of it. */
const RIB_LEAST = 64;
const RIB_END = 16;

function layFish(tree: Tree, root: Spot & Size, size: (id: string) => Size, shut: (id: string) => boolean): Laid {
  const places = new Map<string, Spot>([[tree.root, { x: root.x, y: root.y }]]);
  const lines: Laid["lines"] = new Map();
  const spine = root.y + root.h / 2;
  const mains = tree.children.get(tree.root) ?? [];
  /** The causes of a category that show, each before what is under it. */
  const rowsOf = (id: string): string[] => (shut(id) ? [] : (tree.children.get(id) ?? []).flatMap((c) => [c, ...rowsOf(c)]));
  const halves = (["top", "bottom"] as const).map((half) => {
    // From the head back along the spine.
    const ribs = mains.filter((id) => (tree.side.get(id) ?? "top") === half).reverse();
    const need = (id: string) => rowsOf(id).reduce((sum, c) => sum + size(c).h + CAUSE_ROW, 0);
    return { half, ribs, length: Math.max(RIB_LEAST, ...ribs.map((id) => need(id) + 2 * RIB_END)) };
  });

  /** One category's causes down its rib, measured from where the rib meets the spine: their places, and how far left they reach. */
  const along = (category: string, half: "top" | "bottom", length: number) => {
    const spots = new Map<string, { x: number; y: number; join: Spot }>();
    const rib = (y: number) => -LEAN * Math.abs(y);
    const lean = half === "top" ? LEAN : -LEAN;
    const groups = shut(category) ? [] : (tree.children.get(category) ?? []);
    const used = rowsOf(category).reduce((sum, c) => sum + size(c).h + CAUSE_ROW, 0);
    const slack = Math.max(0, length - 2 * RIB_END - used) / (groups.length + 1);
    let y = (half === "top" ? -length : 0) + RIB_END;
    let reach = 0;
    /** `bone`: where the line this one joins is, at a height. */
    const lay = (id: string, bone: (y: number) => number, open: boolean) => {
      const { w, h } = size(id);
      const middle = open ? y + h / 2 : y;
      const join = { x: bone(middle), y: middle };
      const x = join.x - STUB - w;
      spots.set(id, { x, y: middle - h / 2, join });
      if (open) {
        y += h + CAUSE_ROW;
        reach = Math.max(reach, rib(middle) - x);
      }
      const twig = (at: number) => join.x - TWIG + lean * (at - middle);
      for (const c of tree.children.get(id) ?? []) lay(c, twig, open && !shut(id));
    };
    for (const id of tree.children.get(category) ?? []) {
      if (!shut(category)) y += slack;
      lay(id, rib, !shut(category));
    }
    return { spots, reach };
  };

  const laid = halves.map(({ half, ribs, length }) => ribs.map((id) => ({ id, half, length, ...along(id, half, length) })));
  let join = root.x - HEAD_GAP;
  for (let i = 0; i < Math.max(laid[0]!.length, laid[1]!.length); i += 1) {
    const pair = laid.flatMap((half) => (half[i] ? [half[i]!] : []));
    const ahead = laid.flatMap((half) => (half[i + 1] ? [half[i + 1]!] : []));
    for (const { id, half, length, spots } of pair) {
      const { w, h } = size(id);
      const top = half === "top";
      const foot = { x: join - LEAN * length, y: spine + (top ? -length : length) };
      places.set(id, { x: Math.round(foot.x - w / 2), y: Math.round(top ? foot.y - h : foot.y) });
      lines.set(id, { start: "left", end: top ? "bottom" : "top", points: [[Math.round(join), spine]] });
      for (const [cause, at] of spots) {
        const spot = { x: Math.round(join + at.x), y: Math.round(spine + at.y) };
        places.set(cause, spot);
        const under = tree.parent.get(cause)!;
        // Level with the middle of its box, so that it runs straight out of it.
        const level = (id: string) => places.get(id)!.y + size(id).h / 2;
        const point: [number, number] = [Math.round(join + at.join.x), level(cause)];
        const from = spots.get(under);
        lines.set(cause, {
          start: from ? "right" : top ? "bottom" : "top",
          end: "right",
          // Along the line of the one it is under, then down the bone that starts there.
          points: from ? [[Math.round(join + from.join.x - TWIG), level(under)], point] : [point],
        });
      }
    }
    // The next pair stands clear of this one's words, and of its categories'.
    const words = Math.max(...pair.map((r) => r.reach));
    const heads = Math.max(0, ...pair.flatMap((r) => ahead.filter((a) => a.half === r.half).map((a) => (size(r.id).w + size(a.id).w) / 2)));
    join -= Math.max(words, heads, 60) + RIB_GAP;
  }
  return { places, lines };
}

// ─── Settling a document ─────────────────────────────────────────────────────

export interface SettleTreesOptions {
  /** Boxes with no place of their own yet. */
  fresh?: ReadonlySet<string>;
  containerKinds: readonly string[];
}

/** The room a frame keeps round a tree in it, and over it for its name. */
const FRAME_PAD = 24;
const FRAME_HEADER = 48;

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Put every topic of every mind map, fishbone and organisation chart where it belongs, in a box
 * the size of its words, and run every branch the way its notation does. The
 * middle stays where it is. A line that says nothing of itself is a branch
 * where it can be one, and otherwise a link between two topics. The same
 * arrays when nothing changes.
 */
export function settleTrees<N extends DiagramNode>(nodes: readonly N[], edges: readonly DiagramEdge[], options: SettleTreesOptions): { nodes: N[]; edges: DiagramEdge[] } {
  if (!hasTrees(nodes)) return { nodes: nodes as N[], edges: edges as DiagramEdge[] };
  const at = new Map(nodes.map((n) => [n.id, n]));
  const lines = new Map(edges.map((e) => [e.id, e]));
  const containers = new Set(options.containerKinds);
  /** Where the canvas a box is on starts, from inside the frame it is in. */
  const origin = (id: string): Spot => {
    let [x, y] = [0, 0];
    const guard = new Set<string>();
    for (let up = at.get(id)?.parentId; up && !guard.has(up); up = at.get(up)?.parentId) {
      const frame = at.get(up);
      if (!frame || !containers.has(frame.kind as string)) break;
      guard.add(up);
      x += frame.x;
      y += frame.y;
    }
    return { x, y };
  };
  const inside = (id: string, holder: string) => {
    const guard = new Set<string>();
    for (let up = at.get(id)?.parentId; up && !guard.has(up); up = at.get(up)?.parentId) {
      if (up === holder) return true;
      guard.add(up);
    }
    return false;
  };
  const trees = treesOf(nodes, edges, options.fresh);
  const branch = new Set(trees.flatMap((t) => [...t.edge.values()]));
  for (const e of edges) {
    const [from, to] = [at.get(e.source), at.get(e.target)];
    const style = from && to && from.kind === to.kind ? treeStyleOf(from.kind) : undefined;
    const known = !e.relation || isBranch(e.relation);
    // What only looked like a branch, or lost an end that made it one.
    if (!style || !from || !to || !stands(from) || !stands(to)) {
      if (!isBranch(e.relation)) continue;
      const { relation: _relation, start: _start, end: _end, points: _points, routing: _routing, direction: _direction, ...plain } = e;
      lines.set(e.id, plain);
      continue;
    }
    const wanted = branch.has(e.id) ? TREE_STYLES[style].branch : known ? TREE_STYLES[style].link : e.relation;
    if (wanted === e.relation) continue;
    const { start: _start, end: _end, points: _points, routing: _routing, startHead: _startHead, endHead: _endHead, direction: _direction, ...rest } = e;
    lines.set(e.id, { ...rest, relation: wanted, ...relationDressing(knownRelation(wanted!)!) });
  }
  for (const tree of trees) {
    const home = at.get(tree.root)!;
    const wide = tree.style === "org" ? personWidth(topicsOf(tree).map((id) => at.get(id)!)) : 0;
    for (const id of topicsOf(tree)) {
      const n = at.get(id)!;
      const { wrap: _wrap, ...bare } = n;
      const next = {
        ...(n.locked ? n : { ...bare, ...(wide ? personBox(n, wide) : topicBox(n, topicLevel(tree, id))) }),
        // A topic is on the canvas its middle is on.
        ...((n.parentId ?? null) !== (home.parentId ?? null) && !inside(tree.root, id) ? { parentId: home.parentId ?? null } : {}),
      } as N;
      if (!same(next, n)) at.set(id, next);
    }
    const root = at.get(tree.root)!;
    const size = (id: string) => at.get(id)!;
    const shut = (id: string) => !!at.get(id)!.collapsed;
    const laid = (tree.style === "mind" ? layMind : tree.style === "fish" ? layFish : layOrg)(tree, root, size, shut);
    // In a frame it stands clear of the frame's edge and name, and the frame holds it.
    const shown = topicsOf({ root: tree.root, children: new Map([...tree.children].filter(([id]) => !shut(id))) });
    const reach = (of: (id: string) => number, most: (...v: number[]) => number) => most(...shown.map(of));
    const place = (id: string) => laid.places.get(id)!;
    const frame = root.parentId ? at.get(root.parentId) : undefined;
    const framed = !!frame && containers.has(frame.kind as string);
    const dx = framed ? Math.max(0, FRAME_PAD - reach((id) => place(id).x, Math.min)) : 0;
    const dy = framed ? Math.max(0, FRAME_HEADER - reach((id) => place(id).y, Math.min)) : 0;
    if (framed) {
      let need = { w: reach((id) => place(id).x + size(id).w, Math.max) + dx + FRAME_PAD, h: reach((id) => place(id).y + size(id).h, Math.max) + dy + FRAME_PAD };
      const guard = new Set<string>();
      for (let up: N | undefined = frame; up && containers.has(up.kind as string) && !guard.has(up.id); up = up.parentId ? at.get(up.parentId) : undefined) {
        guard.add(up.id);
        const grown = { w: Math.max(up.w, need.w), h: Math.max(up.h, need.h) };
        if (grown.w === up.w && grown.h === up.h) break;
        at.set(up.id, { ...up, ...grown });
        need = { w: up.x + grown.w + FRAME_PAD, h: up.y + grown.h + FRAME_PAD };
      }
    }
    for (const [id, spot] of laid.places) {
      const n = at.get(id)!;
      const [x, y] = [spot.x + dx, spot.y + dy];
      if (n.x !== x || n.y !== y) at.set(id, { ...n, x, y });
    }
    const from = origin(tree.root);
    for (const [id, line] of laid.lines) {
      const e = lines.get(tree.edge.get(id)!)!;
      const { points: _points, start: _start, end: _end, routing: _routing, ...rest } = e;
      const points = line.points?.map(([x, y]): [number, number] => [Math.round(x + dx + from.x), Math.round(y + dy + from.y)]);
      const next: DiagramEdge = {
        ...rest,
        ...(tree.style === "fish" ? { routing: "straight" as const } : tree.style === "org" ? { routing: "orthogonal" as const } : e.routing ? { routing: e.routing } : {}),
        start: { side: line.start, ...(line.from === undefined ? {} : { t: line.from }), auto: true },
        end: { side: line.end, auto: true },
        ...(points ? { points } : {}),
      };
      lines.set(e.id, next);
    }
  }
  dottedLines(trees.filter((t) => t.style === "org"), at, lines, origin);
  const settled = <T extends { id: string }>(was: readonly T[], now: Map<string, T>): T[] => {
    let changed = false;
    const out = was.map((v) => {
      const next = now.get(v.id)!;
      if (next === v || sorted(next) === sorted(v)) return v;
      changed = true;
      return next;
    });
    return changed ? out : (was as T[]);
  };
  return { nodes: settled(nodes, at as Map<string, N>), edges: settled(edges, lines) };
}

/** Run the dashed lines of organisation charts round everybody in them, except one whose way somebody chose. */
function dottedLines<N extends DiagramNode>(charts: readonly Tree[], at: ReadonlyMap<string, N>, lines: Map<string, DiagramEdge>, origin: (id: string) => Spot): void {
  const links = [...lines.values()].filter((e) => e.relation === TREE_STYLES.org.link && (e.routing ?? "orthogonal") === "orthogonal" && [e.start, e.end].every((a) => !a || a.auto));
  if (!charts.length || !links.length) return;
  const cards = new Map<string, Spot & Size>();
  const drawn: Array<Array<[number, number]>> = [];
  for (const tree of charts) {
    const home = origin(tree.root);
    const shown = topicsOf({ root: tree.root, children: new Map([...tree.children].filter(([id]) => !at.get(id)!.collapsed)) });
    for (const id of shown) {
      const n = at.get(id)!;
      cards.set(id, { x: n.x + home.x, y: n.y + home.y, w: n.w, h: n.h });
      const line = lines.get(tree.edge.get(id) ?? "");
      const boss = cards.get(tree.parent.get(id) ?? "");
      if (!line || !boss) continue;
      const own = cards.get(id)!;
      const end: [number, number] = line.end?.side === "top" ? [own.x + own.w / 2, own.y] : [line.end?.side === "right" ? own.x + own.w : own.x, own.y + own.h / 2];
      drawn.push([[boss.x + boss.w * (line.start?.t ?? 0.5), boss.y + boss.h], ...(line.points ?? []), end]);
    }
  }
  const routes = routeOrgLinks(links, cards, drawn);
  for (const e of links) {
    const { points: _points, start: _start, end: _end, routing: _routing, ...rest } = e;
    const way = routes.get(e.id);
    lines.set(e.id, way ? { ...rest, routing: "orthogonal", start: { side: way.start, auto: true }, end: { side: way.end, auto: true }, ...(way.points.length ? { points: way.points } : {}) } : rest);
  }
}

/** A document with every tree in it put in order: see `settleTrees`. The same one when nothing changes. */
export function withTreesSettled<T extends { nodes: DiagramNode[]; edges: DiagramEdge[] }>(template: T, options: SettleTreesOptions): T {
  const { nodes, edges } = settleTrees(template.nodes, template.edges, options);
  return nodes === template.nodes && edges === template.edges ? template : { ...template, nodes, edges };
}

/**
 * The branches of a document drawn again from where its topics stand: what
 * routes lines for everything else leaves these to their notation. The same
 * document when they already run that way.
 */
export function retraceTrees<T extends { nodes: DiagramNode[]; edges: DiagramEdge[] }>(template: T, containerKinds: readonly string[]): T {
  if (!hasTrees(template.nodes)) return template;
  const { edges } = settleTrees(template.nodes, template.edges, { containerKinds });
  return edges === template.edges ? template : { ...template, edges };
}

/** The room a tree takes on its canvas: every topic that shows. */
export function treeBounds(tree: Tree, byId: ReadonlyMap<string, NodeLike>): { x: number; y: number; w: number; h: number } {
  const shown: NodeLike[] = [];
  const walk = (id: string) => {
    const n = byId.get(id)!;
    shown.push(n);
    if (!n.collapsed) tree.children.get(id)?.forEach(walk);
  };
  walk(tree.root);
  const [x, y] = [Math.min(...shown.map((n) => n.x)), Math.min(...shown.map((n) => n.y))];
  return { x, y, w: Math.max(...shown.map((n) => n.x + n.w)) - x, h: Math.max(...shown.map((n) => n.y + n.h)) - y };
}

/**
 * Whole trees just put on a canvas, set down below whatever they would lie
 * over: a tree is as wide as its words, and a step along from the one it was
 * copied off is on top of it. `ids` are the boxes that are new.
 */
export function standTreesClear<T extends { nodes: DiagramNode[]; edges: DiagramEdge[] }>(template: T, ids: Iterable<string>, containerKinds: readonly string[]): T {
  const fresh = new Set(ids);
  let nodes = template.nodes;
  const waiting = new Set(treesOf(nodes, template.edges).flatMap((tree) => (fresh.has(tree.root) ? topicsOf(tree) : [])));
  for (const tree of treesOf(nodes, template.edges)) {
    if (!fresh.has(tree.root)) continue;
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const own = new Set(topicsOf(tree));
    const box = treeBounds(tree, byId);
    const canvas = byId.get(tree.root)!.parentId ?? null;
    const others = nodes.filter((n) => (n.parentId ?? null) === canvas && !own.has(n.id) && !waiting.has(n.id) && !n.outside);
    let y = box.y;
    for (let tries = others.length; tries > 0; tries -= 1) {
      const under = others.filter((n) => n.x < box.x + box.w && box.x < n.x + n.w && n.y < y + box.h && y < n.y + n.h);
      if (!under.length) break;
      y = Math.max(...under.map((n) => n.y + n.h)) + 48;
    }
    for (const id of own) waiting.delete(id);
    if (y !== box.y) nodes = nodes.map((n) => (own.has(n.id) ? { ...n, y: Math.round(n.y + y - box.y) } : n));
  }
  return nodes === template.nodes ? template : withTreesSettled({ ...template, nodes }, { containerKinds });
}

/** The same whatever order its fields were written in. */
const sorted = (v: object) => JSON.stringify(Object.entries(v).filter(([, value]) => value !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));

/** Where what is in a frame is measured from. */
function originOf(byId: ReadonlyMap<string, NodeLike>, frame: string | null | undefined): { x: number; y: number } {
  let [x, y] = [0, 0];
  const guard = new Set<string>();
  for (let up = frame; up && !guard.has(up); up = byId.get(up)?.parentId) {
    guard.add(up);
    x += byId.get(up)?.x ?? 0;
    y += byId.get(up)?.y ?? 0;
  }
  return { x, y };
}

/**
 * What an edit on a canvas did to the middle of a tree, done to the rest of
 * it: dragged across, or into a group, its topics go with it. Whatever moved
 * by itself has been where it says already. The same array when no middle moved.
 */
export function readTrees<N extends NodeLike>(before: readonly NodeLike[], after: readonly N[], edges: readonly EdgeLike[]): N[] {
  if (!hasTrees(after)) return after as N[];
  const was = new Map(before.map((n) => [n.id, n]));
  const now = new Map(after.map((n) => [n.id, n]));
  const next = new Map<string, N>();
  for (const tree of treesOf(after, edges)) {
    const root = now.get(tree.root)!;
    const old = was.get(tree.root);
    if (!old) continue;
    const [dx, dy] = [root.x - old.x, root.y - old.y];
    const moved = (root.parentId ?? null) !== (old.parentId ?? null);
    if (!dx && !dy && !moved) continue;
    const to = originOf(now, root.parentId);
    for (const id of topicsOf(tree)) {
      if (id === tree.root) continue;
      const n = now.get(id)!;
      const prior = was.get(id);
      // Taken along by the hand that dragged the middle, into a frame or out of one: it stands where it was let go of, said from there.
      if (moved && prior && (prior.x !== n.x || prior.y !== n.y) && (prior.parentId ?? null) === (n.parentId ?? null) && (n.parentId ?? null) === (old.parentId ?? null)) {
        const from = originOf(now, n.parentId);
        next.set(id, { ...n, x: n.x + from.x - to.x, y: n.y + from.y - to.y, parentId: root.parentId ?? null });
        continue;
      }
      if (!prior || prior.x !== n.x || prior.y !== n.y || (prior.parentId ?? null) !== (n.parentId ?? null) || (n.parentId ?? null) !== (old.parentId ?? null)) continue;
      next.set(id, { ...n, x: n.x + dx, y: n.y + dy, ...(moved ? { parentId: root.parentId ?? null } : {}) });
    }
  }
  return next.size ? after.map((n) => next.get(n.id) ?? n) : (after as N[]);
}
