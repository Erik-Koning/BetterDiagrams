/**
 * hierarchy-edit.ts — the hierarchy view's edits that aren't a new box:
 * wiring two boxes, hanging a box under another, putting siblings in another
 * order, and framing boxes in a group.
 *
 * Each is a pure function of the document, as add-connected.ts and
 * add-sibling.ts are, and the view is derived again from what it makes. The
 * hierarchy is read off the document — a line runs from what uses to what is
 * used, and siblings stand in the order the canvas has them — so each edit
 * says its intent in those terms:
 *
 *  - CONNECT is a line from one box to another.
 *  - MOVE UNDER replaces the lines that lead into a box on its canvas with one
 *    from its new parent, saying what the first of them said. People's lines
 *    into it stay: people stand beside the hierarchy, not above it. Then the
 *    box goes where the lines now say it is, with the branch that hangs from
 *    it: beside the new parent's other children on the canvas, last of them,
 *    as a box added beside them would go (place-branch.ts), so the diagram
 *    doesn't draw a long line across the canvas to a box among others.
 *  - REORDER re-spaces the siblings across the flow in the order given,
 *    keeping each one's place along the flow and the gaps between them, so
 *    the canvas — and so the hierarchy — reads them in that order.
 *  - GROUP frames boxes that share a parent in a new group, the room round
 *    the frame made as a grown box makes it (fit-labels' room maker).
 */
import { addEdge, removeEdges, uniqueId } from "./edit";
import { fitNodeLabels } from "./fit-labels";
import { roomOnly } from "./insert-on-line";
import { cardParentIdsOf, frameResolver } from "./layout-frames";
import { placeBranch } from "./place-branch";
import { holdsTrees, treesAsBoxes } from "./outside";
import { moveTopics, movedBetween, reorderTopics, topTopics, treeHolding } from "./tree-edit";
import { isTopicKind, withTreesSettled, withBranches } from "./trees";
import { rerouteAfterMove } from "./route-lines";
import { CONTAINER_KINDS, hangAbove, hangBelow, type DiagramEdge, type DiagramNode, type DiagramTemplate } from "./schema";

/** The inset a new group keeps round what it holds, and the room for its name: the canvas's own. */
const GROUP_PAD = { side: 24, top: 48 };

/** What a line copied from another keeps: its look, never its route, nor its place in a sequence. */
const lookOf = (edge: DiagramEdge | undefined): Partial<DiagramEdge> =>
  edge
    ? {
        style: edge.style,
        color: edge.color,
        ...(edge.direction ? { direction: edge.direction } : {}),
        ...(edge.relation ? { relation: edge.relation } : {}),
        ...(edge.startHead ? { startHead: edge.startHead } : {}),
        ...(edge.endHead ? { endHead: edge.endHead } : {}),
        ...(edge.routing ? { routing: edge.routing } : {}),
      }
    : {};

export interface ConnectBoxesResult {
  template: DiagramTemplate;
  /** The new line. */
  edgeId: string;
}

/**
 * A line from `sourceId` to `targetId`. Null for a box to itself, a box that
 * isn't there, or two boxes a line already runs between that way.
 */
export function connectBoxes(template: DiagramTemplate, sourceId: string, targetId: string): ConnectBoxesResult | null {
  if (sourceId === targetId) return null;
  const ids = new Set(template.nodes.map((n) => n.id));
  if (!ids.has(sourceId) || !ids.has(targetId)) return null;
  if (template.edges.some((e) => e.source === sourceId && e.target === targetId)) return null;
  const joined = addEdge(template, { label: "", source: sourceId, target: targetId });
  // Between two topics it is a branch where it can be one, and otherwise a link across the map (trees.ts).
  const next = withTreesSettled(joined, { containerKinds: CONTAINER_KINDS });
  return { template: next, edgeId: next.edges[next.edges.length - 1]!.id };
}

/** Everything `from` leads to, by lines that shape the hierarchy (not `secondary`). */
function reachableFrom(template: DiagramTemplate, from: string): Set<string> {
  const out = new Map<string, string[]>();
  for (const e of template.edges) {
    if (e.secondary === true || e.source === e.target) continue;
    const list = out.get(e.source);
    if (list) list.push(e.target);
    else out.set(e.source, [e.target]);
  }
  const seen = new Set<string>();
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    for (const next of out.get(queue[i]!) ?? []) {
      if (seen.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

export interface MoveUnderOptions {
  containerKinds?: readonly string[];
  /** Kinds that are people, whose lines into the box stay. Defaults to `["actor"]`. */
  actorKinds?: readonly string[];
  /** The gap kept beside the box among its new siblings. Unset, the document's own (`layoutGaps`). */
  nodeGap?: number;
  /** The gap out from the new parent, when the box is its first child. Unset, the document's own. */
  rankGap?: number;
}

export interface MoveUnderResult {
  template: DiagramTemplate;
  /** The line from the new parent: new, or the one that already ran from it. */
  edgeId: string;
  /** The lines into the box that went. */
  removed: string[];
  /**
   * The box and the branch that came with it, placed beside the new parent's
   * other children. Empty when it stayed where it was: it is locked, it is on
   * another canvas or in another frame than the new parent, it was there
   * already, or no room could be made without moving a locked box.
   */
  placed: string[];
  /** What else moved to make room for them: frames that grew, and what was past the line. */
  moved: string[];
}

/**
 * The branch that hangs from `nodeId` and goes where it goes: the boxes on
 * its level (same parent) that every way to passes through it — what the
 * hierarchy draws under it. A line from another box, from inside one, or
 * from outside the level is another way in, so what it reaches stays. People
 * stand beside the hierarchy: their lines don't count, and they don't come.
 */
function branchOf(template: DiagramTemplate, nodeId: string, people: ReadonlySet<string>): string[] {
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const ownParent = (n: DiagramNode) => (n.parentId && byId.has(n.parentId) ? n.parentId : null);
  const level = ownParent(byId.get(nodeId)!);
  /** The box on the level a node is, or is inside; null for one off the level. */
  const onLevel = (id: string): string | null => {
    const guard = new Set<string>();
    for (let n = byId.get(id); n && !guard.has(n.id); n = n.parentId ? byId.get(n.parentId) : undefined) {
      if (ownParent(n) === level) return n.id;
      guard.add(n.id);
    }
    return null;
  };
  const OUTSIDE = "\u0000outside";
  const out = new Map<string, string[]>();
  for (const e of template.edges) {
    if (e.secondary === true || e.source === e.target || !byId.has(e.source) || people.has(byId.get(e.source)!.kind as string)) continue;
    const t = onLevel(e.target);
    if (!t) continue;
    const s = onLevel(e.source) ?? OUTSIDE;
    if (s === t) continue;
    const list = out.get(s);
    if (list) list.push(t);
    else out.set(s, [t]);
  }
  const walk = (starts: readonly string[], barred: string): Set<string> => {
    const seen = new Set<string>();
    const queue = [...starts];
    for (let i = 0; i < queue.length; i++) {
      for (const next of out.get(queue[i]!) ?? []) {
        if (next === barred || seen.has(next)) continue;
        seen.add(next);
        queue.push(next);
      }
    }
    return seen;
  };
  const under = walk([nodeId], nodeId);
  // Everything else on the level, and what is off it, reaching in without passing through the box.
  const starts = [OUTSIDE, ...template.nodes.filter((n) => ownParent(n) === level && n.id !== nodeId && !under.has(n.id)).map((n) => n.id)];
  const shared = walk(starts, nodeId);
  return [...under].filter((id) => !shared.has(id) && !people.has(byId.get(id)!.kind as string));
}

/**
 * Hang `nodeId` under `parentId`: the lines that lead into it from boxes on
 * its own canvas go, and one from `parentId` comes in their place, saying
 * what the first of them said and looking as it did (never its place in a
 * sequence). Its own lines out stay, so what is under it comes with it — on
 * the canvas too: the box and its branch, keeping their offsets, go beside
 * the new parent's other children, after the last of them, or out from it
 * along the flow when it has none, room made as `addSibling` makes it. A
 * locked box stays where it is, and so does a locked box of its branch; a box
 * on another canvas or in another frame than its new parent only has its
 * lines changed. Null when either isn't there, they are one box, `parentId`
 * is under `nodeId` already — the box would hang under its own branch — or
 * it hangs under `parentId` alone already.
 */
export function moveUnder(
  template: DiagramTemplate,
  nodeId: string,
  parentId: string,
  options: MoveUnderOptions = {},
): MoveUnderResult | null {
  if (nodeId === parentId) return null;
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  if (!byId.has(nodeId) || !byId.has(parentId)) return null;
  // A topic goes under a topic with its whole branch, and the map places it (tree-edit.ts).
  if (isTopicKind(byId.get(nodeId)!.kind) && isTopicKind(byId.get(parentId)!.kind)) {
    if (treeHolding(template, nodeId)?.parent.get(nodeId) === parentId) return null;
    const result = moveTopics(template, [nodeId], parentId, "under", options);
    if (!result) return null;
    const branch = new Set(withBranches(result.template, [nodeId]));
    const moved = movedBetween(template, result.template);
    return { template: result.template, edgeId: result.edges[nodeId]!, removed: [], placed: [...branch], moved: moved.filter((id) => !branch.has(id)) };
  }
  // A map is topics all the way down: another box is joined to one by a line, and is no branch of it.
  if (isTopicKind(byId.get(nodeId)!.kind) || isTopicKind(byId.get(parentId)!.kind)) return null;
  if (reachableFrom(template, nodeId).has(parentId)) return null;
  const frameOf = frameResolver(template, cardParentIdsOf(template, options.containerKinds));
  const canvas = frameOf(nodeId);
  const people = new Set(options.actorKinds ?? ["actor"]);
  const leading = template.edges.filter(
    (e) =>
      e.target === nodeId &&
      e.source !== nodeId &&
      e.secondary !== true &&
      byId.has(e.source) &&
      !people.has(byId.get(e.source)!.kind as string) &&
      frameOf(e.source) === canvas,
  );
  // Already hung under it and nothing else: there is nothing to move.
  if (leading.length === 1 && leading[0]!.source === parentId) return null;
  const kept = leading.find((e) => e.source === parentId);
  const removed = leading.filter((e) => e !== kept).map((e) => e.id);
  let next = removed.length ? removeEdges(template, removed) : template;
  let edgeId = kept?.id;
  if (!edgeId) {
    next = addEdge(next, { label: leading[0]?.label ?? "", ...lookOf(leading[0]), source: parentId, target: nodeId });
    edgeId = next.edges[next.edges.length - 1]!.id;
  }

  // The box where its lines now say it is, with what hangs from it.
  const box = byId.get(nodeId)!;
  const branch = box.locked ? [] : [nodeId, ...branchOf(next, nodeId, people).filter((id) => !byId.get(id)!.locked)];
  const placing = branch.length
    ? placeBranch(next, branch, parentId, {
        lead: [nodeId],
        ...(options.containerKinds ? { containerKinds: options.containerKinds } : {}),
        ...(options.actorKinds ? { actorKinds: options.actorKinds } : {}),
        ...(options.nodeGap !== undefined ? { nodeGap: options.nodeGap } : {}),
        ...(options.rankGap !== undefined ? { rankGap: options.rankGap } : {}),
      })
    : null;
  if (placing && (placing.dx || placing.dy)) {
    return { template: placing.template, edgeId, removed, placed: branch, moved: placing.moved };
  }
  next = rerouteAfterMove(next, [nodeId], {
    ...(options.containerKinds ? { containerKinds: options.containerKinds } : {}),
    ...(canvas ? { frames: { drill: canvas } } : {}),
  });
  return { template: next, edgeId, removed, placed: [], moved: [] };
}

export interface ReorderSiblingsOptions {
  containerKinds?: readonly string[];
}

export interface ReorderSiblingsResult {
  template: DiagramTemplate;
  /** The boxes that moved. Empty, with the document as it was, when they stood in that order already. */
  moved: string[];
}

/**
 * Put sibling boxes in the order given: re-spaced across the flow — the way
 * they are spread now, across when they span more width than height, else
 * down — keeping each one's place along the flow and the gaps between them.
 * Null unless every id is there, they share a parent, and there are two.
 */
export function reorderSiblings(
  template: DiagramTemplate,
  orderedIds: readonly string[],
  options: ReorderSiblingsOptions = {},
): ReorderSiblingsResult | null {
  if (orderedIds.length < 2 || new Set(orderedIds).size !== orderedIds.length) return null;
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  const boxes = orderedIds.map((id) => byId.get(id));
  if (boxes.some((b) => !b)) return null;
  const list = boxes as DiagramNode[];
  if (list.every((b) => isTopicKind(b.kind))) {
    const result = reorderTopics(template, orderedIds, options);
    if (result) return result;
  }
  const parent = list[0]!.parentId ?? null;
  if (list.some((b) => (b.parentId ?? null) !== parent)) return null;

  const cx = (n: DiagramNode) => n.x + n.w / 2;
  const cy = (n: DiagramNode) => n.y + n.h / 2;
  const range = (f: (n: DiagramNode) => number) => Math.max(...list.map(f)) - Math.min(...list.map(f));
  const across = range(cx) >= range(cy);
  const lo = (n: DiagramNode) => (across ? n.x : n.y - hangAbove(n));
  const size = (n: DiagramNode) => (across ? n.w : n.h + hangAbove(n) + hangBelow(n));

  // The slots as they stand: where the first starts, and each gap after.
  const now = [...list].sort((p, q) => (across ? cx(p) - cx(q) : cy(p) - cy(q)));
  const gaps = now.slice(1).map((n, i) => lo(n) - (lo(now[i]!) + size(now[i]!)));
  let cursor = lo(now[0]!);
  const at = new Map<string, number>();
  list.forEach((n, i) => {
    at.set(n.id, cursor);
    cursor += size(n) + (gaps[i] ?? 0);
  });
  const moved: string[] = [];
  const nodes = template.nodes.map((n) => {
    const start = at.get(n.id);
    if (start === undefined) return n;
    const next = across ? { ...n, x: Math.round(start) } : { ...n, y: Math.round(start + hangAbove(n)) };
    if (next.x !== n.x || next.y !== n.y) moved.push(n.id);
    return next;
  });
  if (!moved.length) return { template, moved };
  const doc = rerouteAfterMove({ ...template, nodes }, moved, options.containerKinds ? { containerKinds: options.containerKinds } : {});
  return { template: doc, moved };
}

export interface GroupBoxesOptions {
  /** The group's id. Unset, one made from its label. */
  id?: string;
  /** Its name. Unset, "New Group". */
  label?: string;
  /** Its kind. Unset, `group`. */
  kind?: string;
  containerKinds?: readonly string[];
}

export interface GroupBoxesResult {
  template: DiagramTemplate;
  /** The new group. */
  groupId: string;
}

/**
 * Frame boxes that share a parent in a new group, drawn round them with the
 * canvas's inset and room for its name. What the frame now reaches over moves
 * along, as round any box that grew. Null unless every id is there and they
 * share a parent.
 */
export function groupBoxes(template: DiagramTemplate, ids: readonly string[], options: GroupBoxesOptions = {}): GroupBoxesResult | null {
  if (!ids.length) return null;
  const byId = new Map(template.nodes.map((n) => [n.id, n]));
  if (holdsTrees(template) && ids.some((id) => isTopicKind(byId.get(id)?.kind))) {
    // A mind map goes in a group whole, by its middle; a branch alone goes nowhere without it.
    const tops = topTopics(template, ids);
    if (tops.some((id) => treeHolding(template, id)!.parent.has(id))) return null;
    let made: GroupBoxesResult | null = null;
    const whole = ids.filter((id) => tops.includes(id) || !isTopicKind(byId.get(id)?.kind));
    const framed = treesAsBoxes(template, (doc) => (made = groupBoxes(doc, whole, options))?.template ?? doc, options.containerKinds);
    return made && { template: framed, groupId: (made as GroupBoxesResult).groupId };
  }
  const members = ids.map((id) => byId.get(id));
  if (members.some((m) => !m)) return null;
  const list = members as DiagramNode[];
  const parentId = list[0]!.parentId ?? null;
  if (list.some((m) => (m.parentId ?? null) !== parentId)) return null;

  const left = Math.min(...list.map((m) => m.x));
  const top = Math.min(...list.map((m) => m.y - hangAbove(m)));
  const right = Math.max(...list.map((m) => m.x + m.w));
  const bottom = Math.max(...list.map((m) => m.y + m.h + hangBelow(m)));
  const frame = {
    x: Math.round(left - GROUP_PAD.side),
    y: Math.round(top - GROUP_PAD.top),
    w: Math.round(right - left + 2 * GROUP_PAD.side),
    h: Math.round(bottom - top + GROUP_PAD.top + GROUP_PAD.side),
  };
  const groupId = options.id ?? uniqueId(template, options.label || "group");
  if (byId.has(groupId)) throw new Error(`A node with id "${groupId}" already exists`);
  const inside = new Set(ids);
  const group: DiagramNode = {
    id: groupId,
    label: options.label ?? "New Group",
    kind: options.kind ?? "group",
    icon: "none",
    description: "",
    parentId,
    ...frame,
  } as DiagramNode;
  // The frame goes before its members: a parent comes before its children.
  const at = Math.min(...list.map((m) => template.nodes.indexOf(m)));
  const nodes = template.nodes.map((n) =>
    inside.has(n.id) ? { ...n, parentId: groupId, x: n.x - frame.x, y: n.y - frame.y } : n,
  );
  nodes.splice(at, 0, group);
  let doc: DiagramTemplate = { ...template, nodes };

  // As if the group had grown from what it holds to the frame round it.
  const containerSet = new Set(options.containerKinds ?? CONTAINER_KINDS);
  const opened = fitNodeLabels(
    doc,
    roomOnly((k) => containerSet.has(k), template.settings?.groupContents === "hide"),
    new Map([[groupId, { x: left, y: top, w: right - left, h: bottom - top }]]),
  );
  if (opened) doc = { ...doc, nodes: opened.nodes, edges: opened.edges, ...(opened.zones ? { zones: opened.zones } : {}) };
  const placed = new Map(doc.nodes.map((n) => [n.id, n]));
  const moved = template.nodes
    .filter((n) => {
      const p = placed.get(n.id);
      return !!p && !inside.has(n.id) && (p.x !== n.x || p.y !== n.y);
    })
    .map((n) => n.id);
  doc = rerouteAfterMove(doc, [...moved, groupId], options.containerKinds ? { containerKinds: options.containerKinds } : {});
  return { template: doc, groupId };
}
