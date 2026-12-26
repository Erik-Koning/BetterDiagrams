/**
 * level-edit.ts — the edits a box's own level is made of, as pure functions:
 * put something new beside the frame, join something that is already in the
 * diagram, choose the side a thing stands on, and move what was only drawn
 * inside a box out to the level above.
 *
 * On its level a box is a frame with its contents in it, what feeds it on the
 * left, what it offers on the right and what it runs on below (`scopedView`).
 * What stands there is one of two sorts, and these keep the difference in one
 * place:
 *
 *  - an element from elsewhere in the diagram, there because a line joins it to
 *    the box or to something inside. Its side is the level's own to remember
 *    (`meta.views[box].sides`), and only when it isn't the usual one;
 *  - a child of the box marked `outside`, which is on this level and no other,
 *    and needs no line.
 */
import { addEdge, addNode, removeElements, uniqueId, type NodeInput } from "./edit";
import { placeAdded } from "./place-added";
import {
  BOUNDARY_NODE_PREFIX,
  GHOST_NODE_PREFIX,
  isGhostNodeId,
  type DiagramEdge,
  type DiagramTemplate,
  type LevelSide,
  type ViewRecord,
} from "./schema";
import { BOUNDARY_ARROW_KIND, isFunctionLevel } from "./function-model";
import { knownRelation, relationDressing } from "./relations";
import { focusPath, levelAbsentees, levelBundles, levelOwnLines, levelSides, levelStandIn, levelView, scopedView, usualLevelSide } from "./scope";

export interface LevelEditOptions {
  containerKinds?: readonly string[];
  /** Whether the level is drawn with what the provider selection hides (`ScopedViewOptions.includeHidden`). */
  includeHidden?: boolean;
}

export interface AddOutsideOptions extends LevelEditOptions {
  /** What it is: its kind, name and anything else a node carries. Without an `id` one is made. */
  node?: NodeInput;
  /** Join it to the frame, into it for a source and out of it for anything else: what the line carries, `{}` for a plain one. */
  line?: LineInput;
}

/** What a line carries besides its ends. Without an `id` one is made from them. */
type LineInput = Partial<Omit<DiagramEdge, "source" | "target">>;

export interface LevelEditResult {
  template: DiagramTemplate;
  /** The element, by its id in the document. */
  nodeId: string;
  /** What stands for it on the level: its own id, or a ghost's. */
  viewId: string;
  /** The line between the two, when there is one. */
  edgeId?: string;
}

/** What an arrow on each side of an IDEF0 function is. */
const FUNCTION_ARROWS: Record<LevelSide, string> = { left: "idef0-input", top: "idef0-control", right: "idef0-output", bottom: "idef0-mechanism" };

/**
 * Whether a line between a box and what stands on `side` of its level goes into
 * the box: from a source, or a control. What does an IDEF0 function's work is an
 * arrow into it from below; what any other box runs on, it uses.
 */
export const entersFrom = (t: DiagramTemplate, focusId: string, side: LevelSide): boolean =>
  side === "left" || side === "top" || (side === "bottom" && isFunctionLevel(t, focusId));

/** The sides a level has something to say on: above the frame for an IDEF0 function, or once something stands there. */
export function levelSidesOf(t: DiagramTemplate, focusId: string, options: LevelEditOptions = {}): LevelSide[] {
  const above = isFunctionLevel(t, focusId) || [...levelSides(t, focusId, options).values()].includes("top");
  return above ? ["left", "top", "right", "bottom"] : ["left", "right", "bottom"];
}

/** The kind of what is new on a side of a level: see `LEVEL_SIDE_KIND`; round an IDEF0 function, where an arrow comes from. */
export const levelSideKind = (t: DiagramTemplate, focusId: string, side: LevelSide): string =>
  isFunctionLevel(t, focusId) ? BOUNDARY_ARROW_KIND : LEVEL_SIDE_KIND[side];

/** The ends of a line between a level's box and what stands on `side` of it, and an id for it. */
function lineOn(t: DiagramTemplate, focusId: string, nodeId: string, side: LevelSide, line: LineInput = {}) {
  const [source, target] = entersFrom(t, focusId, side) ? [nodeId, focusId] : [focusId, nodeId];
  const relation = line.relation ?? (isFunctionLevel(t, focusId) ? FUNCTION_ARROWS[side] : undefined);
  const def = relation ? knownRelation(relation) : undefined;
  return { ...(def && !line.relation ? { relation, ...relationDressing(def) } : {}), ...line, id: line.id ?? uniqueId(t, `e-${source}-${target}`), source, target };
}

/** The document with one level's record changed, and the record dropped when nothing is left in it. */
function withView(t: DiagramTemplate, focusId: string, change: (view: ViewRecord) => ViewRecord): DiagramTemplate {
  const was = t.meta?.views?.[focusId] ?? {};
  const next = change(was);
  if (next === was) return t;
  const view = Object.fromEntries(Object.entries(next).filter(([, record]) => record && Object.keys(record).length)) as ViewRecord;
  const { [focusId]: _was, ...others } = t.meta?.views ?? {};
  const views = Object.keys(view).length ? { ...others, [focusId]: view } : others;
  const { views: _views, ...meta } = t.meta ?? {};
  return { ...t, meta: { ...meta, ...(Object.keys(views).length ? { views } : {}) } };
}

const without = <T,>(record: Record<string, T> | undefined, key: string): Record<string, T> | undefined => {
  if (!record || !(key in record)) return record;
  const { [key]: _gone, ...rest } = record;
  return rest;
};

/** The level forgets where somebody put `viewId`, and how the lines to it were routed there. */
function letGo(t: DiagramTemplate, focusId: string, viewId: string, opts: LevelEditOptions): DiagramTemplate {
  const view = t.meta?.views?.[focusId];
  if (!view) return t;
  const lines = view.edges
    ? new Set(scopedView(t, focusId, opts).edges.filter((e) => e.source === viewId || e.target === viewId).map((e) => e.id))
    : new Set<string>();
  return withView(t, focusId, (was) => ({
    ...was,
    nodes: without(was.nodes, viewId),
    ...(was.edges ? { edges: Object.fromEntries(Object.entries(was.edges).filter(([id]) => !lines.has(id))) } : {}),
  }));
}

/**
 * Put something new beside the frame of `focusId`: it is drawn on that level
 * only. With `line` it comes joined to the frame; without, it is joined to
 * nothing until somebody draws a line. Null when there is no such box.
 */
export function addOutside(t: DiagramTemplate, focusId: string, side: LevelSide, options: AddOutsideOptions = {}): LevelEditResult | null {
  if (!t.nodes.some((n) => n.id === focusId)) return null;
  const input = options.node ?? {};
  const id = input.id ?? uniqueId(t, input.label || (input.kind ?? "service"));
  const added = addNode(t, { ...input, id, parentId: focusId, zoneId: null, outside: side, x: 0, y: 0 });
  if (!options.line) return { template: added, nodeId: id, viewId: id };
  const line = lineOn(added, focusId, id, side, options.line);
  return { template: addEdge(added, line), nodeId: id, viewId: id, edgeId: line.id };
}

export interface AddAlikeOptions extends LevelEditOptions {
  /** What the new ones are called, one each. */
  names: readonly string[];
  /** What each carries besides what it takes after: a date, say. */
  node?: NodeInput;
  /** The same for its line. */
  line?: LineInput;
}

/** How a line looks, as opposed to what it says of the two things it joins. */
const LINE_LOOKS = ["style", "color", "direction", "startHead", "endHead", "startBadge", "endBadge", "routing", "secondary", "relation"] as const;

/**
 * More like one that stands beside the frame of `focusId`: on its side, of its
 * kind and colours, and joined to the frame by a line like its own if it has
 * one. Null when `nodeId` isn't drawn beside that frame, or there is nothing
 * to add.
 */
export function addAlike(t: DiagramTemplate, focusId: string, nodeId: string, options: AddAlikeOptions): { template: DiagramTemplate; nodeIds: string[] } | null {
  const like = t.nodes.find((n) => n.id === nodeId && n.parentId === focusId);
  if (!like?.outside || !options.names.length) return null;
  const { kind, icon, w, h, color, fillColor, opacity, outside } = like;
  const own = t.edges.find((e) => (e.source === focusId && e.target === nodeId) || (e.source === nodeId && e.target === focusId));
  const looks = own && Object.fromEntries(LINE_LOOKS.flatMap((key) => (own[key] === undefined ? [] : [[key, own[key]]])));
  let template = t;
  const nodeIds: string[] = [];
  for (const label of options.names) {
    const id = uniqueId(template, label);
    template = addNode(template, { kind, icon, w, h, color, fillColor, opacity, ...options.node, id, label, parentId: focusId, zoneId: null, outside, x: 0, y: 0 });
    if (own) {
      const [source, target] = own.source === nodeId ? [id, focusId] : [focusId, id];
      template = addEdge(template, { ...looks, ...options.line, id: uniqueId(template, `e-${source}-${target}`), source, target });
    }
    nodeIds.push(id);
  }
  return { template, nodeIds };
}

export interface ConnectOnLevelOptions extends LevelEditOptions {
  /** What the new line carries. Without an `id` one is made from its ends. */
  edge?: LineInput;
}

export interface ConnectOnLevelResult extends LevelEditResult {
  /** The line between the two: the new one, or the one that was there. */
  edgeId: string;
  /** Whether a line already joined the two, so that none was added. */
  already: boolean;
}

/** Whether `nodeId` is something a level of `focusId` can be joined to: not the box, nor in it, nor round it. */
export function canJoinLevel(t: DiagramTemplate, focusId: string, nodeId: string): boolean {
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  if (!byId.has(focusId) || !byId.has(nodeId)) return false;
  const within = (id: string, of: string) => {
    const guard = new Set<string>();
    for (let at: string | null | undefined = id; at && !guard.has(at); at = byId.get(at)?.parentId) {
      if (at === of) return true;
      guard.add(at);
    }
    return false;
  };
  if (within(nodeId, focusId) || within(focusId, nodeId)) return false;
  // One drawn only inside another box is on no level this one can share.
  return !byId.get(nodeId)!.outside;
}

/**
 * Join the box `focusId` to an element that is already in the diagram, so that
 * it stands on `side` of the box's level: a line into the box for the left, out
 * of it for the right and below. It is an ordinary line, drawn on the level
 * above too. Where one already joins the two nothing is added, and the element
 * goes to that side. Null when the two can't be joined (`canJoinLevel`).
 */
export function connectOnLevel(
  t: DiagramTemplate,
  focusId: string,
  nodeId: string,
  side: LevelSide,
  options: ConnectOnLevelOptions = {},
): ConnectOnLevelResult | null {
  if (!canJoinLevel(t, focusId, nodeId)) return null;
  const there = t.edges.find((e) => (e.source === focusId && e.target === nodeId) || (e.source === nodeId && e.target === focusId));
  const line = there ?? lineOn(t, focusId, nodeId, side, options.edge);
  const joined = there ? t : addEdge(t, line);
  const viewId = levelStandIn(joined, focusId, nodeId, { ...options, view: {}, inferBoundary: true });
  if (!viewId) return null;
  return { template: setLevelSide(chosenFor(joined, focusId, viewId, options), focusId, viewId, side, options), nodeId, viewId, edgeId: line.id, already: !!there };
}

/** On the level because somebody chose it, whatever the level infers: said where no line to something inside says it. */
function chosenFor(t: DiagramTemplate, focusId: string, viewId: string, options: LevelEditOptions): DiagramTemplate {
  if (!isGhostNodeId(viewId)) return t;
  if (!levelStandIn(t, focusId, viewId.slice(GHOST_NODE_PREFIX.length), { ...options, view: {}, inferBoundary: false })) return withShown(t, focusId, viewId, true);
  return t.meta?.views?.[focusId]?.shown?.[viewId] === false ? withShown(t, focusId, viewId, null) : t;
}

/**
 * The level keeps who is on it. One that was there only by where somebody had
 * put it would go with that place; it was still chosen.
 */
function keepOnLevel(was: DiagramTemplate, now: DiagramTemplate, focusId: string, options: LevelEditOptions): DiagramTemplate {
  const absent = new Set(levelAbsentees(was, focusId, options).above);
  return levelAbsentees(now, focusId, options)
    .above.filter((id) => !absent.has(id))
    .reduce((doc, id) => withShown(doc, focusId, `${GHOST_NODE_PREFIX}${id}`, true), now);
}

/** What a level's record says of whether a ghost is on it; `null` says nothing. */
const withShown = (t: DiagramTemplate, focusId: string, viewId: string, shown: boolean | null): DiagramTemplate =>
  withView(t, focusId, (view) => ({ ...view, shown: shown === null ? without(view.shown, viewId) : { ...view.shown, [viewId]: shown } }));

/**
 * Take an element from elsewhere off a level, or put it back, and nothing
 * else: its lines are the document's and stay, so it is still joined to the
 * box on every other level. `nodeId` is its id in the document. The document
 * given back as it was when there is no such neighbour, or nothing to change.
 */
export function showOnLevel(t: DiagramTemplate, focusId: string, nodeId: string, shown: boolean, options: LevelEditOptions = {}): DiagramTemplate {
  const viewId = levelStandIn(t, focusId, nodeId, { ...options, view: {}, inferBoundary: true });
  if (!viewId || !isGhostNodeId(viewId) || shown === (levelStandIn(t, focusId, nodeId, options) !== undefined)) return t;
  if (!shown) return withShown(t, focusId, viewId, false);
  // Back on it as it was before, said only where the level would leave it off.
  const unsaid = withShown(t, focusId, viewId, null);
  return levelStandIn(unsaid, focusId, nodeId, options) ? unsaid : withShown(t, focusId, viewId, true);
}

/**
 * Stand something on another side of a level's frame, or, for one of the box's
 * own children, inside it (`null`). `viewId` is what the level shows: a child's
 * id, or a ghost's. Where somebody had put it by hand on the old side is
 * forgotten. An element from elsewhere has no inside to go to, and is left be.
 */
export function setLevelSide(t: DiagramTemplate, focusId: string, viewId: string, side: LevelSide | null, options: LevelEditOptions = {}): DiagramTemplate {
  if (isGhostNodeId(viewId)) {
    if (side === null) return t;
    const usual = usualLevelSide(t, focusId, viewId, options);
    if (usual === undefined) return t;
    const was = t.meta?.views?.[focusId]?.sides?.[viewId] ?? usual;
    const freed = was === side ? t : letGo(t, focusId, viewId, options);
    const stood = withView(freed, focusId, (view) => ({
      ...view,
      sides: side === usual ? without(view.sides, viewId) : { ...view.sides, [viewId]: side },
    }));
    return keepOnLevel(t, stood, focusId, options);
  }
  const child = t.nodes.find((n) => n.id === viewId);
  if (!child || child.parentId !== focusId || (child.outside ?? null) === side) return t;
  const freed = letGo(t, focusId, viewId, options);
  if (side !== null) return { ...freed, nodes: freed.nodes.map((n) => (n.id === viewId ? { ...n, outside: side, x: 0, y: 0 } : n)) };
  const inside = {
    ...freed,
    nodes: freed.nodes.map((n) => {
      if (n.id !== viewId) return n;
      const { outside: _outside, ...rest } = n;
      return rest;
    }),
  };
  return placeAdded(inside, [viewId], options.containerKinds ? { containerKinds: options.containerKinds } : {}).template;
}

/** Which side of a level's frame something stands on; null for a child in it, undefined for what isn't there. */
export function levelSideOf(t: DiagramTemplate, focusId: string, viewId: string, options: LevelEditOptions = {}): LevelSide | null | undefined {
  if (isGhostNodeId(viewId)) return levelSides(t, focusId, options).get(viewId);
  const child = t.nodes.find((n) => n.id === viewId && n.parentId === focusId);
  return child && (child.outside ?? null);
}

/**
 * Which side of the frame a box is past, by its middle; null when that is in
 * the frame, undefined when it is over it. Past two of them it is on the side
 * it `was` on: off the corner is still beside what it stood beside.
 */
export function sideOfFrame(
  frame: { x: number; y: number; w: number; h: number },
  box: { x: number; y: number; w: number; h: number },
  was?: LevelSide | null,
  /** Whether the level has a side above the frame (`levelSidesOf`). Without one, up there is over the frame. */
  above = false,
): LevelSide | null | undefined {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  if ((was === "bottom" && cy > frame.y + frame.h) || (was === "left" && cx < frame.x) || (was === "right" && cx > frame.x + frame.w) || (above && was === "top" && cy < frame.y)) return was;
  const across = cx < frame.x ? "left" : cx > frame.x + frame.w ? "right" : null;
  if (cy > frame.y + frame.h) {
    // Below and to one side: whichever it is further past.
    const past = across === "left" ? frame.x - cx : across === "right" ? cx - frame.x - frame.w : 0;
    return cy - frame.y - frame.h >= past ? "bottom" : across!;
  }
  if (above && cy < frame.y) {
    const past = across === "left" ? frame.x - cx : across === "right" ? cx - frame.x - frame.w : 0;
    return frame.y - cy >= past ? "top" : across!;
  }
  if (across) return across;
  return cy < frame.y ? undefined : null;
}

/**
 * What putting something down at a place on a level means: beside the frame it
 * stands there, on the side it is past. In the frame, one of the box's own
 * children goes inside; an element from elsewhere can't, and goes back to
 * where the level puts it. Only the map keeps the place itself: the other
 * views of a level put what is on a side where they want it.
 */
export function dropOnLevel(t: DiagramTemplate, focusId: string, viewId: string, box: { x: number; y: number; w: number; h: number }, options: LevelEditOptions = {}): DiagramTemplate {
  const frame = levelView(t, focusId, options.containerKinds, options.includeHidden).nodes.find((n) => n.id === `${BOUNDARY_NODE_PREFIX}${focusId}`);
  const was = levelSideOf(t, focusId, viewId, options);
  if (!frame || was === undefined) return t;
  const side = sideOfFrame(frame, box, was, levelSidesOf(t, focusId, options).includes("top"));
  if (side === null) {
    const freed = keepOnLevel(t, letGo(t, focusId, viewId, options), focusId, options);
    if (isGhostNodeId(viewId)) return freed;
    const inside = setLevelSide(freed, focusId, viewId, null, options);
    return { ...inside, nodes: inside.nodes.map((n) => (n.id === viewId ? { ...n, x: Math.round(box.x), y: Math.round(box.y) } : n)) };
  }
  const placed = side === undefined || side === was ? t : setLevelSide(t, focusId, viewId, side, options);
  if ((t.settings?.boundaryView ?? "map") !== "map") return placed;
  const at = { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.w), h: Math.round(box.h) };
  return withView(placed, focusId, (view) => ({ ...view, nodes: { ...view.nodes, [viewId]: at } }));
}

/** The level forgets every place somebody put something beside its frame, and every line they routed there. */
export function clearLevelPlaces(t: DiagramTemplate, focusId: string, options: LevelEditOptions = {}): DiagramTemplate {
  const view = t.meta?.views?.[focusId];
  return view?.nodes || view?.edges ? keepOnLevel(t, withView(t, focusId, ({ nodes: _nodes, edges: _edges, ...rest }) => rest), focusId, options) : t;
}

/**
 * Take what was only drawn beside a box's frame out to the level the box is on:
 * it goes beside the box there, joined to it, and still stands on the same side
 * of the box's own level. Null when it isn't an outside child.
 */
export function showOnLevelAbove(t: DiagramTemplate, nodeId: string, options: ConnectOnLevelOptions = {}): ConnectOnLevelResult | null {
  const node = t.nodes.find((n) => n.id === nodeId);
  const focus = node?.outside && node.parentId ? t.nodes.find((n) => n.id === node.parentId) : undefined;
  if (!node?.outside || !focus) return null;
  const side = node.outside;
  const { containerKinds } = options;
  const { outside: _outside, ...rest } = node;
  const under = (id: string, box: string) => id === box || focusPath(t, id).includes(box);
  // A line of the box's that goes on to this is this one's own from here on: it is in the box no longer.
  const rehomed = (e: DiagramEdge): DiagramEdge => {
    const [from, to] = [e.sourcePart, e.targetPart].map((part) => part !== undefined && under(part, nodeId));
    if (!from && !to) return e;
    const { sourcePart, targetPart, start, end, points: _points, ...line } = e;
    return {
      ...line,
      ...(from ? { source: nodeId, ...(sourcePart !== nodeId ? { sourcePart } : {}) } : { ...(sourcePart ? { sourcePart } : {}), ...(start ? { start } : {}) }),
      ...(to ? { target: nodeId, ...(targetPart !== nodeId ? { targetPart } : {}) } : { ...(targetPart ? { targetPart } : {}), ...(end ? { end } : {}) }),
    };
  };
  // Beside the box, which may itself stand outside its own parent: then so does this.
  const moved: DiagramTemplate = {
    ...t,
    nodes: t.nodes.map((n) =>
      n.id === nodeId ? { ...rest, parentId: focus.parentId ?? null, zoneId: focus.zoneId ?? null, ...(focus.outside ? { outside: focus.outside } : {}) } : n,
    ),
    edges: t.edges.map(rehomed),
  };
  const viewId = `${GHOST_NODE_PREFIX}${nodeId}`;
  const joinedAlready = levelStandIn(moved, focus.id, nodeId, { ...options, view: {}, inferBoundary: true }) !== undefined;
  const [source, target] = entersFrom(t, focus.id, side) ? [nodeId, focus.id] : [focus.id, nodeId];
  const edgeId = options.edge?.id ?? uniqueId(t, `e-${source}-${target}`);
  const joined = joinedAlready ? moved : addEdge(moved, { ...options.edge, id: edgeId, source, target });
  // The line that joins them: its own, or one of something inside it.
  const joins = (a: string, b: string) => under(a, nodeId) && under(b, focus.id) && !under(b, nodeId);
  const edge = joined.edges.find((e) => (joinedAlready ? joins(e.source, e.target) || joins(e.target, e.source) : e.id === edgeId))!;
  // Beside the box whatever it is joined to inside, so it is placed by a line to the box alone.
  const guide = focus.outside
    ? joined
    : placeAdded({ ...joined, edges: [...t.edges.filter((e) => e.source !== nodeId && e.target !== nodeId), { ...edge, id: edgeId, source, target }] }, [nodeId], containerKinds ? { containerKinds } : {}).template;
  const placed = { ...joined, nodes: guide.nodes, ...(guide.zones ? { zones: guide.zones } : {}) };
  const kept = t.meta?.views?.[focus.id]?.nodes?.[nodeId];
  const renamed = chosenFor(
    withView(placed, focus.id, (view) => (kept ? { ...view, nodes: { ...without(view.nodes, nodeId), [viewId]: kept } } : view)),
    focus.id,
    viewId,
    options,
  );
  const usual = usualLevelSide(renamed, focus.id, viewId, options);
  return {
    template: withView(renamed, focus.id, (view) => ({ ...view, sides: usual === side ? without(view.sides, viewId) : { ...view.sides, [viewId]: side } })),
    nodeId,
    viewId,
    edgeId: edge.id,
    already: joinedAlready,
  };
}

/**
 * Take an element from elsewhere off a level: the lines that join it to the box
 * and to what is inside go, and the element stays where it is. Null when a line
 * stands for several, some between other things, that can't be read off here.
 */
export function leaveLevel(t: DiagramTemplate, focusId: string, viewId: string, options: LevelEditOptions = {}): DiagramTemplate | null {
  if (!isGhostNodeId(viewId)) return null;
  const own = levelOwnLines(t, focusId, options);
  const bundles = levelBundles(t, focusId, options);
  // Map or not, the lines are the same ones; another view of the level may leave some undrawn.
  const lines = scopedView(t, focusId, { ...options, boundaryView: "map" }).edges.filter((e) => e.source === viewId || e.target === viewId);
  if (!lines.length || lines.some((e) => !own.has(e.id) || bundles.has(e.id))) return null;
  const freed = letGo(t, focusId, viewId, options);
  const cut = removeElements(freed, { edges: lines.map((e) => own.get(e.id)!) });
  return withView(cut, focusId, (view) => ({ ...view, sides: without(view.sides, viewId), shown: without(view.shown, viewId) }));
}

/** What a new thing on a side is until somebody says: a system that feeds the box, an interface it offers, a store it keeps. */
export const LEVEL_SIDE_KIND: Record<LevelSide, string> = { left: "external", right: "service", bottom: "database", top: "external" };

/**
 * Who a change left joined to the box of a level no longer, on it or above, by
 * their ids in the document. What the change took out altogether isn't told of.
 */
export function unjoinedBy(before: DiagramTemplate, after: DiagramTemplate, focusId: string, options: LevelEditOptions = {}): string[] {
  const round = (t: DiagramTemplate) => [...levelSides(t, focusId, { ...options, view: {}, inferBoundary: true }).keys()].filter(isGhostNodeId);
  const still = new Set(round(after));
  const there = new Set(after.nodes.map((n) => n.id));
  return round(before)
    .filter((id) => !still.has(id))
    .map((id) => id.slice(GHOST_NODE_PREFIX.length))
    .filter((id) => there.has(id));
}

/** The lines that go between two boxes or what is in them, as far in as they say. */
export function linesBetween(t: DiagramTemplate, a: string, b: string): DiagramEdge[] {
  const under = (id: string, box: string) => id === box || focusPath(t, id).includes(box);
  return t.edges.filter((e) => {
    const [from, to] = [e.sourcePart ?? e.source, e.targetPart ?? e.target];
    return (under(from, a) && under(to, b)) || (under(from, b) && under(to, a));
  });
}
