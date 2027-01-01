/**
 * nesting.ts — moving a container's contents between C4 levels.
 *
 * A `group` draws its children inside its frame, on this level. Any other
 * kind's children are its next C4 level: hidden inline, shown only when you
 * drill in. Those are the same relationship rendered two ways, and the ONLY
 * thing that decides which is the parent's kind (see `cardParentIds` in
 * schema.ts). So the transform between them is a kind change plus geometry —
 * and, crucially, NOTHING ELSE:
 *
 *   - no edge is rewritten. Cross-level connections are derived, never
 *     stored: `toReactFlow` re-anchors an edge onto the nearest visible
 *     ancestor and `scopedView` projects it back onto the level below. Both
 *     read the live parent chain, so both follow this transform for free.
 *   - no child moves when nesting. A group's children are already stored
 *     relative to its top-left, which is exactly what a drilled canvas means
 *     by its coordinates.
 *
 * That is what makes the pair lossless: nest then inline returns a document
 * that differs from the original only in the geometry the frame lost.
 *
 * `openInPlace` and `closeToCard` are the two as a person or an agent runs
 * them: an element with a frame of its own (`open-frames.ts`) stays that
 * element either way, and the boxes round it make room and close up again.
 */
import { attachedTo, reattach } from "./attached";
import { isChartKind } from "./charts";
import { fitNodeLabels } from "./fit-labels";
import { roomOnly } from "./insert-on-line";
import { cardKindOf, frameKindOf } from "./open-frames";
import { rerouteAfterMove } from "./route-lines";
import { shapeInsets } from "./shapes";
import {
  ANNOTATION_KINDS,
  CONTAINER_KINDS,
  KIND_DEFAULT_SIZE,
  KIND_SHAPES,
  NODE_MIN_SIZE,
  POINT_KINDS,
  type DiagramTemplate,
  type IconName,
  type NodeKind,
} from "./schema";
import { hasOverlaps } from "./layout";
import { placeAdded } from "./place-added";
import { holdsTrees, treesAsBoxes } from "./outside";
import { treeHolding } from "./tree-edit";
import { isTopicKind } from "./trees";
import { removeElements } from "./edit";

/**
 * The inset a frame gives its children: room on three sides, and enough on top
 * to clear the name chip. The same numbers the generated prompt asks an LLM
 * for, so hand-authored and transformed documents look alike.
 */
const FRAME_PAD = 24;
const FRAME_HEADER = 48;
/** An element opened with nothing in it yet: room for a box or two. */
const EMPTY_FRAME = { w: 280, h: 180 };

export interface NestOptions {
  /** What the frame becomes. Default the element it is when it has a card of its own, else "service" — C4's "container". */
  kind?: string;
  /** The kind's glyph. The registry owns icons, so the caller resolves it. */
  icon?: string;
  /** Registry container kinds; defaults to the built-in `["group"]`. */
  containerKinds?: readonly string[];
}

export interface InlineOptions {
  /** Which container kind to become. Default the box's own frame when its kind has one, else "group". */
  kind?: string;
  containerKinds?: readonly string[];
}

/**
 * Push a container's contents one level deeper: the frame becomes an ordinary
 * card, and everything inside it becomes that card's drill-in detail.
 *
 * Unknown id throws, as `scopedView` does — a caller naming a node that isn't
 * there has a bug, not a no-op. A node that is not a container, or a plain
 * group that holds nothing, returns the document unchanged: the action is
 * offered on exactly the nodes it means something for, and this is the belt.
 */
export function nestContents(
  t: DiagramTemplate,
  containerId: string,
  opts: NestOptions = {},
): DiagramTemplate {
  const target = t.nodes.find((n) => n.id === containerId);
  if (!target) throw new Error(`nestContents: unknown node id "${containerId}"`);

  const containers = new Set(opts.containerKinds ?? CONTAINER_KINDS);
  if (!containers.has(target.kind as string)) return t;
  const own = cardKindOf(target.kind as string);
  if (!own && !t.nodes.some((n) => n.parentId === containerId)) return t;

  const kind = opts.kind ?? own ?? "service";
  const size = KIND_DEFAULT_SIZE[kind] ?? KIND_DEFAULT_SIZE.default;

  return {
    ...t,
    nodes: t.nodes.map((node) => {
      if (node.id !== containerId) return node;
      const card = {
        ...node,
        kind: kind as NodeKind,
        ...(opts.icon ? { icon: opts.icon as IconName } : {}),
        // Centred on the frame it replaces: the card lands where the reader
        // was already looking, rather than in the frame's top-left corner.
        x: Math.round(node.x + (node.w - size.w) / 2),
        y: Math.round(node.y + (node.h - size.h) / 2),
        w: size.w,
        h: size.h,
      };
      // Frame vocabulary a card cannot render — the tint, its outline, the
      // tint's opacity — and a collapse flag that now means nothing
      // (validation strips it too). `color` stays: a card wears it as its
      // accent, so the colour someone chose for the box survives the trip and
      // comes back as the frame's ink if the contents are inlined again. So
      // does a `fillColor` and its opacity: a background means the same on
      // a card as on a frame.
      delete card.fill;
      delete card.outline;
      if (!card.fillColor) delete card.opacity;
      delete card.collapsed;
      return card;
    }),
  };
}

/**
 * The inverse: a card's drill-in detail comes back onto this level, inside a
 * frame. Children are shifted clear of the frame's inset and the frame is
 * sized around them, so the result looks like a group somebody drew rather
 * than one that grew around wherever the contents happened to sit.
 */
export function inlineContents(
  t: DiagramTemplate,
  nodeId: string,
  opts: InlineOptions = {},
): DiagramTemplate {
  const target = t.nodes.find((n) => n.id === nodeId);
  if (!target) throw new Error(`inlineContents: unknown node id "${nodeId}"`);

  const containers = new Set(opts.containerKinds ?? CONTAINER_KINDS);
  if (containers.has(target.kind as string)) return t;

  const own = frameKindOf(target.kind as string);
  const kind = opts.kind ?? own ?? "group";
  const children = t.nodes.filter((n) => n.parentId === nodeId && !n.outside);
  if (!children.length && kind !== own) return t;

  // An open package's tab and an open node's depth take their strip first.
  const shape = KIND_SHAPES[kind];
  const strip = shape ? shapeInsets(shape, 400, 300).top : 0;
  // Children are stored relative to their parent either way, so the shift is
  // the whole coordinate story — grandchildren ride their own parent.
  const dx = children.length ? FRAME_PAD - Math.min(...children.map((c) => c.x)) : 0;
  const dy = children.length ? FRAME_HEADER + strip - Math.min(...children.map((c) => c.y)) : 0;
  const w = Math.max(
    children.length ? NODE_MIN_SIZE.group.w : EMPTY_FRAME.w,
    ...children.map((c) => c.x + dx + c.w + FRAME_PAD + (shape === "cube" ? strip : 0)),
  );
  const h = Math.max(children.length ? NODE_MIN_SIZE.group.h : EMPTY_FRAME.h, ...children.map((c) => c.y + dy + c.h + FRAME_PAD));

  return {
    ...t,
    nodes: t.nodes.map((node) => {
      if (node.id === nodeId) {
        return {
          ...node,
          kind: kind as NodeKind,
          ...(kind === own ? {} : { icon: "none" as IconName }),
          // Unfold around the card rather than growing off its corner.
          x: Math.round(node.x + (node.w - w) / 2),
          y: Math.round(node.y + (node.h - h) / 2),
          w,
          h,
        };
      }
      if (node.parentId === nodeId && !node.outside) return { ...node, x: node.x + dx, y: node.y + dy };
      return node;
    }),
  };
}

type Rect = { x: number; y: number; w: number; h: number };
const rectOf = (n: Rect): Rect => ({ x: n.x, y: n.y, w: n.w, h: n.h });
/** Which boxes are not where they were, or not the size. */
const movedIn = (before: DiagramTemplate, after: DiagramTemplate): string[] => {
  const was = new Map(before.nodes.map((n) => [n.id, n]));
  return after.nodes.flatMap((n) => {
    const b = was.get(n.id);
    return b && b.x === n.x && b.y === n.y && b.w === n.w && b.h === n.h ? [] : [n.id];
  });
};

export interface OpenedOrClosed {
  template: DiagramTemplate;
  /** The boxes beside it that moved to make room, or back. */
  moved: string[];
}

/** Marks back on their edges, and lines round what moved routed again. */
function settled(before: DiagramTemplate, after: DiagramTemplate, id: string, containerKinds: readonly string[]): OpenedOrClosed {
  const placed = reattach(after);
  const changed = movedIn(before, placed);
  const template = rerouteAfterMove(placed, changed, { containerKinds });
  const inside = new Set(template.nodes.filter((n) => n.parentId === id).map((n) => n.id));
  return { template, moved: changed.filter((m) => m !== id && !inside.has(m)) };
}

/**
 * Draw a box open, with what is inside it on this canvas: an element with a
 * frame of its own as that, even with nothing in it yet, and any other box
 * that has something in it as a group. The boxes round it move along, and the
 * frame it stands in grows. Null when it can't be: it is a frame already, or
 * there is nothing in it and it has no frame of its own.
 */
export function openInPlace(t: DiagramTemplate, nodeId: string, opts: InlineOptions = {}): OpenedOrClosed | null {
  const containerKinds = opts.containerKinds ?? CONTAINER_KINDS;
  const opened = inlineContents(t, nodeId, opts);
  if (opened === t) return null;
  const card = t.nodes.find((n) => n.id === nodeId)!;
  const containers = new Set(containerKinds);
  const marks = attachedTo(opened.nodes);
  const isMark = new Set([...marks.values()].flat());
  const roomy = card.outside
    ? null
    : fitNodeLabels(
        { ...opened, nodes: opened.nodes.filter((n) => !isMark.has(n.id)) },
        roomOnly((kind) => containers.has(kind), opened.settings?.groupContents === "hide"),
        new Map([[nodeId, rectOf(card)]]),
      );
  const at = new Map(roomy?.nodes.map((n) => [n.id, n]));
  const next = roomy ? { ...opened, ...roomy, nodes: opened.nodes.map((n) => at.get(n.id) ?? n) } : opened;
  return settled(t, next, nodeId, containerKinds);
}

/**
 * Draw an open element closed, as its card: what is inside goes one level
 * down, as it was before it was opened, and the boxes round it close up by as
 * much as it shrank, where that puts none on another. Null when it is not a
 * frame, or a plain group and no `kind` says what it becomes.
 */
export function closeToCard(t: DiagramTemplate, nodeId: string, opts: NestOptions = {}): OpenedOrClosed | null {
  const containerKinds = opts.containerKinds ?? CONTAINER_KINDS;
  const frame = t.nodes.find((n) => n.id === nodeId);
  if (!frame) throw new Error(`closeToCard: unknown node id "${nodeId}"`);
  if (!opts.kind && !cardKindOf(frame.kind as string)) return null;
  const closed = nestContents(t, nodeId, opts);
  if (closed === t) return null;
  const card = closed.nodes.find((n) => n.id === nodeId)!;
  const mates = closed.nodes.filter((n) => (n.parentId ?? null) === (frame.parentId ?? null) && n.id !== nodeId && !n.outside && !n.attached);
  const right = frame.x + frame.w;
  const foot = frame.y + frame.h;
  const near = new Map(
    mates.map((n) => {
      const dx = n.x >= right ? card.x + card.w - right : n.x + n.w <= frame.x ? card.x - frame.x : 0;
      const dy = n.y >= foot ? card.y + card.h - foot : n.y + n.h <= frame.y ? card.y - frame.y : 0;
      return [n.id, { ...n, x: n.x + dx, y: n.y + dy }] as const;
    }),
  );
  const row = (nodes: readonly { id: string }[]) => ({ ...closed, nodes: nodes.map((n) => ({ ...(n as (typeof closed.nodes)[number]), parentId: null })), edges: [] });
  const tight = !mates.some((n) => n.locked) && (!hasOverlaps(row([card, ...near.values()])) || hasOverlaps(row([card, ...mates])));
  const next = tight && !frame.outside ? { ...closed, nodes: closed.nodes.map((n) => near.get(n.id) ?? n) } : closed;
  return settled(t, tight ? snug(t, next, frame.parentId, new Set(containerKinds)) : next, nodeId, containerKinds);
}

/** Why a box can't go inside another: it holds it, it sits on an edge, it is locked, or it is there. */
const holdsOrIs = (t: DiagramTemplate, holder: string, id: string): boolean => {
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  for (let at: string | null | undefined = holder; at && !seen.has(at); at = byId.get(at)?.parentId) {
    if (at === id) return true;
    seen.add(at);
  }
  return false;
};

/**
 * Put boxes inside another (or, with null, back on the top canvas): in the
 * frame of one that is drawn open, and on the level inside one that is
 * closed. Each finds its place there beside what it is wired to. Null when
 * none of them can go: they are inside it already, one holds it, or what
 * would hold them can't hold a box.
 */
export function putInside(t: DiagramTemplate, ids: readonly string[], holderId: string | null, opts: InlineOptions = {}): (OpenedOrClosed & { put: string[] }) | null {
  const containerKinds = opts.containerKinds ?? CONTAINER_KINDS;
  const holder = holderId === null ? null : t.nodes.find((n) => n.id === holderId);
  if (holder === undefined) throw new Error(`putInside: unknown node id "${holderId}"`);
  if (holder && (holder.attached || KIND_SHAPES[holder.kind as string] === "dot" || ANNOTATION_KINDS.includes(holder.kind as string) || POINT_KINDS.includes(holder.kind as string))) return null;
  const wanted = new Set(ids);
  const put = t.nodes.filter((n) => wanted.has(n.id) && !n.attached && !n.locked && (n.parentId ?? null) !== holderId && !(holderId && holdsOrIs(t, holderId, n.id))).map((n) => n.id);
  if (!put.length) return null;
  if (holdsTrees(t) && put.some((id) => isTopicKind(t.nodes.find((n) => n.id === id)!.kind))) {
    // A mind map goes whole, by its middle (trees.ts).
    const whole = put.filter((id) => !treeHolding(t, id)?.parent.has(id));
    if (!whole.length) return null;
    let done: (OpenedOrClosed & { put: string[] }) | null = null;
    const template = treesAsBoxes(t, (doc) => (done = putInside(doc, whole, holderId, opts))?.template ?? doc, containerKinds);
    return done && { ...(done as OpenedOrClosed & { put: string[] }), template };
  }
  const going = new Set(put);
  // The marks on their edges go with them.
  const riding = new Set(t.nodes.filter((n) => n.attached && going.has(n.attached.to)).map((n) => n.id));
  const moved: DiagramTemplate = {
    ...t,
    nodes: parentsFirst(
      t.nodes.map((n) => {
        if (!going.has(n.id) && !riding.has(n.id)) return n;
        const { outside: _outside, zoneId: _zone, ...rest } = n;
        return { ...rest, parentId: holderId };
      }),
    ),
  };
  const placed = placeAdded(moved, put, { containerKinds }).template;
  const changed = movedIn(t, placed);
  return { template: rerouteAfterMove(placed, changed, { containerKinds }), moved: changed.filter((id) => !going.has(id) && !riding.has(id) && id !== holderId), put };
}

/** The nodes with every one after what holds it. */
function parentsFirst(nodes: DiagramTemplate["nodes"]): DiagramTemplate["nodes"] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out: DiagramTemplate["nodes"] = [];
  const done = new Set<string>();
  const add = (n: DiagramTemplate["nodes"][number]) => {
    if (done.has(n.id)) return;
    done.add(n.id);
    const parent = n.parentId ? byId.get(n.parentId) : undefined;
    if (parent) add(parent);
    out.push(n);
  };
  nodes.forEach(add);
  return out;
}

/** The frame round what closed up, taken in by as much, keeping the room its boxes left on each side. */
function snug(before: DiagramTemplate, after: DiagramTemplate, parentId: string | null, containers: ReadonlySet<string>): DiagramTemplate {
  const parent = parentId ? after.nodes.find((n) => n.id === parentId) : undefined;
  if (!parent || parent.locked || !containers.has(parent.kind as string) || parent.kind === "lane" || isChartKind(parent.kind as string)) return after;
  const holds = (n: DiagramTemplate["nodes"][number]) => n.parentId === parentId && !n.outside;
  const reach = (t: DiagramTemplate) => {
    const kids = t.nodes.filter((n) => holds(n) && !n.attached);
    return {
      left: Math.min(...kids.map((n) => n.x)),
      top: Math.min(...kids.map((n) => n.y)),
      right: Math.max(...kids.map((n) => n.x + n.w)),
      bottom: Math.max(...kids.map((n) => n.y + n.h)),
    };
  };
  const [was, now] = [reach(before), reach(after)];
  const [dx, dy] = [Math.max(0, now.left - was.left), Math.max(0, now.top - was.top)];
  const w = Math.max(NODE_MIN_SIZE.group.w, Math.min(parent.w, parent.w - (was.right - now.right)) - dx);
  const h = Math.max(NODE_MIN_SIZE.group.h, Math.min(parent.h, parent.h - (was.bottom - now.bottom)) - dy);
  return {
    ...after,
    nodes: after.nodes.map((n) => (n.id === parentId ? { ...n, x: n.x + dx, y: n.y + dy, w, h } : holds(n) ? { ...n, x: n.x - dx, y: n.y - dy } : n)),
  };
}

/**
 * Take containers away and leave what they held where they were: a child keeps
 * its place on the canvas, and its lines. One that stood outside a container
 * stood by a frame that is gone, and goes beside what it is wired to; so does
 * everything where the container was drawn shut, and its insides have no room.
 */
export function ungroup(
  t: DiagramTemplate,
  ids: readonly string[],
  opts: { containerKinds?: readonly string[] } = {},
): { template: DiagramTemplate; freed: string[] } {
  const known = new Map(t.nodes.map((n) => [n.id, n]));
  const containers = new Set(opts.containerKinds ?? CONTAINER_KINDS);
  const gone = new Set(ids.filter((id) => known.has(id) && containers.has(known.get(id)!.kind as string)));
  if (!gone.size) return { template: t, freed: [] };
  const freed = t.nodes.filter((n) => n.parentId && gone.has(n.parentId) && !gone.has(n.id));
  const homeless = new Set(freed.filter((n) => n.outside).map((n) => n.id));
  const lifted = new Map(
    freed.map((n) => {
      let { x, y } = n;
      let frame = known.get(n.parentId!);
      const guard = new Set<string>();
      for (; frame && gone.has(frame.id) && !guard.has(frame.id); frame = frame.parentId ? known.get(frame.parentId) : undefined) {
        guard.add(frame.id);
        x += frame.x;
        y += frame.y;
      }
      const { outside: _outside, ...rest } = n;
      // What the container stood outside of, what it held stands outside of.
      const beside = known.get([...guard].at(-1)!)?.outside;
      return [n.id, { ...rest, parentId: frame?.id ?? null, x, y, ...(beside && frame ? { outside: beside } : {}) }] as const;
    }),
  );
  const open = removeElements({ ...t, nodes: t.nodes.map((n) => lifted.get(n.id) ?? n) }, { nodes: [...gone] }, { pointKinds: [] });
  const opts2 = opts.containerKinds ? { containerKinds: opts.containerKinds } : {};
  const settled = homeless.size ? placeAdded(open, [...homeless], opts2).template : open;
  const parents = new Set([...lifted.values()].map((n) => n.parentId));
  const crowded = [...parents].some((parent) => {
    const row = settled.nodes.filter((n) => (n.parentId ?? null) === parent && !n.outside).map((n) => ({ ...n, parentId: null }));
    const was = t.nodes.filter((n) => (n.parentId ?? null) === parent && !n.outside && !gone.has(n.id)).map((n) => ({ ...n, parentId: null }));
    return hasOverlaps({ ...t, nodes: row, edges: [] }) && !hasOverlaps({ ...t, nodes: was, edges: [] });
  });
  return { template: crowded ? placeAdded(settled, [...lifted.keys()], opts2).template : settled, freed: [...lifted.keys()] };
}
