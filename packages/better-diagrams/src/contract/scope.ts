/**
 * scope.ts — drill-in views: one template, one derived diagram per level.
 *
 * A node's children (`parentId`) are its next C4 level. `scopedView` derives
 * the diagram for one focused node: the focus becomes an open BOUNDARY frame,
 * its direct children render as ordinary boxes at their stored coordinates,
 * and every edge crossing the boundary lands on a derived GHOST standing in
 * for the outside element. Like `materializeCombo` (states.ts), the result is
 * a view document, never something to save — every derived element carries a
 * reserved id prefix (schema.ts) so a canvas round-trip strips it.
 *
 * The coordinate rule that makes editing-in-focus trivial: a child's stored
 * parent-relative x/y ARE its coordinates in the focused view. Dragging a
 * child in focus writes plain document coordinates — no transform, no second
 * home. `liftScopedReactFlow` is the exact inverse of `scopedView ∘
 * toReactFlow`, and the pinned law is byte-identity:
 *
 *     lift(toReactFlow(scopedView(t, f)), f, { base: t }) ≡ t
 *
 * Whatever `scopedView` strips or forces (zone membership, forced chips,
 * group-focus waypoints), `lift` restores from base — the same carry-through
 * discipline collapse established.
 *
 * Round the frame a level is a boundary map of the box it opened: what feeds it
 * on the left, the interfaces it offers on the right, the technology it stands
 * on below, the lines between spaced by what is on them (`placeRound`). Two
 * sorts of thing stand there: ghosts, which are elsewhere in the document, and
 * the box's own children marked `outside`, which are nowhere else. Neither has
 * a stored place unless somebody gave it one on this level (`meta.views`).
 *
 * That picture is a boundary map, and `settings.boundaryView` has two other ways
 * to draw it (boundary-views.ts). Both show the same boxes and lines by the same
 * ids, so everything here holds for them; only the places given by hand are the
 * map's own, and neither read nor written while another view is up.
 */
import {
  BOUNDARY_NODE_PREFIX,
  C4_LEVELS,
  COLLAPSED_SIZE,
  CONTAINER_KINDS,
  GHOST_EDGE_PREFIX,
  GHOST_NODE_PREFIX,
  fromReactFlow,
  toReactFlow,
  validateTemplate,
  hiddenInline,
  isBoundaryNodeId,
  isGhostEdgeId,
  isGhostNodeId,
  visibleAnchor,
  type DiagramEdge,
  type EdgeAnchor,
  type DiagramNode,
  type BoundaryView,
  type DiagramTemplate,
  type LevelSide,
  type RFEdgeLike,
  type RFNodeLike,
  type ValidateOptions,
  visibleElements,
  type ViewEdge,
  type ViewNode,
  type ViewRecord,
} from "./schema";
import { asC4Level, drillDepth } from "./c4";
import { effectiveNodeDates } from "./timeline";
import { wrapHeight } from "./layout";
import { isTechnologyKind, placeRound, type RoundInput, type RoundPlan } from "./context-map";
import { focusView, summaryView } from "./boundary-views";
import { functionsOn, isFunctionLevel, placeRoundFunctions } from "./function-model";
import { methodNumbers } from "./method-numbers";
import { heldSide, withHeldSides } from "./relations";

/** Inset between the boundary frame and the children it wraps. */
const BOUNDARY_PAD = 28;
/** Extra top inset clearing the boundary's header chip. */
const BOUNDARY_HEADER = 52;
/** Gap between the boundary frame and a ghost column. */
const GHOST_GAP = 90;
/** Vertical gap between stacked ghosts. */
const GHOST_STACK_GAP = 28;
/** Clear space kept between the frame and something put beside it by hand. */
const FRAME_CLEAR = 32;
/** The frame of a box with nothing in it yet: room to put something. */
const EMPTY_FRAME = { w: 320, h: 200 };

export interface ScopedViewOptions {
  /** Kinds that render as open containers — `registry.containerKinds`. */
  containerKinds?: readonly string[];
  /** Per-view overrides. Defaults to `template.meta.views[focusId]`. */
  view?: ViewRecord;
  /** How to show what is round the frame. Defaults to `template.settings.boundaryView`. */
  boundaryView?: BoundaryView;
  /** Seen compact, the sides on which everything is shown, however much there is. A crowded one folds what is least joined. */
  opened?: readonly LevelSide[];
  /** Whether what the box is joined to on the level above stands round it here. Defaults to `template.settings.inferBoundary`. */
  inferBoundary?: boolean;
  /**
   * Show what the provider selection hides (`visibleElements`) too. Without it
   * a level leaves out what the level above does: a neighbour, a part, a line.
   */
  includeHidden?: boolean;
}

/** What decides what is on a level, besides the document. */
type LevelOptions = Pick<ScopedViewOptions, "containerKinds" | "inferBoundary" | "view" | "includeHidden">;

/** Every node with internal detail — the drillable set, in document order. */
export function drillableIds(t: DiagramTemplate): string[] {
  const parents = new Set(t.nodes.map((n) => n.parentId).filter((p): p is string => !!p));
  return t.nodes.filter((n) => parents.has(n.id)).map((n) => n.id);
}

/**
 * The boxes with a boundary map, in document order: those with something round
 * them on their own level, which the document infers (`settings.inferBoundary`)
 * or somebody put there — added beside the box, brought in, or moved to a place
 * or a side of its own. Together with `drillableIds`, every box that opens on
 * something. What the provider selection hides has none to show.
 */
export function boundaryMapIds(
  t: DiagramTemplate,
  opts: Pick<ScopedViewOptions, "containerKinds" | "inferBoundary" | "includeHidden"> & {
    /** Kinds that are marks with a name and never open: events, gateways, notes. */
    closedKinds?: readonly string[];
  } = {},
): string[] {
  const infer = opts.inferBoundary ?? t.settings?.inferBoundary ?? false;
  const closed = new Set(opts.closedKinds);
  const seen = opts.includeHidden || !t.zones?.length ? null : visibleElements(t).nodes;
  const beside = new Set(t.nodes.flatMap((n) => (n.outside && n.parentId ? [n.parentId] : [])));
  return t.nodes
    .filter((n) => {
      if (closed.has(n.kind as string) || (seen && !seen.has(n.id))) return false;
      const view = t.meta?.views?.[n.id];
      const made = (id: string) => view?.shown?.[id] === true || !!view?.sides?.[id] || !!view?.nodes?.[id];
      // Working out a level is the slow part, so only where there may be one.
      if (!infer && !beside.has(n.id) && !(view && [view.shown, view.sides, view.nodes].some((said) => said && Object.keys(said).some(isGhostNodeId)))) return false;
      const round = [...levelSides(t, n.id, opts).keys()];
      return infer ? round.length > 0 : round.some((id) => !isGhostNodeId(id) || made(id));
    })
    .map((n) => n.id);
}

/**
 * The ancestor chain of a node, root first, EXCLUDING the node itself — the
 * focus stack that shows it. Breadcrumbs for a focus f are
 * `[...focusPath(t, f), f]`; navigating to a node drills to `focusPath(t, n)`.
 */
export function focusPath(t: DiagramTemplate, nodeId: string): string[] {
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  const path: string[] = [];
  const guard = new Set<string>([nodeId]);
  let cursor = byId.get(nodeId)?.parentId ?? null;
  while (cursor && !guard.has(cursor)) {
    guard.add(cursor);
    path.unshift(cursor);
    cursor = byId.get(cursor)?.parentId ?? null;
  }
  return path;
}

/**
 * The shared partition both directions are built on — using it from both
 * `scopedView` and `liftScopedReactFlow` is what makes them agree by
 * construction on which edges are interior (verbatim, real id) and which are
 * derived stand-ins.
 */
interface ScopePartition {
  focus: DiagramNode;
  /** The focus and every descendant. */
  subtree: Set<string>;
  /** Direct children, document order, but for any the provider selection hides. */
  children: DiagramNode[];
  /** Whether the provider selection lets a line be seen. */
  seen: (line: DiagramEdge) => boolean;
  /** The part a line goes on to at an end, unless the provider selection hides that. */
  partSeen: (id: string | undefined) => string | undefined;
  childIds: Set<string>;
  /** View representative of any node id (child id, `boundary:` or `ghost:`). */
  rep: (id: string) => string;
  /** Edge ids emitted verbatim — both endpoints are direct children inside the frame. */
  interiorEdges: Set<string>;
  /** Whether a line's end is this level's to show: at the box it is drawn to, or on the way from there to the part it goes on to. */
  reaches: (rep: string, end: string, part: string | undefined) => boolean;
  /** Direct children that stand outside the frame. */
  outside: Set<string>;
}

function scopePartition(
  t: DiagramTemplate,
  focusId: string,
  containerKinds?: readonly string[],
  includeHidden?: boolean,
): ScopePartition | null {
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  const focus = byId.get(focusId);
  if (!focus) return null;
  // A box that is itself hidden has been opened all the same, and hides nothing of its own.
  const visible = includeHidden || !t.zones?.length ? null : visibleElements(t);
  const chosen = visible?.nodes.has(focusId) ? visible : null;
  const seen = (e: DiagramEdge) => !chosen || chosen.edges.has(e.id);
  const partSeen = (id: string | undefined) => (id !== undefined && chosen && !chosen.nodes.has(id) ? undefined : id);

  const subtree = new Set<string>([focusId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of t.nodes) {
      if (!subtree.has(n.id) && n.parentId && subtree.has(n.parentId)) {
        subtree.add(n.id);
        grew = true;
      }
    }
  }

  const children = t.nodes.filter((n) => n.parentId === focusId && (!chosen || chosen.nodes.has(n.id)));
  const childIds = new Set(children.map((n) => n.id));

  // Outside representatives ignore transient collapse flags: which level an
  // element belongs to must not change when the user collapses a group. What
  // is in the same box as the focus stands for itself, not for that box.
  const drillHidden = hiddenInline(t, containerKinds, focusId);

  const repCache = new Map<string, string>();
  const rep = (id: string): string => {
    const hit = repCache.get(id);
    if (hit !== undefined) return hit;
    let out: string;
    if (id === focusId) {
      out = `${BOUNDARY_NODE_PREFIX}${focusId}`;
    } else if (subtree.has(id)) {
      // The direct-child ancestor on the path up to the focus.
      let cursor = id;
      const guard = new Set<string>();
      while (!childIds.has(cursor) && !guard.has(cursor)) {
        guard.add(cursor);
        cursor = byId.get(cursor)?.parentId ?? cursor;
        if (guard.has(cursor)) break;
      }
      out = cursor;
    } else {
      out = `${GHOST_NODE_PREFIX}${visibleAnchor(id, byId, drillHidden)}`;
    }
    repCache.set(id, out);
    return out;
  };

  // A self-loop on a direct child IS of this level: the retry arrow the schema
  // prompt asks for belongs to the box it loops on, wherever that box is being
  // shown. (A self-loop deeper down still collapses onto its card below — both
  // ends map to the same representative and it is dropped as internal wiring.)
  //
  // One that goes to a child standing outside the frame is derived, though both
  // its ends are here: where it leaves and arrives is this level's to work out,
  // and is not to be written into the document as if somebody had chosen it.
  const outside = new Set(children.filter((n) => n.outside).map((n) => n.id));
  const interiorEdges = new Set(
    t.edges
      .filter((e) => seen(e) && childIds.has(e.source) && childIds.has(e.target) && (e.source === e.target || (!outside.has(e.source) && !outside.has(e.target))))
      .map((e) => e.id),
  );
  const reaches = (of: string, end: string, partId: string | undefined) => {
    const id = of === `${BOUNDARY_NODE_PREFIX}${focusId}` ? focusId : of.startsWith(GHOST_NODE_PREFIX) ? of.slice(GHOST_NODE_PREFIX.length) : of;
    const guard = new Set<string>();
    for (let at: string | null | undefined = partId ?? end; at && !guard.has(at); at = byId.get(at)?.parentId) {
      if (at === id) return true;
      if (at === end) return false;
      guard.add(at);
    }
    return false;
  };

  return { focus, subtree, children, childIds, rep, interiorEdges, reaches, outside, seen, partSeen };
}

/** A level: its parts, the lines it draws, and who is joined to the box but not here. */
interface Level {
  part: ScopePartition;
  lines: LevelLine[];
  /** Ghosts somebody hid from this level. */
  hidden: string[];
  /** Ghosts joined to the box on the level above and to nothing in it, which this level has not been given. */
  above: string[];
}

/**
 * What is on a level. A neighbour with a line to something inside the box, or
 * beside it, is there by that line. One joined to the box alone is what the
 * level above says of the box: it is here where the document infers that
 * (`settings.inferBoundary`), and otherwise once somebody has chosen it for the
 * level, moved it on it, or put it on a side. One hidden from the level isn't.
 */
function levelOf(t: DiagramTemplate, focusId: string, opts: LevelOptions): Level | null {
  const part = scopePartition(t, focusId, opts.containerKinds, opts.includeHidden);
  if (!part) return null;
  const all = levelLines(t, part);
  const infer = opts.inferBoundary ?? t.settings?.inferBoundary ?? false;
  const view = opts.view ?? t.meta?.views?.[focusId];
  const boundaryId = `${BOUNDARY_NODE_PREFIX}${focusId}`;
  const here = new Map<string, boolean>();
  for (const line of all) {
    for (const [id, other] of [[line.source, line.target], [line.target, line.source]] as const) {
      if (isGhostNodeId(id)) here.set(id, here.get(id) === true || other !== boundaryId);
    }
  }
  const hidden: string[] = [];
  const above: string[] = [];
  for (const [id, joined] of here) {
    const said = view?.shown?.[id];
    if (said === false) hidden.push(id);
    else if (!joined && !infer && !said && !view?.nodes?.[id] && !view?.sides?.[id]) above.push(id);
  }
  const away = new Set([...hidden, ...above]);
  return { part, lines: away.size ? all.filter((line) => !away.has(line.source) && !away.has(line.target)) : all, hidden, above };
}

/**
 * Who is joined to the box of a level but not on the level, by their ids in
 * the document: hidden from it by somebody, or only on the level above.
 */
export function levelAbsentees(t: DiagramTemplate, focusId: string, opts: LevelOptions = {}): { hidden: string[]; above: string[] } {
  const level = levelOf(t, focusId, opts);
  const real = (ids: readonly string[]) => ids.map((id) => id.slice(GHOST_NODE_PREFIX.length));
  return { hidden: real(level?.hidden ?? []), above: real(level?.above ?? []) };
}

/**
 * The derived lines of a level that ARE one line of the document, by the
 * derived line's id: what it says and how it looks is that line's own, and an
 * edit made to it here is an edit of that line. The rest stand for several, or
 * for wiring inside a box that is shut here, and say nothing to edit.
 */
export function levelOwnLines(t: DiagramTemplate, focusId: string, opts: LevelOptions = {}): Map<string, string> {
  const level = levelOf(t, focusId, opts);
  return new Map((level?.lines ?? []).flatMap((line) => (!line.verbatim && speaksForOne(line) ? [[line.id, line.of[0]!.id] as const] : [])));
}

/** Whether a derived line is one line of the document seen from here, and says what that says. */
const speaksForOne = (line: LevelLine): boolean => line.own || (line.crossing && line.of.length === 1);

/** The derived lines of a level with more lines under them than the one they are. */
export function levelBundles(t: DiagramTemplate, focusId: string, opts: LevelOptions = {}): Set<string> {
  return new Set((levelOf(t, focusId, opts)?.lines ?? []).filter((line) => line.under.length || !speaksForOne(line)).map((line) => line.id));
}

/** What a level shows a node as: itself, a ghost, or undefined when nothing on the level is it. */
export function levelStandIn(t: DiagramTemplate, focusId: string, nodeId: string, opts: LevelOptions = {}): string | undefined {
  const level = levelOf(t, focusId, opts);
  if (!level || !t.nodes.some((n) => n.id === nodeId)) return undefined;
  const id = level.part.rep(nodeId);
  if (!isGhostNodeId(id)) return isBoundaryNodeId(id) || level.part.childIds.has(id) ? id : undefined;
  return level.lines.some((line) => line.source === id || line.target === id) ? id : undefined;
}

/** Which side of a level's frame everything beside it stands on, by view id. */
export function levelSides(t: DiagramTemplate, focusId: string, opts: LevelOptions = {}): Map<string, LevelSide> {
  const level = levelOf(t, focusId, opts);
  const sides = new Map<string, LevelSide>();
  if (!level) return sides;
  const said = t.meta?.views?.[focusId]?.sides;
  const kinds = new Map(t.nodes.map((n) => [n.id, n.kind as string]));
  const kindOf = kindsOn(t);
  for (const [id, way] of reachedBy(level.lines)) {
    const kind = kinds.get(id.slice(GHOST_NODE_PREFIX.length));
    if (kind !== undefined) sides.set(id, said?.[id] ?? sideByRelation(id, level.lines, kindOf) ?? sideFor(kind, way));
  }
  for (const child of level.part.children) if (child.outside) sides.set(child.id, child.outside);
  return sides;
}

/** Something beside a level's frame, by its id in the document. */
export interface LevelNeighbour {
  nodeId: string;
  side: LevelSide;
  /** The document's lines that join it to the level, and the element each goes to there: the box itself, a part of it, or another neighbour. */
  lines: Array<{ edge: DiagramEdge; to: string }>;
}

/** Everything beside a level's frame, with what joins it to the level: `levelSides`, and the lines. */
export function levelNeighbours(t: DiagramTemplate, focusId: string, opts: LevelOptions = {}): LevelNeighbour[] {
  const lines = levelOf(t, focusId, opts)?.lines ?? [];
  const real = (id: string) => (isBoundaryNodeId(id) ? focusId : isGhostNodeId(id) ? id.slice(GHOST_NODE_PREFIX.length) : id);
  return [...levelSides(t, focusId, opts)].map(([id, side]) => ({
    nodeId: real(id),
    side,
    lines: lines.flatMap((line) =>
      line.source === id || line.target === id ? line.of.map((edge) => ({ edge, to: real(line.source === id ? line.target : line.source) })) : [],
    ),
  }));
}

/** Which side of a level's frame a ghost stands on when nobody has said; undefined when it isn't on the level. */
export function usualLevelSide(t: DiagramTemplate, focusId: string, ghostId: string, opts: LevelOptions = {}): LevelSide | undefined {
  const level = levelOf(t, focusId, opts);
  const way = level && reachedBy(level.lines).get(ghostId);
  const node = t.nodes.find((n) => n.id === ghostId.slice(GHOST_NODE_PREFIX.length));
  return way && node ? sideFor(node.kind as string, way) : undefined;
}

/** By ghost: whether something on the level goes to it, and whether it comes from it. */
function reachedBy(lines: readonly LevelLine[]): Map<string, { out: boolean; in: boolean }> {
  const reached = new Map<string, { out: boolean; in: boolean }>();
  for (const line of lines) {
    for (const [id, way] of [[line.target, "out"], [line.source, "in"]] as const) {
      if (!isGhostNodeId(id)) continue;
      const known = reached.get(id) ?? { out: false, in: false };
      reached.set(id, { ...known, [way]: true });
    }
  }
  return reached;
}

/** A line as a level draws it: one of the document's as it is, or one standing for some of them. */
interface LevelLine {
  id: string;
  source: string;
  target: string;
  /** The document's own line, drawn as it is. */
  verbatim?: DiagramEdge;
  /** The document's lines it stands for. */
  of: DiagramEdge[];
  /** Whether it is one line of the document that is this level's to show, or the level above's. */
  own: boolean;
  /** Lines that run the same way between the same two inside them: the detail of this one, and not drawn here. */
  under: DiagramEdge[];
  /** Whether it goes to something outside the frame, or to the frame. */
  crossing: boolean;
}

/**
 * A level's lines, in document order. One between two elements that are both on
 * the level is a line of its own, however many run beside it, and so is one
 * from the level above on its way to a part inside. Those that go to something
 * inside a box here, or inside one outside, are drawn once a pair, and only
 * where no line of the level's own says already that the two are joined that
 * way (`rollUpLines` does the same for a canvas).
 */
function levelLines(t: DiagramTemplate, { rep, interiorEdges, reaches, outside, seen, partSeen }: ScopePartition): LevelLine[] {
  const isGhost = (r: string) => r.startsWith(GHOST_NODE_PREFIX);
  const beyond = (r: string) => isGhost(r) || r.startsWith(BOUNDARY_NODE_PREFIX) || outside.has(r);
  const lines: LevelLine[] = [];
  const groups = new Map<string, LevelLine>();
  for (const e of t.edges) {
    if (!seen(e)) continue;
    const [sourcePart, targetPart] = [partSeen(e.sourcePart), partSeen(e.targetPart)];
    const source = rep(sourcePart ?? e.source);
    const target = rep(targetPart ?? e.target);
    if (isGhost(source) && isGhost(target)) continue; // other levels' wiring
    if (interiorEdges.has(e.id)) {
      lines.push({ id: e.id, source, target, verbatim: e, of: [e], own: true, under: [], crossing: false });
      continue;
    }
    if (source === target) continue; // internal wiring of one child card
    const own = reaches(source, e.source, sourcePart) && reaches(target, e.target, targetPart);
    const key = `${source}→${target}`;
    const group = own ? undefined : groups.get(key);
    if (group) {
      group.of.push(e);
      continue;
    }
    const line: LevelLine = { id: `${GHOST_EDGE_PREFIX}${e.id}`, source, target, of: [e], own, under: [], crossing: beyond(source) || beyond(target) };
    if (!own) groups.set(key, line);
    lines.push(line);
  }
  const speaker = new Map<string, LevelLine>();
  for (const line of lines) if (line.own && !speaker.has(`${line.source}→${line.target}`)) speaker.set(`${line.source}→${line.target}`, line);
  return lines.filter((line) => {
    const by = line.own ? undefined : speaker.get(`${line.source}→${line.target}`);
    by?.under.push(...line.of);
    return !by;
  });
}

/**
 * The document's lines each derived line of a level says, by the derived line's
 * id: the one it is, or those it stands for, and then the detail of it that
 * isn't drawn here.
 */
export function levelLineSources(
  t: DiagramTemplate,
  focusId: string,
  opts: LevelOptions = {},
): Map<string, string[]> {
  const level = levelOf(t, focusId, opts);
  return new Map((level?.lines ?? []).flatMap((line) => (line.verbatim ? [] : [[line.id, [...line.of, ...line.under].map((e) => e.id)] as const])));
}

/** Rendered size of a node standing on a level: closed groups show as chips. */
function renderSize(
  n: DiagramNode,
  hasChildren: boolean,
  containerSet: ReadonlySet<string>,
): { w: number; h: number } {
  if (hasChildren && containerSet.has(n.kind as string)) return { ...COLLAPSED_SIZE };
  return { w: n.w, h: n.h };
}

/**
 * Derive the diagram for one level: the focused node's boundary frame, its
 * direct children, and ghost stand-ins for everything they talk to outside.
 * Pure and deterministic; the input is never touched. Throws on an unknown
 * focus id — that is a caller bug, not repairable input.
 */
export function scopedView(
  t: DiagramTemplate,
  focusId: string,
  opts: ScopedViewOptions = {},
): DiagramTemplate {
  const here = levelOf(t, focusId, opts);
  if (!here) throw new Error(`scopedView: unknown focus id "${focusId}"`);
  const { focus, children } = here.part;

  const containerSet = new Set(opts.containerKinds ?? CONTAINER_KINDS);
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  const parents = new Set(t.nodes.map((n) => n.parentId).filter((p): p is string => !!p));
  const view = opts.view ?? t.meta?.views?.[focusId];
  const focusIsContainer = containerSet.has(focus.kind as string);
  const frameId = `${BOUNDARY_NODE_PREFIX}${focusId}`;

  // ── Children: stored parent-relative coords ARE the view coords. ──
  const emittedChildren: DiagramNode[] = children.map((child) => {
    const hasChildren = parents.has(child.id);
    const forceChip = hasChildren && containerSet.has(child.kind as string);
    return {
      ...child,
      parentId: null,
      zoneId: null,
      ...(forceChip ? { collapsed: true } : {}),
    };
  });
  /** What the frame holds, at the size it is drawn. */
  const inside = children
    .filter((child) => !child.outside)
    .map((child) => ({ ...child, ...renderSize(child, parents.has(child.id), containerSet) }));

  // ── The frame wraps the children (at their RENDER size — chips are small),
  // or, with none, is a room for some. ──
  const within = {
    left: Math.min(...inside.map((n) => n.x)),
    top: Math.min(...inside.map((n) => n.y)),
    right: Math.max(...inside.map((n) => n.x + n.w)),
    bottom: Math.max(...inside.map((n) => n.y + n.h)),
  };
  let frame = inside.length
    ? {
        x: within.left - BOUNDARY_PAD,
        y: within.top - BOUNDARY_HEADER,
        w: within.right - within.left + BOUNDARY_PAD * 2,
        h: within.bottom - within.top + BOUNDARY_HEADER + BOUNDARY_PAD,
      }
    : { x: 0, y: 0, w: Math.max(focus.w, EMPTY_FRAME.w), h: Math.max(focus.h, EMPTY_FRAME.h) };

  // ── Lines: verbatim interiors, derived stand-ins for everything remapped. ──
  const { lines } = here;
  const drawn: DiagramEdge[] = lines.map((line) => {
    // Group-focus interiors drop `points`: group children are inline at root,
    // so stored waypoints are root-space (lift restores them).
    const under = [...line.of.slice(1), ...line.under];
    if (line.verbatim) {
      const own = focusIsContainer && line.verbatim.points ? stripPoints(line.verbatim) : line.verbatim;
      return under.length ? ({ ...own, under } as ViewEdge) : own;
    }
    const first = line.of[0]!;
    // A line standing for ONE that crosses the frame keeps its payload — labels
    // to externals are the point of a container diagram. Converging bundles and
    // interior remaps follow the collapse precedent: a stand-in shows no one
    // original's text.
    const keepPayload = speaksForOne(line);
    const { start, end, points: _points, tech, seq, date, dependency, lag, threats, startBadge, endBadge, labelAlign, sourcePart: _sourcePart, targetPart: _targetPart, ...rest } = first;
    return {
      ...rest,
      id: line.id,
      source: line.source,
      target: line.target,
      label: keepPayload || (line.crossing && line.of.every((e) => e.label === first.label)) ? first.label : "",
      ...(keepPayload && tech !== undefined ? { tech } : {}),
      ...(keepPayload && seq !== undefined ? { seq } : {}),
      ...(keepPayload && date !== undefined ? { date } : {}),
      ...(keepPayload && dependency ? { dependency } : {}),
      ...(keepPayload && lag ? { lag } : {}),
      ...(threats ? { threats } : {}),
      ...(under.length ? { under } : {}),
      ...(keepPayload && startBadge ? { startBadge } : {}),
      ...(keepPayload && endBadge ? { endBadge } : {}),
      ...(keepPayload && labelAlign ? { labelAlign } : {}),
      // An anchor names a side of a specific box: it survives only on an
      // endpoint that is still that box.
      ...(keepPayload && start && line.source === first.source ? { start } : {}),
      ...(keepPayload && end && line.target === first.target ? { end } : {}),
    };
  });

  // ── What stands round the frame, and on which side of it. ──
  const nodeDates = effectiveNodeDates(t);
  const sides = new Map<string, LevelSide>();
  const ghostNodes: ViewNode[] = [];
  const kindOf = kindsOn(t);
  for (const [ghostId, way] of reachedBy(lines)) {
    const repNode = byId.get(ghostId.slice(GHOST_NODE_PREFIX.length));
    if (!repNode) continue;
    const size = renderSize(repNode, parents.has(repNode.id), containerSet);
    ghostNodes.push(ghostOf(repNode, ghostId, size, nodeDates.get(repNode.id)));
    sides.set(ghostId, view?.sides?.[ghostId] ?? sideByRelation(ghostId, lines, kindOf) ?? sideFor(repNode.kind as string, way));
  }
  const beside: ViewNode[] = [];
  for (const child of children) {
    if (!child.outside) continue;
    beside.push({ ...child, ...renderSize(child, parents.has(child.id), containerSet) });
    sides.set(child.id, child.outside);
  }
  beside.push(...ghostNodes);

  const round: RoundInput = { frame: { ...focus, id: frameId, kind: "group", ...frame }, inside, beside, sides, edges: drawn, settings: t.settings, routing: t.meta?.routing };

  // ── Seen another way than as a map, that view says where everything round
  // the frame goes and how it is drawn. ──
  const seen = opts.boundaryView ?? t.settings?.boundaryView ?? "map";
  if (seen !== "map" && beside.length) {
    const other = seen === "focus" ? focusView(round, { containerKinds: opts.containerKinds, opened: opts.opened }) : summaryView(round);
    frame = other.frame;
    const put = <T extends ViewNode>(n: T): T => {
      const place = other.at.get(n.id);
      if (!place) return n;
      const { collapsed: _collapsed, ...rest } = n;
      return { ...rest, x: Math.round(place.x), y: Math.round(place.y), w: Math.round(place.w), h: Math.round(place.h), brief: place.brief, ...(place.folded ? { folded: true } : {}) } as T;
    };
    return level([...other.cards, ...emittedChildren.map(put), ...ghostNodes.map(put)], other.edges);
  }

  // ── Their places: a context map of the frame. A side with more on it than
  // the level's area asks for — the core band every other band references —
  // would stand several frames high and fit-zoom to nothing, so then each side
  // fans out into stacks marching away from the frame instead, by the rule the
  // layout wraps a towering rank. ──
  const at = new Map<string, { x: number; y: number }>();
  let plan: RoundPlan | null = null;
  const upright = (id: string) => sides.get(id) === "left" || sides.get(id) === "right";
  if (beside.length) {
    const area = frame.w * frame.h + beside.reduce((sum, n) => sum + (n.w + GHOST_GAP) * (n.h + GHOST_STACK_GAP), 0);
    const limit = Math.max(frame.h, wrapHeight(area));
    const most = Math.max(...["left", "right"].map((side) => beside.filter((n) => sides.get(n.id) === side).length));
    if (isFunctionLevel(t, focusId) && functionsOn(t, focusId)) plan = placeRoundFunctions(round);
    else if (most <= CROWD) {
      plan = placeRound(round, { containerKinds: opts.containerKinds });
      const top = Math.min(plan.frame.y, ...beside.filter((n) => upright(n.id)).map((n) => plan!.at.get(n.id)!.y));
      const foot = Math.max(plan.frame.y + plan.frame.h, ...beside.filter((n) => upright(n.id)).map((n) => plan!.at.get(n.id)!.y + n.h));
      if (foot - top > limit * 1.25) plan = null;
    }
    if (plan) {
      frame = plan.frame;
      for (const [id, p] of plan.at) at.set(id, p);
    } else fanOut(frame, beside, sides, limit, at);
  }

  // ── What somebody put somewhere stays there, clear of the frame, and what
  // was not makes way for it. ──
  const byHand = new Set<string>();
  /** What was in the way of those, and went along its side. */
  const pushed = new Set<string>();
  const boxes = new Map(beside.map((n) => [n.id, { ...at.get(n.id)!, w: n.w, h: n.h }]));
  for (const n of beside) {
    const kept = view?.nodes?.[n.id];
    if (!kept) continue;
    byHand.add(n.id);
    const size = n.id.startsWith(GHOST_NODE_PREFIX) ? { w: kept.w, h: kept.h } : { w: n.w, h: n.h };
    // The frame grown out to it, it goes as far off as the arrangement would
    // stand it, so that its line has room for what is written on it.
    const side = sides.get(n.id)!;
    const spot = at.get(n.id)!;
    const room = side === "left" ? frame.x - spot.x - n.w : side === "right" ? spot.x - frame.x - frame.w : side === "top" ? frame.y - spot.y - n.h : spot.y - frame.y - frame.h;
    boxes.set(n.id, clearOf({ x: kept.x, y: kept.y, ...size }, frame, side, FRAME_CLEAR, Math.max(FRAME_CLEAR, room)));
  }
  if (byHand.size) {
    const set = beside.filter((n) => byHand.has(n.id)).map((n) => boxes.get(n.id)!);
    for (const n of beside) {
      if (byHand.has(n.id)) continue;
      // Along its side, past whatever is in the way.
      const along = upright(n.id) ? "bottom" : "right";
      let box = boxes.get(n.id)!;
      for (let tries = 0; tries <= set.length; tries += 1) {
        const hit = set.find((o) => overlap(box, o));
        if (!hit) break;
        box = clearOf(box, hit, along, GHOST_STACK_GAP);
      }
      if (box !== boxes.get(n.id)) pushed.add(n.id);
      boxes.set(n.id, box);
      set.push(box);
    }
  }
  for (const list of [ghostNodes, emittedChildren]) {
    for (const n of list) {
      const box = boxes.get(n.id);
      if (!box) continue;
      n.x = Math.round(box.x);
      n.y = Math.round(box.y);
      // A child keeps its stored size, chip or not: the canvas draws the chip.
      if (list === ghostNodes) Object.assign(n, { w: box.w, h: box.h });
      const caption = plan?.captions?.get(n.id);
      if (caption && caption !== "bottom") n.captionSide = caption;
    }
  }

  // ── The lines' ends: where the arrangement put them, unless one of their
  // boxes is not where it put that. ──
  const planned = new Map(plan?.edges.map((e) => [e.id, e]));
  // An arrow whose side is its meaning keeps it, whoever arranged the level.
  const heldBy = new Map([...inside, ...beside].map((n) => [n.id, n]));
  const edges = drawn.map((edge) => {
    const set = planned.get(edge.id);
    const moved = byHand.has(edge.source) || byHand.has(edge.target);
    const shoved = pushed.has(edge.source) ? "start" : pushed.has(edge.target) ? "end" : undefined;
    const line = !isGhostEdgeId(edge.id)
      ? edge
      : set && !moved
        ? withHeldSides(shoved ? letGo(set, [shoved]) : { ...set }, heldBy)
        : runOut(withHeldSides(set ? letGo(set) : edge, heldBy));
    const override = isGhostEdgeId(edge.id) ? view?.edges?.[edge.id] : undefined;
    if (!override) return line;
    const { labelAlign, ...rest } = line;
    return {
      ...rest,
      // Moved along the line on this level: no longer kept at its end here.
      ...(override.labelT !== undefined ? { labelT: override.labelT } : labelAlign ? { labelAlign } : {}),
      ...(override.start ? { start: override.start } : {}),
      ...(override.end ? { end: override.end } : {}),
      ...(override.points ? { points: override.points } : {}),
    };
  });

  /**
   * A line from a box in the frame to something nobody arranged it to: straight
   * out of the frame on the side that is past, behind whatever is in its way.
   */
  function runOut(line: DiagramEdge): DiagramEdge {
    const ends = [["start", line.source, line.target], ["end", line.target, line.source]] as const;
    for (const [which, id, other] of ends) {
      const from = inside.find((n) => n.id === id);
      const to = boxes.get(other);
      if (!from || !to || line[which]) continue;
      const level = from.y + from.h / 2;
      const beside = to.x + to.w <= frame.x ? "left" : to.x >= frame.x + frame.w ? "right" : undefined;
      const between = inside.some((n) => n !== from && n.y < level + 4 && n.y + n.h > level - 4 && (beside === "left" ? n.x < from.x : n.x > from.x));
      const side = to.y >= frame.y + frame.h ? "bottom" : to.y + to.h <= frame.y ? "top" : between ? beside : undefined;
      if (side) return { ...line, [which]: { side, auto: true, through: true } };
    }
    return line;
  }

  return level([...emittedChildren, ...ghostNodes], edges);

  /** The level as a document: its frame, first, then what is on it. */
  function level(nodes: ViewNode[], edges: ViewEdge[]): DiagramTemplate {
    // What a box is numbered is worked out from where it is in the whole document, which a level is not.
    const numbers = methodNumbers(t, opts.containerKinds);
    if (numbers.size) {
      nodes = nodes.map((n) => {
        const number = numbers.get(isGhostNodeId(n.id) ? n.id.slice(GHOST_NODE_PREFIX.length) : n.id);
        return number ? { ...n, number } : n;
      });
    }
    const boundary: DiagramNode = {
      id: frameId,
      label: focus.label,
      kind: "group",
      icon: focus.icon,
      description: focus.description,
      parentId: null,
      zoneId: null,
      x: Math.round(frame.x),
      y: Math.round(frame.y),
      w: Math.round(frame.w),
      h: Math.round(frame.h),
      // It is the box, opened: its colour is its colour here too. A group is
      // drawn as it is above; a card's background is a card's, and stays there.
      ...(focus.color ? { color: focus.color } : {}),
      ...(focusIsContainer
        ? {
            ...(focus.fill === false ? { fill: false } : {}),
            ...(focus.outline ? { outline: focus.outline } : {}),
            ...(focus.fillColor ? { fillColor: focus.fillColor } : {}),
            ...(focus.opacity !== undefined ? { opacity: focus.opacity } : {}),
          }
        : {}),
      locked: true,
    };

    const { views: _views, ...restMeta } = t.meta ?? {};
    // A view is a canvas of its own, so a level it states is its own: the
    // document's, counted down to here. An exporter given the view then writes
    // the diagram on screen, not the top canvas's. A document that states no
    // level gets a view that states none either: stating one would switch on
    // the C4 check and the C4 export for a document that never claimed C4. Its
    // level is then the document's to work out (`levelAt(document, depth)`),
    // not the view's: the view's own boxes include faded copies from outside
    // it, which can make `topLevel(view)` read a level the screen doesn't.
    const stated = asC4Level(restMeta.level);
    const c4 = stated
      ? C4_LEVELS[Math.min(C4_LEVELS.indexOf(stated) + drillDepth(t, focusId, { containerKinds: opts.containerKinds }), C4_LEVELS.length - 1)]
      : undefined;
    return {
      version: 1,
      meta: { ...restMeta, ...(c4 ? { level: c4 } : {}), scopedFocus: focusId },
      nodes: [boundary, ...nodes],
      edges,
    };
  }
}

/** More than this on the left or the right is a crowd: it stands in stacks, not in rows its lines run level to. */
const CROWD = 14;

/**
 * The side of the frame a neighbour's own line to it says, where what the line
 * is says that (`heldSide`): the control of an IDEF0 function stands above it.
 */
function sideByRelation(ghostId: string, lines: readonly LevelLine[], kindOf: (id: string) => string | undefined): LevelSide | undefined {
  for (const line of lines) {
    if (line.verbatim) continue;
    const which = line.source === ghostId ? "end" : line.target === ghostId ? "start" : undefined;
    const side = which && heldSide(line.of[0]!, which, kindOf(which === "end" ? line.target : line.source));
    if (side) return side;
  }
  return undefined;
}

/** The kind of what a level shows by an id: a box of its own, or the frame. */
const kindsOn = (t: DiagramTemplate): ((id: string) => string | undefined) => {
  const kinds = new Map(t.nodes.map((n) => [n.id, n.kind as string]));
  return (id) => kinds.get(isBoundaryNodeId(id) ? id.slice(BOUNDARY_NODE_PREFIX.length) : id);
};

/** The side a thing stands on when nobody has said: a sender on the left, technology below, the rest on the right. */
function sideFor(kind: string, way: { out: boolean; in: boolean }): LevelSide {
  if (way.out && isTechnologyKind(kind)) return "bottom";
  return way.in ? "left" : "right";
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** A box moved off another, out past one side of it to `room` away, if the two touch or stand closer than `gap` on that side. */
function clearOf(box: Rect, other: Rect, side: LevelSide, gap: number, room = gap): Rect {
  const flat = side === "bottom" || side === "top";
  const near = { x: other.x - (flat ? 0 : gap), y: other.y - (side === "top" ? gap : 0), w: other.w + (flat ? 0 : gap * 2), h: other.h + (flat ? gap : 0) };
  if (!overlap(box, near)) return box;
  if (side === "left") return { ...box, x: other.x - room - box.w };
  if (side === "right") return { ...box, x: other.x + other.w + room };
  if (side === "top") return { ...box, y: other.y - room - box.h };
  return { ...box, y: other.y + other.h + room };
}

/** What stands in for an element that is on another level: it, as far as this level shows it. */
function ghostOf(node: DiagramNode, id: string, size: { w: number; h: number }, date: DiagramNode["date"]): DiagramNode {
  // Its rows are not drawn here, so a filter by tag finds it by theirs as well.
  const tags = [...new Set([...(node.tags ?? []), ...(node.fields ?? []).flatMap((field) => field.tags ?? [])])];
  return {
    id,
    label: node.label,
    kind: node.kind,
    icon: node.icon,
    description: node.description,
    parentId: null,
    zoneId: null,
    x: 0,
    y: 0,
    w: size.w,
    h: size.h,
    // Its name set as the real one is: wrapped where that wraps, at its own size.
    ...(node.wrap ? { wrap: true } : {}),
    ...(node.fontSize !== undefined ? { fontSize: node.fontSize } : {}),
    // And painted as the real one is, so that it is known by its colour here too.
    ...(node.color !== undefined ? { color: node.color } : {}),
    ...(node.fillColor !== undefined ? { fillColor: node.fillColor } : {}),
    ...(node.opacity !== undefined ? { opacity: node.opacity } : {}),
    ...(tags.length ? { tags } : {}),
    ...(node.team !== undefined ? { team: node.team } : {}),
    // A ghost task is the real one seen from another level: its check,
    // its estimate and its people come with it.
    ...(node.assignees !== undefined ? { assignees: node.assignees } : {}),
    ...(node.storyPoints !== undefined ? { storyPoints: node.storyPoints } : {}),
    ...(node.done ? { done: true } : {}),
    ...(node.stage !== undefined ? { stage: node.stage } : {}),
    ...(node.states !== undefined ? { states: node.states } : {}),
    ...(node.priority !== undefined ? { priority: node.priority } : {}),
    ...(node.status !== undefined ? { status: node.status } : {}),
    ...(date !== undefined ? { date } : {}),
    // Its start only beside its own due date, not a date rolled up from inside.
    ...(node.startDate !== undefined && date === node.date ? { startDate: node.startDate } : {}),
    ...(node.progress !== undefined ? { progress: node.progress } : {}),
    ...(node.baseline !== undefined && date === node.date ? { baseline: node.baseline } : {}),
  };
}

/** Stacks marching away from each side of the frame, none much taller than `limit`; rows under it, none much wider. */
function fanOut(frame: Rect, beside: readonly DiagramNode[], sides: ReadonlyMap<string, LevelSide>, limit: number, at: Map<string, { x: number; y: number }>): void {
  for (const side of ["left", "right", "bottom", "top"] as const) {
    const col = beside.filter((n) => sides.get(n.id) === side);
    if (!col.length) continue;
    const down = side === "left" || side === "right";
    const long = (n: DiagramNode) => (down ? n.h : n.w);
    const deep = (n: DiagramNode) => (down ? n.w : n.h);
    const length = (list: readonly DiagramNode[]) => list.reduce((sum, n) => sum + long(n), 0) + GHOST_STACK_GAP * (list.length - 1);
    const parts = Math.min(col.length, Math.ceil(length(col) / (down ? limit : Math.max(limit, frame.w))));
    const per = Math.ceil(col.length / parts);
    let edge = side === "left" ? frame.x - GHOST_GAP : side === "right" ? frame.x + frame.w + GHOST_GAP : side === "top" ? frame.y - GHOST_GAP : frame.y + frame.h + GHOST_GAP;
    for (let i = 0; i < col.length; i += per) {
      const stack = col.slice(i, i + per);
      const depth = Math.max(...stack.map(deep));
      let along = down ? frame.y + Math.max(0, (frame.h - length(stack)) / 2) : frame.x + (frame.w - length(stack)) / 2;
      for (const n of stack) {
        // Each stack hugs the frame's side: left ones end where the stack
        // ends, right ones start where it starts.
        at.set(n.id, down ? { x: side === "left" ? edge - n.w : edge, y: along } : { x: along, y: side === "top" ? edge - n.h : edge });
        along += long(n) + GHOST_STACK_GAP;
      }
      edge += (side === "left" || side === "top" ? -1 : 1) * (depth + GHOST_GAP);
    }
  }
}

function stripPoints(e: DiagramEdge): DiagramEdge {
  const { points: _points, ...rest } = e;
  return rest as DiagramEdge;
}

/**
 * The inverse of `scopedView ∘ toReactFlow`: lift the focused canvas back
 * into the FULL document. Derived elements are dropped, endpoints drawn to
 * ghosts or the boundary resolve to their real nodes, view-stripped fields
 * come back from base, and everything outside the level carries through
 * untouched. Bails to a plain `fromReactFlow` when the boundary node is
 * absent — RF state that was never a scoped view must not be re-anchored.
 */
export function liftScopedReactFlow(
  nodes: readonly RFNodeLike[],
  edges: readonly RFEdgeLike[],
  focusId: string,
  /** `includeHidden` as the level was drawn with it: what it left out is kept, and what it showed and has lost was deleted. */
  opts: ValidateOptions & { meta?: DiagramTemplate["meta"]; base: DiagramTemplate; includeHidden?: boolean },
): DiagramTemplate {
  const boundaryId = `${BOUNDARY_NODE_PREFIX}${focusId}`;
  const boundaryNode = nodes.find((n) => n.id === boundaryId);
  const part = scopePartition(opts.base, focusId, opts.containerKinds, opts.includeHidden);
  if (!boundaryNode || !part) {
    return fromReactFlow(nodes, edges, opts);
  }

  const shown = asShown(opts.base, focusId, opts.containerKinds, opts.includeHidden);
  const baseById = new Map(opts.base.nodes.map((n) => [n.id, n]));
  const baseEdgeById = new Map(opts.base.edges.map((e) => [e.id, e]));
  const containerSet = new Set(opts.containerKinds ?? CONTAINER_KINDS);
  const baseParents = new Set(
    opts.base.nodes.map((n) => n.parentId).filter((p): p is string => !!p),
  );
  const focusIsContainer = containerSet.has(part.focus.kind as string);
  const origin = boundaryNode.position;

  const liftedNodes: RFNodeLike[] = [];
  for (const n of nodes) {
    if (isBoundaryNodeId(n.id) || isGhostNodeId(n.id)) continue;

    const base = baseById.get(n.id);
    // Coordinate identity: a root-level canvas position IS the child's
    // parent-relative coordinate. Only boundary-parented nodes translate.
    const position =
      n.parentId === boundaryId
        ? { x: origin.x + n.position.x, y: origin.y + n.position.y }
        : n.position;
    const parentId = !n.parentId || n.parentId === boundaryId ? focusId : n.parentId;

    // Restore what the view stripped or forced (see the module doc):
    // zone membership always; a FORCED chip's collapse flag and size.
    // One standing outside has no place of its own to write: its level's record
    // keeps the one somebody gave it.
    const side = (n.data as { outside?: LevelSide } | undefined)?.outside;
    const forcedChip =
      !!base &&
      part.childIds.has(n.id) &&
      containerSet.has(base.kind as string) &&
      baseParents.has(n.id) &&
      base.collapsed !== true;
    // Drawn briefly it is another size, and never shut: neither is its own.
    const brief = !!base && !!(n.data as { brief?: unknown } | undefined)?.brief;
    const data = {
      ...n.data,
      ...(base && part.childIds.has(n.id) ? { zoneId: base.zoneId ?? null } : {}),
      ...(forcedChip ? { collapsed: false } : {}),
      ...(brief && base.collapsed ? { collapsed: true } : {}),
    };

    liftedNodes.push({
      ...n,
      parentId,
      position: side && parentId === focusId ? { x: 0, y: 0 } : position,
      data,
      ...((forcedChip || brief) && base ? { width: base.w, height: base.h } : {}),
    });
  }

  const resolve = (id: string) =>
    id === boundaryId ? focusId : isGhostNodeId(id) ? id.slice(GHOST_NODE_PREFIX.length) : id;
  const beside = new Set(nodes.flatMap((n) => ((n.data as { outside?: LevelSide } | undefined)?.outside ? [n.id] : [])));
  const liftedEdges: RFEdgeLike[] = [];
  for (const e of edges) {
    if (isGhostEdgeId(e.id)) continue;
    // Group-focus interiors dropped their root-space waypoints on the way
    // out; bring them back so an untouched edge stays byte-identical.
    const basePoints =
      focusIsContainer && part.interiorEdges.has(e.id)
        ? baseEdgeById.get(e.id)?.points
        : undefined;
    // The side a line was drawn from is a side of the frame, or of a stand-in,
    // not of the box itself on its own level. To or from something beside the
    // frame, it is for the level to say.
    const round = beside.has(e.source) || beside.has(e.target);
    const loose = !baseEdgeById.has(e.id) && (round || resolve(e.source) !== e.source || resolve(e.target) !== e.target);
    const { start, end, ...data } = e.data ?? {};
    liftedEdges.push({
      ...e,
      source: resolve(e.source),
      target: resolve(e.target),
      ...(basePoints ? { data: { ...e.data, points: basePoints } } : {}),
      ...(loose
        ? { data: { ...data, ...(start && !round && resolve(e.source) === e.source ? { start } : {}), ...(end && !round && resolve(e.target) === e.target ? { end } : {}) } }
        : {}),
    });
  }

  // Everything the level does not show is view-hidden and carries from base;
  // everything it DOES show is genuinely editable, so absence is deletion.
  //
  // With one correction: a child deleted HERE takes its own contents with it.
  // Those grandchildren are not on this canvas — they live one level deeper —
  // so the plain rule would carry them through, and validation would then null
  // their now-missing parent and strand them at root, at coordinates that only
  // meant something inside the box that no longer exists.
  const survivingChildren = new Set(
    liftedNodes.filter((n) => part.childIds.has(n.id)).map((n) => n.id),
  );
  const orphaned = new Set<string>();
  if (survivingChildren.size < part.childIds.size) {
    for (const id of part.childIds) if (!survivingChildren.has(id)) orphaned.add(id);
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of opts.base.nodes) {
        if (n.parentId && orphaned.has(n.parentId) && !orphaned.has(n.id)) {
          orphaned.add(n.id);
          grew = true;
        }
      }
    }
  }

  const viewHidden = {
    nodes: new Set(
      opts.base.nodes
        .filter((n) => !part.childIds.has(n.id) && !orphaned.has(n.id))
        .map((n) => n.id),
    ),
    edges: new Set(
      opts.base.edges
        .filter(
          (e) =>
            !part.interiorEdges.has(e.id) &&
            !orphaned.has(e.source) &&
            !orphaned.has(e.target),
        )
        .map((e) => e.id),
    ),
  };

  const out = fromReactFlow(liftedNodes, liftedEdges, {
    ...opts,
    viewHidden,
    carryZones: true,
    // `viewHidden` has all that isn't here, what the provider selection hides with it.
    allNodesPresent: true,
  });

  // The carry-through appends hidden elements after the canvas's, and the
  // canvas order is depth-sorted — restore the base document's order so an
  // edit-free lift is byte-identical. New elements keep their arrival order,
  // after everything they didn't displace.
  const lifted = {
    ...out,
    nodes: reorderLikeBase(out.nodes, opts.base.nodes),
    edges: reorderLikeBase(out.edges, opts.base.edges),
  };
  return writeThrough(lifted, nodes, edges, { shown, focusId, resolve, opts, base: opts.base });
}

/** What a level put on the canvas from a document, by view id: to see what has been edited since. */
interface AsShown {
  frame: Record<string, unknown>;
  /** Where the level put what stands round the frame. */
  round: Map<string, { x: number; y: number }>;
  lines: Map<string, { of: string; line: RFEdgeLike }>;
}

const viewCache = new WeakMap<DiagramTemplate, Map<string, DiagramTemplate>>();

/** `scopedView`, kept with the document it was read from: an editor asks for the same one several times over. */
export function levelView(t: DiagramTemplate, focusId: string, containerKinds?: readonly string[], includeHidden = false): DiagramTemplate {
  const key = `${focusId}\u0000${containerKinds?.join() ?? ""}\u0000${includeHidden}`;
  let known = viewCache.get(t);
  if (!known) viewCache.set(t, (known = new Map()));
  let view = known.get(key);
  if (!view) known.set(key, (view = scopedView(t, focusId, { containerKinds, includeHidden })));
  return view;
}

/** Kept with the document it was read from: a canvas is lifted on every frame of a drag. */
const shownCache = new WeakMap<DiagramTemplate, Map<string, AsShown>>();

function asShown(base: DiagramTemplate, focusId: string, containerKinds?: readonly string[], includeHidden = false): AsShown {
  const key = `${focusId}\u0000${containerKinds?.join() ?? ""}\u0000${includeHidden}`;
  let known = shownCache.get(base);
  if (!known) shownCache.set(base, (known = new Map()));
  let shown = known.get(key);
  if (!shown) {
    const view = levelView(base, focusId, containerKinds, includeHidden);
    const own = levelOwnLines(base, focusId, { containerKinds, includeHidden });
    const rf = toReactFlow(view, { containerKinds });
    shown = {
      frame: (rf.nodes.find((n) => isBoundaryNodeId(n.id))?.data ?? {}) as Record<string, unknown>,
      round: new Map(view.nodes.flatMap((n) => (isGhostNodeId(n.id) || n.outside ? [[n.id, { x: n.x, y: n.y }] as const] : []))),
      lines: new Map(rf.edges.flatMap((line) => (own.has(line.id) ? [[line.id, { of: own.get(line.id)!, line }] as const] : []))),
    };
    known.set(key, shown);
  }
  return shown;
}

/**
 * A line as the arrangement drew it, to a box that has been put somewhere else
 * since: the places it gave these ends no longer face each other, but which way
 * out of the frame it takes, and where its words are, still hold.
 */
function letGo(line: DiagramEdge, ends: ReadonlyArray<"start" | "end"> = ["start", "end"]): DiagramEdge {
  const { start, end, ...rest } = line;
  const holds = (which: "start" | "end", a: EdgeAnchor | undefined) => !!a && (!ends.includes(which) || !a.auto || !!a.through);
  return { ...rest, ...(holds("start", start) ? { start } : {}), ...(holds("end", end) ? { end } : {}) };
}

/** What a line's own data says of the line itself, wherever it is drawn. */
const LINE_WORDS = [
  "label", "tech", "style", "color", "direction", "relation", "dependency", "lag", "threats", "secondary", "providers", "date", "seq", "routing", "labelAlign",
  "startHead", "endHead", "startBadge", "endBadge", "startLabel", "endLabel", "startField", "endField", "data",
] as const;
/** What it says of the line as it is drawn here, which the level keeps for itself. */
const LINE_PLACES = ["labelT", "start", "end", "points"] as const;

const alike = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * Edits made to what stands for something, written to what it stands for: the
 * frame's name is its box's, and what a line says is its own on every level.
 * How a line runs here, and where something was moved to beside the frame, is
 * this level's, and is kept in its record.
 */
function writeThrough(
  t: DiagramTemplate,
  nodes: readonly RFNodeLike[],
  edges: readonly RFEdgeLike[],
  { shown, focusId, resolve, opts, base }: { shown: AsShown; focusId: string; resolve: (id: string) => string; opts: ValidateOptions; base: DiagramTemplate },
): DiagramTemplate {
  const name = nodes.find((n) => isBoundaryNodeId(n.id))?.data?.label;
  // Places are the map's to keep: another view puts everything where it wants it.
  const keeps = (base.settings?.boundaryView ?? "map") === "map";
  const renamed = typeof name === "string" && name !== shown.frame.label;
  const put = new Map<string, { x: number; y: number; w: number; h: number }>();
  const known = new Set(base.nodes.map((n) => n.id));
  for (const n of keeps ? nodes : []) {
    const was = shown.round.get(n.id);
    const { x, y } = n.position;
    // One the canvas just made beside the frame stands where it was made.
    const made = !was && !isGhostNodeId(n.id) && n.data?.outside !== undefined && !known.has(n.id);
    if (!made && (!was || (Math.abs(was.x - x) < 0.5 && Math.abs(was.y - y) < 0.5))) continue;
    const size = (...values: unknown[]) => Math.round(Number(values.find((v) => Number(v) > 0)) || 1);
    put.set(n.id, { x: Math.round(x), y: Math.round(y), w: size(n.width, n.style?.width, n.measured?.width), h: size(n.height, n.style?.height, n.measured?.height) });
  }
  const words = new Map<string, Record<string, unknown>>();
  const places = new Map<string, Record<string, unknown>>();
  const baseEdges = new Map(base.edges.map((e) => [e.id, e]));
  const parentOf = new Map(t.nodes.map((n) => [n.id, n.parentId]));
  const isIn = (id: string, box: string) => {
    const guard = new Set<string>();
    for (let at = parentOf.get(id); at && !guard.has(at); at = parentOf.get(at)) {
      if (at === box) return true;
      guard.add(at);
    }
    return false;
  };
  for (const e of edges) {
    const was = shown.lines.get(e.id);
    if (!was) continue;
    const now = (e.data ?? {}) as Record<string, unknown>;
    const then = (was.line.data ?? {}) as Record<string, unknown>;
    const said: Record<string, unknown> = {};
    for (const key of LINE_WORDS) if (!alike(now[key], then[key])) said[key] = now[key];
    // An end the arrangement put somewhere is the arrangement's, however old the canvas's idea of it is.
    const moved = LINE_PLACES.filter((key) => !alike(now[key], then[key]) && !(now[key] as EdgeAnchor | undefined)?.auto);
    // Slid along the line, the words are no longer kept at an end of it, here.
    const freed = "labelAlign" in said && said.labelAlign === undefined;
    if (freed && moved.includes("labelT")) delete said.labelAlign;
    const own = baseEdges.get(was.of);
    const turned = own && (e.source !== was.line.source || e.target !== was.line.target);
    if (turned && e.source === was.line.target && e.target === was.line.source) {
      // Turned round, it is the same line the other way, on every level.
      Object.assign(said, {
        source: own.target, target: own.source, sourcePart: own.targetPart, targetPart: own.sourcePart,
        start: own.end, end: own.start, startField: own.endField, endField: own.startField, points: undefined,
      });
    } else if (turned) {
      // Pointed at something in the box it is drawn to, it is the same line, and
      // goes on to that from here in. Anywhere else, it is to somewhere else.
      for (const [which, partKey, pin, field] of [["source", "sourcePart", "start", "startField"], ["target", "targetPart", "end", "endField"]] as const) {
        if (e[which] === was.line[which]) continue;
        const to = resolve(e[which]);
        const inside = isIn(to, own[which]);
        said[partKey] = inside ? to : undefined;
        if (inside || to === own[which]) delete said[field];
        else Object.assign(said, { [which]: to, [pin]: undefined, points: undefined });
      }
    }
    if (Object.keys(said).length) words.set(was.of, said);
    if (keeps && (moved.length || turned || freed || said.labelAlign !== undefined)) {
      places.set(e.id, { ...Object.fromEntries(moved.map((key) => [key, now[key]])), ...(turned ? { points: undefined } : {}), ...(said.labelAlign !== undefined ? { labelT: undefined } : freed ? { labelT: now.labelT ?? 0.5 } : {}) });
    }
  }
  if (!renamed && !put.size && !words.size && !places.size) return t;
  const meta = { ...t.meta };
  if (places.size || put.size) {
    const view = meta.views?.[focusId] ?? {};
    const lines = { ...view.edges };
    for (const [id, place] of places) lines[id] = { ...lines[id], ...place };
    meta.views = { ...meta.views, [focusId]: { ...view, nodes: { ...view.nodes, ...Object.fromEntries(put) }, edges: lines } };
  }
  return validateTemplate(
    {
      ...t,
      meta,
      nodes: renamed ? t.nodes.map((n) => (n.id === focusId ? { ...n, label: name } : n)) : t.nodes,
      edges: words.size ? t.edges.map((e) => (words.has(e.id) ? { ...e, ...words.get(e.id) } : e)) : t.edges,
    },
    opts,
  );
}

function reorderLikeBase<T extends { id: string }>(current: T[], base: readonly T[]): T[] {
  const rank = new Map(base.map((el, i) => [el.id, i]));
  const known = current.filter((el) => rank.has(el.id));
  const fresh = current.filter((el) => !rank.has(el.id));
  known.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
  return [...known, ...fresh];
}
