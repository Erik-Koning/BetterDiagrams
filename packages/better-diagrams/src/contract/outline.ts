/**
 * outline.ts — an indented list, as people paste one, built as a hierarchy of
 * boxes.
 *
 * People already write hierarchies as outlines: a Markdown list in a doc, a
 * numbered plan, headings with bullets under them, a tab-indented dump from a
 * note app. Two steps turn one into boxes:
 *
 *  1. PARSE (`parseOutline`). Each line that says something is an item; how
 *     far it is indented says what it is under. Markdown bullets (`-`, `*`,
 *     `+`, `•`), numbers (`1.`, `1)`), checkboxes (`- [ ]`, `- [x]`) and plain
 *     lines are all items; headings (`#`, `##` …) nest by their level, and
 *     what follows a heading is under it. Indentation is compared with the
 *     indents still open above it rather than counted in steps, so tabs,
 *     two spaces, four, and a mix of them all read as they look. Emphasis and
 *     code marks are taken off the words.
 *
 *  2. BUILD (`addOutline`). A box for each item and a line from each box to
 *     each item under it — what the hierarchy reads as "under". The top items
 *     hang under a box when one is given, else they are new top boxes. The
 *     boxes are laid out as a tidy tree out along the flow, each item's
 *     children side by side across it in the outline's order, and the tree is
 *     set down as one block where a box added there would go: beside that
 *     box's other children, after the last (place-branch.ts), or after what
 *     the level holds. Nothing that was there moves, except to make room the
 *     way `addSibling` makes it.
 */
import { layoutGaps } from "./arrange";
import { addEdge, uniqueId } from "./edit";
import { branchFlow, placeBranch, type Axis } from "./place-branch";
import { placeAdded } from "./place-added";
import { addTopics, movedBetween, newTree } from "./tree-edit";
import { treeStyleOf } from "./trees";
import {
  ANNOTATION_KINDS,
  CONTAINER_KINDS,
  KIND_DEFAULT_SIZE,
  POINT_KINDS,
  hangAbove,
  hangBelow,
  isGlyphKind,
  type DiagramNode,
  type DiagramTemplate,
} from "./schema";

/** One line of an outline, and the lines under it. */
export interface OutlineItem {
  label: string;
  children: OutlineItem[];
}

export interface AddOutlineOptions {
  /** The box the outline's top items hang under. Unset or null, they are new top boxes. */
  under?: string | null;
  /**
   * Without `under`: the frame or card whose canvas the new top boxes go on.
   * Unset or null, the top canvas. With `under`, the boxes go on its level.
   */
  frame?: string | null;
  /** The kind of every new box. Unset, the document's usual box kind (else `service`). */
  kind?: string;
  containerKinds?: readonly string[];
  /** Kinds that are people, who stand beside the hierarchy. Defaults to `["actor"]`. */
  actorKinds?: readonly string[];
  /** The gap between boxes side by side. Unset, the document's own (`layoutGaps`). */
  nodeGap?: number;
  /** The gap between a box and the boxes under it, along the flow. Unset, the document's own. */
  rankGap?: number;
}

export interface AddOutlineResult {
  template: DiagramTemplate;
  /** The new boxes, in the outline's order: each item, then what is under it. */
  nodeIds: string[];
  /** The new lines, from each box to each item under it (and from `under` to each top item). */
  edgeIds: string[];
  /** What else moved to make room. Empty when there was room already. */
  moved: string[];
}

// ─── Parse ───────────────────────────────────────────────────────────────────

/** Columns a tab advances to the next multiple of. */
const TAB = 4;

/** How far a line is indented, in columns, and the rest of it. */
function indentOf(line: string): { indent: number; text: string } {
  let col = 0;
  let i = 0;
  for (; i < line.length; i++) {
    const ch = line[i];
    if (ch === " " || ch === " ") col += 1;
    else if (ch === "\t") col += TAB - (col % TAB);
    else break;
  }
  return { indent: col, text: line.slice(i) };
}

/**
 * The words of an item without the marks round them: emphasis (`**`, `__`,
 * `*`, `_`, `~~`), code ticks, and a link's address (its text stays).
 * Underscores inside a word (`snake_case`) are part of it.
 */
function plainWords(text: string): string {
  // Nobody's name for anything, and each mark in it would be looked for to its end.
  if (text.length > 2000) return text.replace(/\s+/g, " ").trim();
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`+([^`]*)`+/g, "$1")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/(^|[^\w*])\*(?=\S)(.+?)(?<=\S)\*(?![\w*])/g, "$1$2")
    .replace(/(^|[^\w])_(?=\S)(.+?)(?<=\S)_(?!\w)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

/** A heading's level and words; null for a line that isn't one. */
function headingOf(text: string): { level: number; label: string } | null {
  const level = /^#{1,6}(?=\s|$)/.exec(text)?.[0].length;
  if (!level) return null;
  let label = text.slice(level).trim();
  // Signs that close it stand apart from its words: the one in "C#" is part of them.
  let end = label.length;
  while (label[end - 1] === "#") end -= 1;
  if (!end || /\s/.test(label[end - 1]!)) label = label.slice(0, end).trim();
  return { level, label };
}

/** A list item's words with its bullet, number or checkbox taken off. */
function itemText(text: string): string {
  return text
    .replace(/^(?:[-*+•◦▪‣]|\d{1,9}[.)])(?:\s+|$)/, "")
    .replace(/^\[[ xX]?\](?:\s+|$)/, "");
}

/** A line that is part of the page, not an item: a rule, or a code fence round the list. */
const isFurniture = (text: string) => /^(?:([-*_])(?:\s*\1){2,}|```.*|~~~.*)$/.test(text);

/**
 * An indented list as people paste it, as items and the items under them.
 * See the file comment for what it reads. Blank lines, rules and code fences
 * are skipped; a single line is one item; nothing is an empty list.
 */
export function parseOutline(text: string): OutlineItem[] {
  const roots: OutlineItem[] = [];
  /** The headings still open, outermost first. */
  const headings: Array<{ level: number; item: OutlineItem }> = [];
  /** The list items still open under the current heading, by indent, outermost first. */
  let open: Array<{ indent: number; item: OutlineItem }> = [];
  const childrenOf = (parent: OutlineItem | undefined) => (parent ? parent.children : roots);

  for (const raw of text.split(/\r\n|\r|\n/)) {
    const { indent, text: body } = indentOf(raw.trimEnd());
    if (!body || isFurniture(body)) continue;
    const heading = headingOf(body);
    if (heading) {
      const label = plainWords(heading.label);
      if (!label) continue;
      while (headings.length && headings[headings.length - 1]!.level >= heading.level) headings.pop();
      const item: OutlineItem = { label, children: [] };
      childrenOf(headings[headings.length - 1]?.item).push(item);
      headings.push({ level: heading.level, item });
      open = [];
      continue;
    }
    const label = plainWords(itemText(body));
    if (!label) continue;
    // Under the nearest open item indented less than this one: an indent
    // between two open ones is under the shallower, beside the deeper.
    while (open.length && open[open.length - 1]!.indent >= indent) open.pop();
    const item: OutlineItem = { label, children: [] };
    childrenOf(open[open.length - 1]?.item ?? headings[headings.length - 1]?.item).push(item);
    open.push({ indent, item });
  }
  return roots;
}

// ─── Build ───────────────────────────────────────────────────────────────────

/** The narrowest gap kept between boxes side by side. */
const MIN_GAP = 24;

/**
 * The kind a document's boxes mostly are, leaving out frames, notes, points,
 * people and glyphs: what a new box among them is, unless asked otherwise.
 * `service` for a document with none.
 */
function usualKind(template: DiagramTemplate, containerKinds: readonly string[], actorKinds: readonly string[]): string {
  const skip = new Set([...containerKinds, ...ANNOTATION_KINDS, ...POINT_KINDS, ...actorKinds]);
  const counts = new Map<string, number>();
  for (const n of template.nodes) {
    const kind = n.kind as string;
    if (skip.has(kind) || isGlyphKind(kind)) continue;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  let best = "service";
  let most = 0;
  for (const [kind, count] of counts) {
    if (count > most) {
      best = kind;
      most = count;
    }
  }
  return best;
}

/** An item as a box of the tree being laid out. */
interface Branch {
  id: string;
  children: Branch[];
}

/**
 * Build `items` as boxes with a line from each to each item under it: under
 * the box `under`, or as new top boxes. See the file comment for where they
 * go. Pure; the input is never touched. Null when there is nothing to build,
 * or `under` or `frame` isn't there.
 */
export function addOutline(template: DiagramTemplate, items: readonly OutlineItem[], options: AddOutlineOptions = {}): AddOutlineResult | null {
  if (!items.length) return null;
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const under = options.under ? byId.get(options.under) : undefined;
  if (options.under && !under) return null;
  if (!under && options.frame && !byId.has(options.frame)) return null;
  // Under a topic an outline is more of its mind map, and one of topics is a map of its own (tree-edit.ts).
  const style = treeStyleOf(options.kind ?? under?.kind);
  if (under && style && treeStyleOf(under.kind) === style) {
    const grown = addTopics(template, items, under.id, options);
    return grown && { ...grown, moved: movedBetween(template, grown.template) };
  }
  if (!under && style) {
    const made = newTree(template, style, items, { ...(options.containerKinds ? { containerKinds: options.containerKinds } : {}), parentId: options.frame ?? null });
    const placed = template.nodes.length ? placeAdded(made.template, [made.rootId], options).template : made.template;
    return { template: placed, nodeIds: made.nodeIds, edgeIds: made.edgeIds, moved: movedBetween(template, placed) };
  }
  const parentId = under ? (under.parentId && byId.has(under.parentId) ? under.parentId : null) : (options.frame ?? null);
  const containerKinds = options.containerKinds ?? CONTAINER_KINDS;
  const kind = options.kind ?? usualKind(template, containerKinds, options.actorKinds ?? ["actor"]);
  const preset = KIND_DEFAULT_SIZE[kind] ?? KIND_DEFAULT_SIZE.default!;

  // ── The boxes and their lines, all on one spot for now ───────────────────
  let doc = template;
  const nodeIds: string[] = [];
  const edgeIds: string[] = [];
  const make = (item: OutlineItem, from: string | null): Branch => {
    const label = item.label.trim() || kind;
    const id = uniqueId(doc, label);
    const node = { id, label, kind, icon: "none", description: "", parentId, x: 0, y: 0, w: preset.w, h: preset.h } as DiagramNode;
    doc = { ...doc, nodes: [...doc.nodes, node] };
    nodeIds.push(id);
    if (from) {
      doc = addEdge(doc, { label: "", source: from, target: id });
      edgeIds.push(doc.edges[doc.edges.length - 1]!.id);
    }
    return { id, children: item.children.map((child) => make(child, id)) };
  };
  const tops = items.map((item) => make(item, under?.id ?? null));

  const placing = {
    ...(options.containerKinds ? { containerKinds: options.containerKinds } : {}),
    ...(options.actorKinds ? { actorKinds: options.actorKinds } : {}),
    ...(options.nodeGap !== undefined ? { nodeGap: options.nodeGap } : {}),
    ...(options.rankGap !== undefined ? { rankGap: options.rankGap } : {}),
  };
  const flow = branchFlow(doc, nodeIds, under?.id ?? null, placing);
  if (!flow) return null;

  // ── A tidy tree ──────────────────────────────────────────────────────────
  // Out along the flow a rank at a time; across it, each item's children side
  // by side in the outline's order, under the middle of the item — every
  // item as wide as what is under it, so no two branches meet.
  const gaps = layoutGaps(template);
  const gap = Math.max(MIN_GAP, options.nodeGap ?? gaps.nodeGap);
  const rankGap = options.rankGap ?? gaps.rankGap;
  const { along, sign, cross } = flow;
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  const up = (n: DiagramNode) => hangAbove(n);
  const extentOf = (n: DiagramNode, axis: Axis) => (axis === "x" ? n.w : n.h + up(n) + hangBelow(n));
  const wide = new Map<string, number>();
  const widthOf = (b: Branch): number => {
    const own = extentOf(nodes.get(b.id)!, cross);
    const kids = b.children.reduce((sum, c) => sum + widthOf(c), 0) + gap * Math.max(0, b.children.length - 1);
    const w = Math.max(own, kids);
    wide.set(b.id, w);
    return w;
  };
  const deep: number[] = [];
  const measure = (b: Branch, depth: number) => {
    deep[depth] = Math.max(deep[depth] ?? 0, extentOf(nodes.get(b.id)!, along));
    for (const c of b.children) measure(c, depth + 1);
  };
  for (const top of tops) {
    widthOf(top);
    measure(top, 0);
  }
  const rankStart: number[] = [];
  deep.forEach((_, i) => (rankStart[i] = i ? rankStart[i - 1]! + deep[i - 1]! + rankGap : 0));
  const at = new Map<string, { x: number; y: number }>();
  const lay = (b: Branch, start: number, depth: number) => {
    const n = nodes.get(b.id)!;
    const width = wide.get(b.id)!;
    const ownCross = start + width / 2 - extentOf(n, cross) / 2;
    const column = deep[depth]!;
    const alongStart = sign > 0 ? rankStart[depth]! + (column - extentOf(n, along)) / 2 : -(rankStart[depth]! + column) + (column - extentOf(n, along)) / 2;
    // A foot's top is the box's top less what hangs over it.
    const footX = cross === "x" ? ownCross : alongStart;
    const footY = cross === "y" ? ownCross : alongStart;
    at.set(b.id, { x: Math.round(footX), y: Math.round(footY + up(n)) });
    const kids = b.children.reduce((sum, c) => sum + wide.get(c.id)!, 0) + gap * Math.max(0, b.children.length - 1);
    let cursor = start + (width - kids) / 2;
    for (const c of b.children) {
      lay(c, cursor, depth + 1);
      cursor += wide.get(c.id)! + gap;
    }
  };
  let cursor = 0;
  for (const top of tops) {
    lay(top, cursor, 0);
    cursor += wide.get(top.id)! + gap;
  }
  doc = { ...doc, nodes: doc.nodes.map((n) => (at.has(n.id) ? { ...n, ...at.get(n.id)! } : n)) };

  // ── Set down as one block where a box added there would go ───────────────
  const placed = placeBranch(doc, nodeIds, under?.id ?? null, { ...placing, lead: tops.map((t) => t.id) });
  if (!placed) return null;
  return { template: placed.template, nodeIds, edgeIds, moved: placed.moved };
}
