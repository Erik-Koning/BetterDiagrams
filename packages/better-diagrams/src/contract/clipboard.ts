/**
 * clipboard.ts — copy, paste, and duplicate over a selection.
 *
 * A cut-down template is what travels, not a bespoke format, so a copied
 * fragment pastes into another diagram, another tab, or a text editor — and
 * anything already able to read the schema can read a clipboard fragment too.
 */
import {
  CONTAINER_KINDS,
  GHOST_NODE_PREFIX,
  isGhostNodeId,
  validateTemplate,
  type DiagramEdge,
  type DiagramNode,
  type DiagramTemplate,
  type LevelSide,
  type ValidateOptions,
} from "./schema";

import { besideOnChart, isChartKind, type ChartAt } from "./charts";
import { standTreesClear, withBranches } from "./trees";
import { moveTopics } from "./tree-edit";

/** Marks a template as a clipboard fragment rather than a whole document. */
export const FRAGMENT_MARKER = "better-diagrams/fragment";

export interface Fragment extends DiagramTemplate {
  meta?: {
    [FRAGMENT_MARKER]?: true;
    /**
     * Zones copied as SUBJECTS (the zone itself was selected), as opposed to
     * riding along because a copied node references them. Paste always clones
     * a subject zone under a fresh id — duplicating a region must produce a
     * second region, never re-point at the original — while ride-along zones
     * keep the reuse-by-id behaviour.
     */
    zoneSubjects?: string[];
    /** Where a node whose parent stayed behind stood in it, by the node's id. */
    homes?: Record<string, FragmentHome>;
    [key: string]: unknown;
  };
}

export interface FragmentHome {
  parentId: string;
  x: number;
  y: number;
  /** What it was worth on the chart it stood on. */
  at?: ChartAt;
  /** The side of the parent's frame it stood on, on the parent's own level. */
  outside?: LevelSide;
  /** The lines that joined it to that frame, which a copy on a level has too. */
  lines?: DiagramEdge[];
}

/**
 * Extract the selected nodes, their descendants, and the edges wholly inside
 * that set.
 *
 * Descendants come along automatically: copying a group without its children
 * would paste an empty box, which is never what was meant. So does what is
 * under a topic of a mind map or a fishbone. Edges with only one
 * end in the selection are dropped — the other end won't exist in the paste.
 *
 * `opts.zones` copies zones as SUBJECTS: the zone itself plus every node
 * whose `zoneId` is that zone (and their descendants and internal edges) —
 * "clone this whole region". Subject zones are recorded in the fragment's
 * meta so paste knows to clone them under fresh ids rather than reuse them.
 *
 * A fragment always carries ABSOLUTE coordinates for its roots: a node whose
 * parent stays behind is re-rooted on paste, and its stored parent-relative
 * x/y would then be read as canvas coordinates.
 */
export function copyFragment(
  template: DiagramTemplate,
  selectedIds: readonly string[],
  opts: { zones?: readonly string[] } = {},
): Fragment {
  const nodeById = new Map(template.nodes.map((n) => [n.id, n]));
  const zoneById = new Map((template.zones ?? []).map((z) => [z.id, z]));
  const subjects = (opts.zones ?? []).filter((id) => zoneById.has(id));
  const subjectSet = new Set(subjects);

  const selected = new Set(withBranches(template, selectedIds));
  // A subject zone brings its members — before descendant growth, so a
  // member group's children come along too.
  for (const node of template.nodes) {
    if (node.zoneId && subjectSet.has(node.zoneId)) selected.add(node.id);
  }

  let grew = true;
  while (grew) {
    grew = false;
    for (const node of template.nodes) {
      if (((node.parentId && selected.has(node.parentId)) || (node.attached && selected.has(node.attached.to))) && !selected.has(node.id)) {
        selected.add(node.id);
        grew = true;
      }
    }
  }

  // A child's stored x/y are RELATIVE to its parent. When the parent does not
  // come along, paste re-roots the copy — so the fragment has to carry
  // ABSOLUTE coordinates, or the copy lands wherever those relative numbers
  // happen to point (a node at 30,60 inside a group at 520,40 would paste
  // itself into the canvas's top-left corner, ~500px from the original).
  // Only the source document knows the ancestor chain, so absolutize here
  // rather than in pasteFragment.
  const absoluteOffset = (node: DiagramNode) => {
    let dx = 0;
    let dy = 0;
    const guard = new Set<string>([node.id]);
    let parent = node.parentId ? nodeById.get(node.parentId) : undefined;
    while (parent && !guard.has(parent.id) && !selected.has(parent.id)) {
      guard.add(parent.id);
      dx += parent.x;
      dy += parent.y;
      parent = parent.parentId ? nodeById.get(parent.parentId) : undefined;
    }
    return { dx, dy };
  };

  const nodes = template.nodes
    .filter((n) => selected.has(n.id))
    .map((n) => {
      if (!n.parentId || selected.has(n.parentId)) return n;
      const { dx, dy } = absoluteOffset(n);
      return dx || dy ? { ...n, x: n.x + dx, y: n.y + dy } : n;
    });
  const edges = template.edges.filter((e) => selected.has(e.source) && selected.has(e.target));

  // Where each one that leaves its parent behind stood in it, for a paste back
  // onto a box's own level: neither its place there nor the side of the frame
  // it stood on can be read off a copy that is at the root.
  const homes: Record<string, FragmentHome> = {};
  for (const { id, parentId, x, y, outside, at } of template.nodes) {
    if (!parentId || !selected.has(id) || selected.has(parentId)) continue;
    const lines = outside ? template.edges.filter((e) => (e.source === id && e.target === parentId) || (e.source === parentId && e.target === id)) : [];
    homes[id] = { parentId, x, y, ...(at ? { at } : {}), ...(outside ? { outside } : {}), ...(lines.length ? { lines } : {}) };
  }

  // Carry the zones the fragment references, so pasting into an empty diagram
  // keeps the provider semantics rather than silently unzoning everything.
  const referenced = new Set(nodes.map((n) => n.zoneId).filter(Boolean) as string[]);
  for (const id of subjects) referenced.add(id);
  const zones = (template.zones ?? []).filter((z) => referenced.has(z.id));

  return {
    version: 1,
    meta: { [FRAGMENT_MARKER]: true, ...(subjects.length ? { zoneSubjects: subjects } : {}), ...(Object.keys(homes).length ? { homes } : {}) },
    ...(zones.length ? { zones } : {}),
    nodes,
    edges,
  };
}

export interface PasteResult {
  template: DiagramTemplate;
  /** Ids of the pasted nodes, so the caller can select them. */
  newNodeIds: string[];
  /** Ids of zones the paste CREATED (subject clones and cross-diagram carries). */
  newZoneIds: string[];
  /** fragment id → pasted id, for every node, edge, and zone that came along. */
  idMap: Record<string, string>;
}

/**
 * Merge a fragment into a template under fresh ids.
 *
 * Every id is remapped — nodes, edges, zones — and the internal references
 * (`parentId`, `zoneId`, edge endpoints) are rewritten to match, so pasting
 * twice yields two independent copies rather than a second reference to the
 * first. A parent outside the fragment is dropped rather than dangling.
 */
export function pasteFragment(
  template: DiagramTemplate,
  fragment: DiagramTemplate,
  options: {
    offset?: number;
    makeId?: (prefix: string) => string;
    /** The box whose own level the copies land on; the top level when left out. */
    into?: string | null;
    /** A topic of a mind map or a fishbone the pasted topics go under. */
    under?: string | null;
    /** A diagram from somewhere else, whole: its places are its own, so it goes to the right of all there is. */
    beside?: boolean;
  } & ValidateOptions = {},
): PasteResult {
  const pasted = pasteAsIs(template, fragment, options);
  const { under } = options;
  // A tree that lands whole stands clear of what is there; one put on another is placed by that.
  const kinds = options.containerKinds ?? CONTAINER_KINDS;
  const clear = standTreesClear(pasted.template, pasted.newNodeIds, kinds);
  const grown = under ? moveTopics(clear, pasted.newNodeIds, under, "under", { containerKinds: kinds }) : null;
  return { ...pasted, template: grown?.template ?? clear };
}

/** The paste itself: everything a step along from where it was, trees too. */
function pasteAsIs(template: DiagramTemplate, fragment: DiagramTemplate, options: Parameters<typeof pasteFragment>[2] = {}): PasteResult {
  const offset = options.offset ?? 28;
  let counter = 0;
  const makeId =
    options.makeId ?? ((prefix: string) => `${prefix}_copy${counter++ || ""}${Date.now().toString(36)}`);

  const existing = new Set([
    ...template.nodes.map((n) => n.id),
    ...template.edges.map((e) => e.id),
    ...(template.zones ?? []).map((z) => z.id),
  ]);

  // Three maps, not one. Zones, nodes and edges are SEPARATE namespaces — the
  // schema prefixes zone ids on the canvas precisely so a zone and a node may
  // share one — and a single map keyed by the bare id lets whichever came
  // last overwrite the others. The visible damage: a zone "aws" holding a
  // group "aws" pastes with every member un-zoned (the node's entry answers
  // the zone lookup), and an edge whose id matches a node's is dropped for
  // pointing at itself.
  const zoneMap = new Map<string, string>();
  const nodeMap = new Map<string, string>();
  const edgeMap = new Map<string, string>();

  const fresh = (into: Map<string, string>, oldId: string, prefix: string) => {
    let id = makeId(prefix);
    // A caller-supplied `makeId` may be deterministic (tests pass
    // `p => `${p}_copy``), in which case re-calling it can never resolve a
    // collision. Suffix instead of spinning.
    for (let bump = 2; existing.has(id); bump++) id = `${makeId(prefix)}_${bump}`;
    existing.add(id);
    into.set(oldId, id);
    return id;
  };

  // Reuse a zone that already exists by id — pasting into the same diagram
  // should land in the same zone, not clone it. SUBJECT zones are the
  // exception: the zone itself was what the user copied, so it always clones
  // under a fresh id (see copyFragment's `opts.zones`).
  const subjects = new Set((fragment as Fragment).meta?.zoneSubjects ?? []);
  const zoneIds = new Set((template.zones ?? []).map((z) => z.id));
  const newZones = (fragment.zones ?? []).filter((z) => subjects.has(z.id) || !zoneIds.has(z.id));
  for (const zone of fragment.zones ?? []) {
    if (!subjects.has(zone.id) && zoneIds.has(zone.id)) zoneMap.set(zone.id, zone.id);
    else fresh(zoneMap, zone.id, zone.id);
  }

  for (const node of fragment.nodes) fresh(nodeMap, node.id, node.id);
  for (const edge of fragment.edges) fresh(edgeMap, edge.id, edge.id);

  const inFragment = new Set(fragment.nodes.map((n) => n.id));

  // A box's own level is a canvas of its own. What was copied off it goes back
  // where it was, a step along; what comes from anywhere else has no place on
  // it yet, and goes to the right of what is there.
  const into = options.into && template.nodes.some((n) => n.id === options.into) ? options.into : null;
  const homes = (fragment as Fragment).meta?.homes ?? {};
  const isRoot = (node: DiagramNode) => !node.parentId || !inFragment.has(node.parentId);
  const strangers = into || options.beside ? fragment.nodes.filter((n) => isRoot(n) && (!into || homes[n.id]?.parentId !== into) && !homes[n.id]?.outside) : [];
  const there = [...template.nodes.filter((n) => n.parentId === into && !n.outside), ...(into ? [] : (template.zones ?? []))];
  const shift = strangers.length
    ? {
        x: (there.length ? Math.max(...there.map((n) => n.x + n.w)) + (options.beside ? 80 : offset) : 0) - Math.min(...strangers.map((n) => n.x)),
        y: (there.length ? Math.min(...there.map((n) => n.y)) : 0) - Math.min(...strangers.map((n) => n.y)),
      }
    : { x: 0, y: 0 };
  // Without a level to stand beside, those that stood outside a parent are in
  // the open: one under another, past what else came.
  const open = new Map<string, { x: number; y: number }>();
  if (!into) {
    const [stood, others] = [true, false].map((is) => fragment.nodes.filter((n) => isRoot(n) && !!homes[n.id]?.outside === is));
    const at = others!.length
      ? { x: Math.max(...others!.map((n) => n.x + n.w)) + 60, y: Math.min(...others!.map((n) => n.y)) }
      : { x: stood![0]?.x ?? 0, y: stood![0]?.y ?? 0 };
    for (const n of stood!) {
      open.set(n.id, { x: at.x + offset, y: at.y + offset });
      at.y += n.h + 28;
    }
  }
  const rootPlace = (node: DiagramNode): Partial<DiagramNode> => {
    if (!into && options.beside) return { x: node.x + shift.x, y: node.y + shift.y };
    if (!into) return open.get(node.id) ?? { x: node.x + offset, y: node.y + offset };
    const home = homes[node.id];
    if (home?.outside) return { x: 0, y: 0, outside: home.outside };
    return home?.parentId === into ? { x: home.x + offset, y: home.y + offset } : { x: node.x + shift.x, y: node.y + shift.y };
  };

  // A box copied off a chart that is here goes back on it, a step along each scale and in the same column and row.
  const chartOf = (source: DiagramNode): DiagramNode | undefined => {
    const home = homes[source.id];
    return home?.at ? template.nodes.find((n) => n.id === home.parentId && isChartKind(n.kind)) : undefined;
  };
  const nodes = fragment.nodes.map((source) => {
    const { outside, attached, ...node } = source;
    const rooted = isRoot(source);
    const chart = rooted ? chartOf(source) : undefined;
    // Still on its box if the box came along; copied alone, it is put on the same one, which may not be here.
    const host = attached && (nodeMap.get(attached.to) ?? (template.nodes.some((n) => n.id === attached.to) ? attached.to : undefined));
    return {
      ...node,
      ...(host ? { attached: { ...attached, to: host, ...(nodeMap.has(attached.to) ? {} : { at: undefined }) } } : {}),
      ...(outside && !rooted ? { outside } : {}),
      id: nodeMap.get(node.id)!,
      // Keep the parent only if it came along; otherwise the copy is on the
      // canvas it was pasted onto.
      parentId: chart ? chart.id : rooted ? into : nodeMap.get(node.parentId!)!,
      zoneId: node.zoneId ? (zoneMap.get(node.zoneId) ?? null) : null,
      // Offset only the roots — a child is positioned relative to its parent,
      // which has already moved, so offsetting it too would double the shift.
      ...(rooted ? rootPlace(source) : {}),
      ...(chart ? { at: besideOnChart(chart.axes, homes[source.id]!.at!) } : {}),
    };
  });

  // Waypoints are places on the canvas the line is drawn on. On this one, they
  // go where the boxes at its ends went, and nowhere if those went apart; in a
  // box that came along whole, its canvas came with it.
  const sources = new Map(fragment.nodes.map((n) => [n.id, n]));
  const placed = new Map(nodes.map((n) => [n.id, n]));
  const frames = new Set<string>(options.containerKinds ?? CONTAINER_KINDS);
  const shiftOf = (id: string): { x: number; y: number } => {
    let at = sources.get(id)!;
    for (const guard = new Set<string>(); !isRoot(at) && !guard.has(at.id); at = sources.get(at.parentId!)!) {
      guard.add(at.id);
      if (!frames.has(sources.get(at.parentId!)!.kind as string)) return { x: 0, y: 0 };
    }
    const now = placed.get(nodeMap.get(at.id)!)!;
    return { x: now.x - at.x, y: now.y - at.y };
  };
  const routeOf = (edge: DiagramEdge): DiagramEdge["points"] => {
    const [a, b] = [shiftOf(edge.source), shiftOf(edge.target)];
    return a.x === b.x && a.y === b.y ? edge.points!.map(([x, y]): [number, number] => [x + a.x, y + a.y]) : undefined;
  };
  const edges = fragment.edges.map((edge) => ({
    ...edge,
    id: edgeMap.get(edge.id)!,
    source: nodeMap.get(edge.source)!,
    target: nodeMap.get(edge.target)!,
    // A part came with the box it is in.
    ...(edge.sourcePart ? { sourcePart: nodeMap.get(edge.sourcePart) } : {}),
    ...(edge.targetPart ? { targetPart: nodeMap.get(edge.targetPart) } : {}),
    ...(edge.points ? { points: routeOf(edge) } : {}),
  }));

  // One that stood beside a box's frame joined to it is joined to the frame it
  // lands beside. How the line was drawn there went with the place it had.
  for (const { id: old } of into ? fragment.nodes : []) {
    const { outside, lines } = homes[old] ?? {};
    if (!outside || !Array.isArray(lines)) continue;
    for (const said of lines as unknown[]) {
      if (!said || typeof said !== "object") continue;
      const { points: _points, start: _start, end: _end, ...line } = said as DiagramEdge;
      if (line.source !== old && line.target !== old) continue;
      const mine = nodeMap.get(old)!;
      const [source, target] = line.source === old ? [mine, into!] : [into!, mine];
      edges.push({ ...line, id: fresh(edgeMap, line.id, line.id), source, target });
    }
  }

  // A cloned region has to be able to CLAIM the members pasted into it. The
  // editor re-derives zone membership from geometry after every change, and
  // `zoneAt` breaks a tie on equal z and equal area by keeping the first zone
  // it saw — always the original, which comes first in this array. A clone
  // sitting on top of its source would therefore hand its members straight
  // back and end up empty. Stack it above everything instead.
  const topZ = Math.max(0, ...(template.zones ?? []).map((z) => z.z ?? 0));
  const zones = [
    ...(template.zones ?? []),
    ...newZones.map((zone, index) => ({
      ...zone,
      id: zoneMap.get(zone.id)!,
      x: zone.x + offset,
      y: zone.y + offset,
      z: topZ + 1 + index,
    })),
  ];

  return {
    template: validateTemplate(
      {
        ...template,
        ...(zones.length ? { zones } : {}),
        nodes: [...template.nodes, ...nodes],
        edges: [...template.edges, ...edges],
      },
      options,
    ),
    newNodeIds: nodes.map((n) => n.id),
    newZoneIds: newZones.map((z) => zoneMap.get(z.id)!),
    // The public map is about NODES: every consumer looks up a node id in
    // it (a re-attached boundary edge, the editor's selection carry-over).
    // Zone entries ride along for a caller that copied a region, and node
    // entries win a collision because that is what the field is read for.
    idMap: { ...Object.fromEntries(zoneMap), ...Object.fromEntries(nodeMap) },
  };
}

/**
 * Duplicate a selection in place, carrying its connections.
 *
 * Two different intents, two behaviours:
 * - **Copy/paste** travels as a fragment and keeps only the edges wholly
 *   inside the selection — the other endpoint may not exist wherever the
 *   fragment lands.
 * - **Duplicate** (this) happens in the same document, so boundary edges are
 *   duplicated too: the selected endpoint moves to the clone, the outside
 *   endpoint stays on the original neighbour. Internal edges clone between
 *   the copies, exactly as paste does.
 */
export function duplicateWithConnections(
  template: DiagramTemplate,
  selectedIds: readonly string[],
  options: {
    offset?: number;
    makeId?: (prefix: string) => string;
    /** Zone ids to duplicate as subjects — the zone plus its members. */
    zones?: readonly string[];
    /** The box whose own level the copies land on; the top level when left out. */
    into?: string | null;
  } & ValidateOptions = {},
): PasteResult {
  const fragment = copyFragment(template, selectedIds, { zones: options.zones });
  const copied = new Set(fragment.nodes.map((n) => n.id));

  // Boundary edges: exactly one endpoint in the copied set. Collected from
  // the ORIGINAL document — the fragment dropped them by design.
  // A line that goes on to a copied part of a box that isn't copied is one of
  // that part's: its copy has one too, on the levels the part is on.
  const boundary = template.edges.flatMap((e) => {
    const { sourcePart, targetPart, ...line } = e;
    const own: DiagramEdge = {
      ...line,
      ...(sourcePart ? (copied.has(sourcePart) && !copied.has(e.source) ? { source: sourcePart } : { sourcePart }) : {}),
      ...(targetPart ? (copied.has(targetPart) && !copied.has(e.target) ? { target: targetPart } : { targetPart }) : {}),
    };
    return copied.has(own.source) !== copied.has(own.target) ? [own] : [];
  });

  // Those lines are among the boundary ones here, and are not to be copied twice.
  for (const home of Object.values(fragment.meta?.homes ?? {})) delete home.lines;
  const pasted = pasteAsIs(template, fragment, options);

  const taken = new Set([
    ...pasted.template.nodes.map((n) => n.id),
    ...pasted.template.edges.map((e) => e.id),
  ]);
  let counter = 0;
  const freshEdgeId = (base: string) => {
    let id = `${base}_dup${Date.now().toString(36)}`;
    while (taken.has(id)) id = `${base}_dup${Date.now().toString(36)}${++counter}`;
    taken.add(id);
    return id;
  };

  const reattached = boundary.map((e) => {
    // A boundary edge keeps ONE endpoint and moves the other to the clone, so
    // whatever route was drawn for it no longer describes the line it is now:
    // the waypoints still bend toward the original, which reads as the copy's
    // arrow reaching back into its source. Pinned anchors survive — a side is
    // intent, and both boxes still have that side.
    const { points: _staleRoute, ...rest } = e;
    return {
      ...rest,
      id: freshEdgeId(e.id),
      source: pasted.idMap[e.source] ?? e.source,
      target: pasted.idMap[e.target] ?? e.target,
      ...(e.sourcePart ? { sourcePart: pasted.idMap[e.sourcePart] ?? e.sourcePart } : {}),
      ...(e.targetPart ? { targetPart: pasted.idMap[e.targetPart] ?? e.targetPart } : {}),
    };
  });

  // The copy of a box opens as the box does: who is on its level, on which
  // side and where. How its lines ran there was those lines', and starts again.
  const alike = <T,>(record: Record<string, T> | undefined) =>
    record &&
    Object.fromEntries(
      Object.entries(record).map(([key, value]) => {
        const id = isGhostNodeId(key) ? key.slice(GHOST_NODE_PREFIX.length) : key;
        return [key.slice(0, key.length - id.length) + (pasted.idMap[id] ?? id), value];
      }),
    );
  const views = Object.entries(template.meta?.views ?? {}).flatMap(([focus, { nodes, sides, shown }]) => {
    if (!copied.has(focus) || !(nodes || sides || shown)) return [];
    return [[pasted.idMap[focus]!, { nodes: alike(nodes), sides: alike(sides), shown: alike(shown) }] as const];
  });
  const meta = views.length ? { ...pasted.template.meta, views: { ...pasted.template.meta?.views, ...Object.fromEntries(views) } } : pasted.template.meta;

  return {
    ...pasted,
    template: standTreesClear(
      validateTemplate({ ...pasted.template, meta, edges: [...pasted.template.edges, ...reattached] }, options),
      pasted.newNodeIds,
      options.containerKinds ?? CONTAINER_KINDS,
    ),
  };
}

/**
 * Parse clipboard text into a fragment, or null if it isn't one.
 *
 * Takes the same `ValidateOptions` as everything else: without the host's
 * registry, validation coerces an extension kind or icon back to
 * "service"/"none" — and since paste prefers the SYSTEM clipboard, that would
 * silently downgrade every cross-tab paste of a registry-extended document.
 */
export function parseFragment(text: string, options: ValidateOptions = {}): DiagramTemplate | null {
  try {
    const parsed = JSON.parse(text);
    if (!parsed || !Array.isArray(parsed.nodes)) return null;
    // Accept a whole template too — pasting an exported diagram into another
    // one is a reasonable thing to want.
    return validateTemplate(parsed, options);
  } catch {
    return null;
  }
}
