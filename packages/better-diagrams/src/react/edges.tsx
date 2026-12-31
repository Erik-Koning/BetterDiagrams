/**
 * edges.tsx — the labeled floating edge.
 *
 * The curve is computed from the two node boxes by `floatingEdgeGeometry`
 * rather than from handle coordinates, so:
 *   - edges re-route sensibly as nodes move, without the user picking handles
 *   - the Canvas2D/SVG exporters, which call the same function, produce output
 *     that matches the screen exactly
 *   - an edge loaded from JSON with no `sourceHandle` still renders
 *
 * The label slides along the curve by dragging it, persisted as `labelT` —
 * and dragging it AWAY from the curve bends the line instead, the text acting
 * as a handle on the line it names.
 *
 * Shaping the line, all direct manipulation:
 *   - drag anywhere on it to bend it there (a waypoint is born under the
 *     pointer); double-click does the same without the drag
 *   - drag its label perpendicular to it to shape the line without having to
 *     hit the 2px stroke under the words — it moves the dot that governs the
 *     label's stretch of line where there is one, and only mints a new dot on
 *     a line that has none, so nudging a line repeatedly cannot litter it
 *   - drag a waypoint to move it, double-click one to remove it
 *   - on a selected edge, drag an endpoint to pin where it attaches — or drop
 *     it on another node to re-attach the edge there
 */
import { aimedOnChart } from "../contract/charts";
import { kindDef, type ResolvedRegistry } from "./registry-types";
import { memo, useCallback, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import {
  EdgeLabelRenderer,
  ViewportPortal,
  useInternalNode,
  useReactFlow,
  useReactFlowStoreApi,
  useShallow,
  type Edge,
  type EdgeProps,
  type EdgesStore,
  type NodesStore,
} from "@xyflow/react";
import {
  anchorFromPoint,
  crowsFootPath,
  dashedStroke,
  edgeGeometryFor,
  edgeHeadPath,
  nearestTOnCurve,
  strokePath,
  type Box,
  type EdgeGeometry,
  type EdgePathSpec,
} from "../contract/geometry";
import {
  EDGE_COLOR_HEX,
  EDGE_DASH,
  fieldAnchors,
  MAX_EDGE_POINTS,
  drawnFrames,
  lineEndSlots,
  runsThrough,
  withEndSlots,
  type DiagramEdgeData,
  type DiagramNodeData,
  type EndSlots,
  type LayoutEnds,
  type Notation,
  descriptionOverRows,
} from "../contract/schema";
import { sidesMeant } from "../contract/relations";
import { END_BADGE_FONT, endInset, endTextPlace, glyphPlace, lineEndMarks, placeEndBadge, type PlacedBadge } from "../contract/line-ends";
import { topDropTarget } from "./dangling";
import { isBundleEdge } from "./studio-utils";
import { formatDiagramDate } from "../contract/timeline";
import { lineNote, nameTagsReach } from "../contract/tasks";
import { lineThreats, threatMark } from "../contract/threats";
import { edgeRuleStroke } from "./rule-style";
import { useStudio } from "./context";
import { edgeLabelLayout } from "./shapes";
import { glowInk } from "./path-view";

/** The bright route colour's fallback hex — the class re-resolves it per theme. */
const ROUTE_HEX = "#ff2d95";

export type LabeledEdgeType = Edge<DiagramEdgeData, "labeled">;

/**
 * Where a new waypoint slots into the stored route: ordered by position along
 * the curve, so the line keeps travelling in one direction through its points.
 */
function insertionIndex(
  geo: EdgeGeometry,
  points: ReadonlyArray<readonly [number, number]>,
  point: { x: number; y: number },
): number {
  const tNew = nearestTOnCurve(geo, point);
  for (let i = 0; i < points.length; i++) {
    if (tNew < nearestTOnCurve(geo, { x: points[i][0], y: points[i][1] })) return i;
  }
  return points.length;
}

/** How close (px) a dragged waypoint must come to a reference line to snap. */
const SNAP_TOL = 6;

/**
 * How far the pointer must leave the line, dragging a label, before the drag
 * MINTS a waypoint on a line that has none. Deliberately blunt: a new bend is
 * a new thing in the document, and a label nudged along its line must not keep
 * leaving dots behind. Measured as CHANGE in the offset from the curve, not
 * raw distance — the pointer grabs the text a few px off the line already, and
 * that head start must not count as a bend.
 */
const LABEL_BEND_TOL = 18;

/**
 * The same threshold when the drag will MOVE a waypoint the line already has.
 * Nothing is created, so nothing is lost by being responsive.
 */
const LABEL_MOVE_TOL = 6;

/**
 * How far the pointer must travel before a press on the label counts as a
 * drag at all. Small enough that a deliberate nudge still registers, large
 * enough that trackpad jitter during a click does not move anything.
 */
const LABEL_DRAG_TOL = 3;

/**
 * The label layer's geometry. Inline rather than in the stylesheet because it
 * is load-bearing, not decorative: an outermost svg sized 0×0 paints NOTHING
 * in Chrome — `overflow: visible` or not — which is exactly how every edge
 * label went invisible the first time they moved into this portal. A DOM test
 * can see an inline style; it cannot see a stylesheet, and jsdom cannot see
 * paint at all.
 *
 * `pointerEvents: none` is what stops a full-size layer (one per edge, all
 * stacked over the canvas) from swallowing clicks meant for nodes; the label
 * group inside re-enables them for itself, and hit-testing still reaches it
 * where it paints outside this box.
 */
const LABEL_LAYER_STYLE: CSSProperties = {
  position: "absolute",
  top: 0,
  left: 0,
  width: "100%",
  height: "100%",
  overflow: "visible",
  pointerEvents: "none",
};

/**
 * The document-wide pass over the whole canvas (`lineEndSlots`): which
 * row-anchored ends trade rows so lines leaving one side of a table don't
 * cross, and where the ends sharing a side of a box sit in its bundle. An
 * edge knows only its own two boxes, and this needs every edge on every
 * side — so it runs over React Flow's stores, once per change of the node or
 * edge arrays (a drag frame, a measure, an edit) or the notation, and every
 * edge reads its own slots from the shared result. Keyed on the arrays'
 * identity: nothing an edge draws with changes without one of them changing.
 *
 * The boxes are the same ones the edge component draws with — the store's
 * absolute positions and measured sizes — so the pass and the line it moves
 * can never disagree about where a row or a side is.
 */
const endSlotsCache = new WeakMap<
  NodesStore["nodes"],
  { edges: EdgesStore["edges"]; notation: Notation | undefined; sharing: LayoutEnds | undefined; slots: Map<string, EndSlots> }
>();
function endSlotsOf(
  { nodes, nodeLookup }: NodesStore,
  { edges }: EdgesStore,
  notation: Notation | undefined,
  sharing: LayoutEnds | undefined,
): Map<string, EndSlots> {
  const hit = endSlotsCache.get(nodes);
  if (hit && hit.edges === edges && hit.notation === notation && hit.sharing === sharing) return hit.slots;
  const nodeOf = (id: string) => {
    const node = nodeLookup.get(id);
    if (!node || node.hidden) return undefined;
    const data = node.data as DiagramNodeData | undefined;
    const { x, y } = node.internals.positionAbsolute;
    return {
      fields: data?.fields,
      description: data && descriptionOverRows(data),
      box: { x, y, width: node.measured?.width ?? 0, height: node.measured?.height ?? 0 },
      tags: data && nameTagsReach(data),
    };
  };
  const slots = lineEndSlots(
    edges.flatMap((e) => {
      const data = e.data as DiagramEdgeData | undefined;
      return e.hidden
        ? []
        : [
            {
              id: e.id,
              source: e.source,
              target: e.target,
              start: data?.start,
              end: data?.end,
              startField: data?.startField,
              endField: data?.endField,
              points: data?.points,
              relation: data?.relation,
              direction: data?.direction,
              startHead: data?.startHead,
              endHead: data?.endHead,
              startLabel: data?.startLabel,
              endLabel: data?.endLabel,
              startBadge: data?.startBadge,
              endBadge: data?.endBadge,
              label: data?.label,
              labelAlign: data?.labelAlign,
              tech: data?.tech,
              date: data && lineNote(data),
              seq: data?.seq,
              hush: data?.hush,
            },
          ];
    }),
    nodeOf,
    notation,
    edges.some((e) => e.data && runsThrough(e.data as DiagramEdgeData))
      ? drawnFrames(
          nodes.map((n) => ({ id: n.id, parentId: n.parentId, outside: (n.data as DiagramNodeData | undefined)?.outside })),
          (id) => nodeOf(id)?.box,
        )
      : undefined,
    sharing,
  );
  endSlotsCache.set(nodes, { edges, notation, sharing, slots });
  return slots;
}

const NO_SLOTS: EndSlots = {};

/**
 * One edge's own slots, kept up with the boxes and the lines alike: React Flow
 * holds them in two stores, and the pass reads both. Everything in the slots
 * is a primitive, so they are the same object for as long as none of it
 * changes — an edge the pass left alone never re-renders for it.
 */
function useEndSlots(id: string, notation: Notation | undefined, sharing: LayoutEnds | undefined): EndSlots {
  const { nodesStore, edgesStore } = useReactFlowStoreApi();
  const subscribe = useCallback(
    (onChange: () => void) => {
      const offNodes = nodesStore.subscribe(onChange);
      const offEdges = edgesStore.subscribe(onChange);
      return () => {
        offNodes();
        offEdges();
      };
    },
    [nodesStore, edgesStore],
  );
  const select = useShallow(() => endSlotsOf(nodesStore.getState(), edgesStore.getState(), notation, sharing).get(id) ?? NO_SLOTS);
  const read = () => select(undefined);
  return useSyncExternalStore(subscribe, read, read);
}

/** The outline a line's end meets: a node's own, or none for one drawn as an icon and a name. */
/** What a node on the canvas is worth, and the chart it is on. */
const chartPlace = (node: { data: unknown; parentId?: string } | undefined) => node && { at: (node.data as DiagramNodeData).at, parentId: node.parentId };

const shapeOf = (registry: ResolvedRegistry, data: DiagramNodeData | undefined) =>
  data?.brief ? undefined : kindDef(registry, data?.kind as string).shape;

/** Where along the whole of a line, its run out of a group included, a point is nearest to it. */
function nearestT(geo: EdgeGeometry, point: { x: number; y: number }): number {
  const off = (t: number) => Math.hypot(geo.at(t).x - point.x, geo.at(t).y - point.y);
  const steps = Array.from({ length: 81 }, (_, i) => i / 80);
  return steps.reduce((best, t) => (off(t) < off(best) ? t : best));
}

/** The nearest reference within snapping distance, or nothing. */
function snapAxis(v: number, refs: readonly number[]): number | null {
  let best: number | null = null;
  for (const r of refs) {
    if (Math.abs(v - r) <= SNAP_TOL && (best === null || Math.abs(v - r) < Math.abs(v - best))) {
      best = r;
    }
  }
  return best;
}

export const LabeledEdge = memo(function LabeledEdge({
  id,
  source,
  target,
  data,
  selected,
}: EdgeProps<LabeledEdgeType>) {
  const { readOnly, requestCommit, registry, showToast, notation, sharedEnds, mode, ruleEdgeStyles, showThreats = true } = useStudio();
  const { screenToFlowPosition, setEdges, setNodes, getEdges, getNodes, getInternalNode } =
    useReactFlow();
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  // Where the document-wide pass puts this edge's ends: a traded row, or a
  // place in the bundle on a side it shares.
  const { start: startSlot, end: endSlot, startSide, endSide, startThrough, endThrough, bend } = useEndSlots(id, notation, sharedEnds);
  const draggingRef = useRef(false);
  /**
   * An endpoint mid-drag: its end of the line follows the pointer instead of
   * its box, and `drop` names the node it would re-attach to if released now.
   */
  const [dragEnd, setDragEnd] = useState<{
    which: "start" | "end";
    x: number;
    y: number;
    drop: string | null;
  } | null>(null);
  /** Inline label editor open (double-click on the line or its label). */
  const [labelEditOpen, setLabelEditOpen] = useState(false);
  /**
   * The same edit as every gate below sees it. Read-only has no inline editor,
   * so a host that flips it mid-edit ends that edit in ONE place rather than
   * three: keyed to the raw state, the field unmounted while the gates went on
   * hiding the static text it stands in for — and read-only also refuses the
   * double-click that would re-open it, so the label stayed gone. The state
   * itself is left alone, so regaining write access reopens the field.
   */
  const editingLabel = labelEditOpen && !readOnly;
  /**
   * Alignment guides while a waypoint drags: the reference lines the dragged
   * point is currently snapped to, drawn as dashed hints.
   */
  const [guides, setGuides] = useState<{ x?: number; y?: number } | null>(null);
  // A stand-in for SEVERAL edges — collapse-rerouted, or a level's projection
  // of a bundle crossing its frame. There is no one line to edit through it,
  // so offer none. A level's stand-in for one line is that line: what is said
  // on it goes to the document, and how it runs here to the level's record.
  const synthetic = isBundleEdge({ id, data });

  const box = (node: typeof sourceNode): Box | null => {
    if (!node) return null;
    const { x, y } = node.internals.positionAbsolute;
    return {
      x,
      y,
      width: node.measured?.width ?? 0,
      height: node.measured?.height ?? 0,
    };
  };

  const s = box(sourceNode);
  const t = box(targetNode);

  /**
   * The stored route with field references resolved: a foreign key lands on
   * the row it names rather than on the middle of the table — or on the row
   * the un-crossing pass traded it to. Recomputed from the live boxes each
   * time, because which face the line leaves through follows the nodes as
   * they are dragged.
   */
  const specOf = (sBox: Box, tBox: Box): EdgePathSpec => {
    const side = (node: typeof sourceNode, b: Box) => {
      const nodeData = node?.data as DiagramNodeData | undefined;
      return {
        fields: nodeData?.fields,
        description: nodeData && descriptionOverRows(nodeData),
        h: b.height,
        centerX: b.x + b.width / 2,
      };
    };
    return {
      ...withEndSlots(
        fieldAnchors(
          {
            start: data?.start,
            end: data?.end,
            startField: data?.startField,
            endField: data?.endField,
          },
          side(sourceNode, sBox),
          side(targetNode, tBox),
        ),
        { start: startSlot, end: endSlot, startSide, endSide, startThrough, endThrough, bend },
      ),
      points: data?.points,
      startShape: shapeOf(registry, sourceNode?.data as DiagramNodeData | undefined),
      endShape: shapeOf(registry, targetNode?.data as DiagramNodeData | undefined),
      aimed: aimedOnChart(data, chartPlace(sourceNode), chartPlace(targetNode)),
    };
  };

  /**
   * Dragging the label is TWO gestures in one, split by direction:
   *
   *   along the line       → slide the label (labelT), as it always has
   *   away from the line   → shape the line, the label riding it as a handle:
   *                          it moves the dot governing the label's stretch of
   *                          line, or mints one if the line has none
   *
   * Both run at once, because both are just components of one drag: the
   * pointer's foot on the curve gives the slide, its offset from the curve
   * gives the bend. The line is bent through the pointer MINUS the offset the
   * label was grabbed at, so the line lands where the text was, not where the
   * text happens to hang above it.
   *
   * All of it is measured against the geometry AT GRAB TIME. Re-measuring a
   * curve that the bend is currently reshaping would let the label chase its
   * own waypoint down the line.
   */
  const onLabelPointerDown = useCallback(
    (event: React.PointerEvent<SVGElement>) => {
      if (readOnly || !s || !t) return;
      event.stopPropagation();
      const element = event.currentTarget;
      element.setPointerCapture(event.pointerId);
      draggingRef.current = true;

      const grabGeo = edgeGeometryFor(data?.routingResolved, s, t, data?.labelT ?? 0.5, specOf(s, t));
      const from = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const grabFoot = grabGeo.at(nearestTOnCurve(grabGeo, from));
      // Where the pointer sits relative to the line at grab: subtracted from
      // every later position, so a straight slide reads as zero bend.
      const offset = { x: from.x - grabFoot.x, y: from.y - grabFoot.y };
      const basePoints = data?.points ?? [];
      /**
       * Which dot this drag will move. A line is divided into sections by its
       * waypoints; the label sits on one of them, and the dots bounding that
       * section are the ones that shape it. Reuse the nearer of those rather
       * than minting another — a line the user keeps nudging by its label
       * should end up with ONE bend they move, not a trail of them.
       *
       * Only a line with no dots at all gets a new one.
       */
      const grabT = nearestTOnCurve(grabGeo, from);
      const along = basePoints
        .map((pt, index) => ({ index, pt, t: nearestTOnCurve(grabGeo, { x: pt[0], y: pt[1] }) }))
        .sort((a, b) => a.t - b.t);
      const before = [...along].reverse().find((dot) => dot.t <= grabT);
      const after = along.find((dot) => dot.t > grabT);
      const nearer =
        before && after
          ? Math.hypot(before.pt[0] - grabFoot.x, before.pt[1] - grabFoot.y) <=
            Math.hypot(after.pt[0] - grabFoot.x, after.pt[1] - grabFoot.y)
            ? before
            : after
          : (before ?? after);
      const reuseIndex = nearer?.index ?? -1;
      const reusePoint = nearer?.pt;
      // Moving an existing dot is always available — it adds nothing, so the
      // waypoint cap does not apply to it.
      const canBend =
        !synthetic && (reuseIndex >= 0 || basePoints.length < MAX_EDGE_POINTS);
      // Same soft snapping as dragging the line itself: level runs read as
      // deliberate rather than nearly-aligned.
      const refsX = [Math.round(grabGeo.at(0).x), Math.round(grabGeo.tip.x), ...basePoints.map((pt) => pt[0])];
      const refsY = [Math.round(grabGeo.at(0).y), Math.round(grabGeo.tip.y), ...basePoints.map((pt) => pt[1])];
      let bendIndex = -1;

      /**
       * A click is not a drag.
       *
       * Without a threshold, the pointer jitter of an ordinary click on a
       * trackpad rewrote `labelT` and pushed an undo entry — so selecting a
       * label nudged it, and ⌘Z afterwards moved it back. The line-drag path
       * has had this guard all along; the label needed the same one.
       */
      let travelled = false;

      const move = (e: PointerEvent) => {
        if (!draggingRef.current) return;
        const point = screenToFlowPosition({ x: e.clientX, y: e.clientY });
        if (!travelled) {
          if (Math.hypot(point.x - from.x, point.y - from.y) < LABEL_DRAG_TOL) return;
          travelled = true;
        }
        const nextT = nearestTOnCurve(grabGeo, point);
        const foot = grabGeo.at(nextT);
        // How far the pointer has moved OFF the line since the grab.
        const drift = Math.hypot(point.x - foot.x - offset.x, point.y - foot.y - offset.y);
        if (canBend && bendIndex < 0 && drift >= (reusePoint ? LABEL_MOVE_TOL : LABEL_BEND_TOL)) {
          bendIndex =
            reuseIndex >= 0
              ? reuseIndex
              : insertionIndex(grabGeo, basePoints, { x: point.x - offset.x, y: point.y - offset.y });
        }
        let points: Array<[number, number]> | undefined;
        if (bendIndex >= 0) {
          // An existing dot travels BY the drag; a new one lands where the
          // text is. Sending a dot from further down the line to the pointer
          // would teleport it, yanking a stretch of line nobody grabbed.
          const wx = Math.round(reusePoint ? reusePoint[0] + (point.x - from.x) : point.x - offset.x);
          const wy = Math.round(reusePoint ? reusePoint[1] + (point.y - from.y) : point.y - offset.y);
          const sx = snapAxis(wx, refsX);
          const sy = snapAxis(wy, refsY);
          setGuides(
            sx !== null || sy !== null
              ? { ...(sx !== null ? { x: sx } : {}), ...(sy !== null ? { y: sy } : {}) }
              : null,
          );
          points = [...basePoints];
          const at: [number, number] = [sx ?? wx, sy ?? wy];
          if (reuseIndex >= 0) points[bendIndex] = at;
          else points.splice(bendIndex, 0, at);
        }
        setEdges((edges) =>
          edges.map((edge) => {
            if (edge.id !== id) return edge;
            // Words that stood at an end of the line ride it from here on.
            const { labelAlign: _end, ...rest } = (edge.data ?? {}) as DiagramEdgeData;
            return { ...edge, data: { ...rest, labelT: nextT, ...(points ? { points } : {}) } };
          }),
        );
      };
      const finish = (cancelled: boolean) => {
        draggingRef.current = false;
        element.releasePointerCapture(event.pointerId);
        element.removeEventListener("pointermove", move as EventListener);
        element.removeEventListener("pointerup", up);
        element.removeEventListener("pointercancel", cancel);
        window.removeEventListener("keydown", onKey, true);
        setGuides(null);
        if (cancelled) {
          // Put the line back exactly as it was. Escape abandons a gesture
          // everywhere else; a route you can only undo AFTER releasing is a
          // gesture you cannot change your mind about.
          setEdges((edges) =>
            edges.map((edge) =>
              edge.id === id
                ? {
                    ...edge,
                    data: {
                      ...edge.data,
                      labelT: data?.labelT,
                      ...(data?.labelAlign ? { labelAlign: data.labelAlign } : {}),
                      ...(basePoints.length ? { points: basePoints } : {}),
                    },
                  }
                : edge,
            ),
          );
          return;
        }
        if (!travelled) return; // a click, not a drag — nothing to record
        // Without this the new labelT lives only in React Flow state — undo
        // and a controlled host would never see it until an unrelated edit
        // happened to commit.
        requestCommit();
      };
      const up = () => finish(false);
      const cancel = () => finish(true);
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        finish(true);
      };
      element.addEventListener("pointermove", move as EventListener);
      element.addEventListener("pointerup", up);
      element.addEventListener("pointercancel", cancel);
      window.addEventListener("keydown", onKey, true);
    },
    [readOnly, synthetic, s, t, data, screenToFlowPosition, setEdges, id, requestCommit],
  );

  /** Replace this edge's waypoints — always a NEW array; history clones shallowly. */
  const setPoints = useCallback(
    (points: Array<[number, number]> | undefined) => {
      setEdges((edges) =>
        edges.map((edge) => {
          if (edge.id !== id) return edge;
          const nextData = { ...edge.data, points } as DiagramEdgeData;
          if (!points?.length) delete nextData.points;
          return { ...edge, data: nextData };
        }),
      );
    },
    [setEdges, id],
  );

  const onWaypointPointerDown = useCallback(
    (index: number) => (event: React.PointerEvent<SVGCircleElement>) => {
      if (readOnly || synthetic || !s || !t) return;
      event.stopPropagation();
      const element = event.currentTarget;
      element.setPointerCapture(event.pointerId);
      // Alignment references, fixed at grab time: the two attachment points
      // and every OTHER waypoint. Level runs are what make a route look tidy.
      const grabGeo = edgeGeometryFor(data?.routingResolved, s, t, data?.labelT ?? 0.5, specOf(s, t));
      const o = grabGeo.at(0);
      const others = (data?.points ?? []).filter((_, i) => i !== index);
      const refsX = [Math.round(o.x), Math.round(grabGeo.tip.x), ...others.map((p) => p[0])];
      const refsY = [Math.round(o.y), Math.round(grabGeo.tip.y), ...others.map((p) => p[1])];
      let moved = false;
      const move = (e: PointerEvent) => {
        const point = screenToFlowPosition({ x: e.clientX, y: e.clientY });
        const sx = snapAxis(Math.round(point.x), refsX);
        const sy = snapAxis(Math.round(point.y), refsY);
        setGuides(sx !== null || sy !== null ? { ...(sx !== null ? { x: sx } : {}), ...(sy !== null ? { y: sy } : {}) } : null);
        moved = true;
        setEdges((edges) =>
          edges.map((edge) => {
            if (edge.id !== id) return edge;
            const pts = [...((edge.data as DiagramEdgeData | undefined)?.points ?? [])];
            pts[index] = [sx ?? Math.round(point.x), sy ?? Math.round(point.y)];
            return { ...edge, data: { ...edge.data, points: pts } };
          }),
        );
      };
      const up = () => {
        element.releasePointerCapture(event.pointerId);
        element.removeEventListener("pointermove", move as EventListener);
        element.removeEventListener("pointerup", up);
        setGuides(null);
        if (moved) requestCommit();
      };
      element.addEventListener("pointermove", move as EventListener);
      element.addEventListener("pointerup", up);
    },
    [readOnly, synthetic, s, t, data, screenToFlowPosition, setEdges, id, requestCommit],
  );

  const removeWaypoint = useCallback(
    (index: number) => {
      if (readOnly || synthetic) return;
      const pts = (data?.points ?? []).filter((_, i) => i !== index);
      setPoints(pts.length ? pts : undefined);
      requestCommit();
    },
    [readOnly, synthetic, data?.points, setPoints, requestCommit],
  );

  // A node can be momentarily unmeasured on first paint.
  if (!s || !t || !s.width || !t.width) return null;

  // The drop-target judgement is shared with the studio's onConnectEnd, so
  // dragging an endpoint and dragging a NEW connection agree about what a
  // given release means.
  const nodeAt = (point: { x: number; y: number }, exclude?: ReadonlySet<string>) =>
    topDropTarget({ getNodes, getInternalNode }, point, { ghosts: true, ...(exclude ? { exclude } : {}) });

  // Rubber band: a dragged endpoint follows the pointer as a free point — a
  // zero-size box, which every router attaches to at the point itself. The
  // stored anchor and field reference for that end describe the box it is
  // leaving, so they are excluded from the spec while it travels.
  const spec = specOf(s, t);
  if (dragEnd?.which === "start") delete spec.start;
  if (dragEnd?.which === "end") delete spec.end;
  const freeBox = { x: dragEnd?.x ?? 0, y: dragEnd?.y ?? 0, width: 0, height: 0 };
  const geo = edgeGeometryFor(
    data?.routingResolved,
    dragEnd?.which === "start" ? freeBox : s,
    dragEnd?.which === "end" ? freeBox : t,
    data?.labelT ?? 0.5,
    spec,
  );
  // Compare-mode recolour wins; otherwise the edge's own colour. Selection is
  // a CLASS, not an inline stroke — CSS can theme it (a presentation
  // attribute would beat a hex here but lose to the stylesheet rule).
  const diffStroke =
    data?.diffState === "added"
      ? "#34d399"
      : data?.diffState === "removed"
        ? "#fb7185"
        : data?.diffState === "changed"
          ? "#f59e0b"
          : undefined;
  // The document's style rules for this line — Compare's colours say more,
  // and win.
  const ruled = diffStroke ? edgeRuleStroke(undefined) : edgeRuleStroke(ruleEdgeStyles?.get(id));
  const color = diffStroke ?? ruled.color ?? data?.branch ?? (EDGE_COLOR_HEX[data?.color ?? "slate"] ?? EDGE_COLOR_HEX.slate);
  // A rule's colour goes inline: the palette classes outrank an attribute.
  const ownStroke = diffStroke ? undefined : (ruled.color ?? data?.branch);
  const ruleStroke: CSSProperties = ownStroke ? { stroke: ownStroke } : {};
  const ruleFill: CSSProperties = ruled.color ? { fill: ruled.color } : {};
  // Colour arrives twice: the hex as an SVG attribute (jsdom, no-CSS
  // fallback), and a class the stylesheet resolves through --as-edge-* /
  // --as-diff-* variables — which is what lets a light theme darken every
  // edge without this component knowing about themes.
  const colorClass = data?.diffState ? `as-edge--${data.diffState}` : `as-edge--c-${data?.color ?? "slate"}`;
  const ownDash = EDGE_DASH[data?.style ?? "solid"]?.join(" ") || undefined;
  const ruledDash = ruled.dash === "none" ? undefined : (ruled.dash ?? ownDash);
  // A line whose dashes flow needs dashes to flow.
  const fullDash = ruled.animated && !ruledDash ? EDGE_DASH.dashed.join(" ") : ruledDash;
  // What each end draws (`lineEndMarks`, shared with the exporters). `direction`
  // sets the default glyphs; an explicit head renders regardless of it — a
  // diamond-at-source aggregation keeps its plain forward arrow at the target.
  // A recognisable cardinality draws its crow's-foot symbol at the box and
  // the text further in — or one of the two, as the document's notation says:
  // UML keeps the numbers, crow's foot the symbol. A badge stands at the box
  // before any of them.
  const marks = lineEndMarks(data ?? {}, notation);
  // What its neighbour says for it, it says itself only while it is picked.
  const said: Partial<DiagramEdgeData> | undefined = data?.hush === "words" && !selected ? { seq: data.seq, threats: data.threats, threatsInside: data.threatsInside } : data;
  // When it lands, how one task waits on the other and what threatens it: one row, under its name.
  const threats = showThreats && said ? lineThreats(said) : undefined;
  const when = said && lineNote({ ...said, threats }, formatDiagramDate);
  const menace = threats?.length ? threatMark({ threats }) : undefined;
  const hasLabel = !!said?.label || !!said?.tech || !!said?.seq || !!when;
  // Lit paths this edge is on (the view pass sets it; see DiagramEdgeData).
  // The halo and the dash flow are extra strokes of the SAME `d`, drawn under
  // the line, so they follow every bend the line takes. The ink variable is
  // what the arrowhead's drop-shadow reads.
  const glows = data?.pathGlow ?? [];
  const glowStyle = glows.length
    ? ({ "--as-path-ink": glowInk(glows[0]) } as CSSProperties)
    : undefined;
  // A bright route's key badge: the referencing field that carries this hop,
  // above the label position, on its own background so it never sits on the glow.
  const routeKey = data?.routeKey;
  const routeKeyWidth = routeKey ? routeKey.length * 5.6 + 12 : 0;
  // Clear of the seq badge (a circle of r=8 at label.y - 9) when both show.
  // The words' places, shared with the exporters (see edgeLabelLayout). The
  // font is the stylesheet's: mono 11px, or sans 13px in marketing, which
  // also hides [tech].
  const marketing = mode === "marketing";
  const words = edgeLabelLayout(
    geo,
    data?.labelT ?? 0.5,
    {
      label: said?.label,
      tech: marketing ? undefined : said?.tech,
      date: when,
      seq: !!data?.seq,
    },
    marketing ? 13 : 11,
    marketing ? "sans" : "mono",
    data?.labelAlign ? { which: data.labelAlign, marks: marks[data.labelAlign] } : undefined,
  );
  // Where the field that names the line opens: over its words.
  const editAt =
    data?.labelAlign && !geo.loop
      ? { x: words.x, y: (words.baselines[0] ?? words.techY) - 4, shift: words.anchor === "end" ? "-100%" : "0%" }
      : { x: geo.label.x, y: geo.label.y - 5, shift: "-50%" };
  const routeKeyTop = (data?.seq ? -36 : -24) - words.rise;
  const origin = geo.at(0);
  // What is stroked stops where an end glyph takes over: run to the point of
  // an arrow it buries the point and shows past the head. The grab area keeps
  // the whole line, box to box.
  const insets = { start: endInset(geo, "start", marks.start), end: endInset(geo, "end", marks.end) };
  const { path: stroked, dash: dashes } = dashedStroke(geo, insets.start, insets.end, fullDash?.split(" ").map(Number) ?? []);
  const dash = dashes.join(" ") || undefined;
  // Picked, a line is lifted over the boxes; where it runs behind them on its
  // way out of a group it stays faint, or it would strike their names out.
  const { out } = geo;
  const inView = selected && out ? strokePath({ ...geo, path: out.path }, out.start ? 0 : insets.start, out.end ? 0 : insets.end) : undefined;
  // Cardinality sits a fixed distance in from each box — near the end it
  // describes, wherever the middle label happens to be.
  const startLabelAt = endTextPlace(geo, "start", marks.start);
  const endLabelAt = endTextPlace(geo, "end", marks.end);

  // Double-click means WORDS: name the connection right where it is —
  // bending is the drag gesture, as in every mainstream diagrammer.
  // (Double-click on a waypoint dot still removes that dot.)
  const onPathDoubleClick = (event: React.MouseEvent<SVGElement>) => {
    if (readOnly || synthetic) return;
    event.stopPropagation();
    event.preventDefault();
    setLabelEditOpen(true);
  };

  // Drag anywhere on the line to bend it there: past a small threshold the
  // grab point becomes a waypoint that follows the pointer until release. The
  // threshold is what keeps a plain click a click — selection still works —
  // and a motionless double-click still reaches the handler above.
  const onPathPointerDown = (event: React.PointerEvent<SVGPathElement>) => {
    if (readOnly || synthetic || event.button !== 0) return;
    // Same cap as the double-click: a bend past MAX_EDGE_POINTS would be
    // dropped by validation, so the gesture must not start — and it says so,
    // because a line that stops responding to a drag reads as broken.
    if ((data?.points?.length ?? 0) >= MAX_EDGE_POINTS) {
      showToast(`A line holds at most ${MAX_EDGE_POINTS} bends — remove one first`);
      return;
    }
    // The run out of a group is straight: the line bends past it, not on it.
    if (out && (out.start || out.end)) {
      const at = nearestT(geo, screenToFlowPosition({ x: event.clientX, y: event.clientY }));
      if (at < (out.start?.t ?? 0) || at > (out.end?.t ?? 1)) return;
    }
    event.stopPropagation();
    const element = event.currentTarget;
    element.setPointerCapture(event.pointerId);
    const from = { x: event.clientX, y: event.clientY };
    // Ordering is judged against the geometry at grab time — the curve
    // reshapes under the pointer once the new point starts moving.
    const grabGeo = geo;
    const basePoints = data?.points ?? [];
    // The new point snaps softly to the attachment points' and other
    // waypoints' reference lines — level runs read as deliberate.
    const refsX = [Math.round(origin.x), Math.round(grabGeo.tip.x), ...basePoints.map((p) => p[0])];
    const refsY = [Math.round(origin.y), Math.round(grabGeo.tip.y), ...basePoints.map((p) => p[1])];
    let bendIndex = -1;

    const move = (e: PointerEvent) => {
      if (bendIndex < 0 && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 4) return;
      const point = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      if (bendIndex < 0) bendIndex = insertionIndex(grabGeo, basePoints, point);
      const sx = snapAxis(Math.round(point.x), refsX);
      const sy = snapAxis(Math.round(point.y), refsY);
      setGuides(
        sx !== null || sy !== null
          ? { ...(sx !== null ? { x: sx } : {}), ...(sy !== null ? { y: sy } : {}) }
          : null,
      );
      const pts: Array<[number, number]> = [...basePoints];
      pts.splice(bendIndex, 0, [sx ?? Math.round(point.x), sy ?? Math.round(point.y)]);
      setEdges((edges) =>
        edges.map((edge) => (edge.id === id ? { ...edge, data: { ...edge.data, points: pts } } : edge)),
      );
    };
    // pointercancel ends the gesture like a release: the bend is already on
    // screen, so committing it beats leaving state undo can't see.
    const up = () => {
      element.releasePointerCapture(event.pointerId);
      element.removeEventListener("pointermove", move as EventListener);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
      setGuides(null);
      if (bendIndex >= 0) requestCommit();
    };
    element.addEventListener("pointermove", move as EventListener);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", up);
  };

  // Drag an endpoint of a selected edge to move where the line attaches.
  // Released over its own node (or empty canvas) it pins the anchor to the
  // nearest point on the box's perimeter; released over another node it
  // re-attaches the edge there, dropping the anchor and field reference —
  // both described the box it left.
  const onEndpointPointerDown =
    (which: "start" | "end") => (event: React.PointerEvent<SVGCircleElement>) => {
      if (readOnly || synthetic || event.button !== 0) return;
      event.stopPropagation();
      const element = event.currentTarget;
      element.setPointerCapture(event.pointerId);
      const ownId = which === "start" ? source : target;
      const ownNode = which === "start" ? sourceNode : targetNode;
      const ownBox = which === "start" ? s : t;
      // A point-backed end IS its node: released in space the gesture moves
      // the dot, not an anchor on it — the dot is 12px, an anchor fraction on
      // it says nothing.
      const ownIsPoint = registry.pointKinds.includes(
        (ownNode?.data as DiagramNodeData | undefined)?.kind ?? "",
      );
      // Everything this endpoint is already INSIDE. Pinning to a side means
      // pulling the endpoint just outside its own box, and just outside a
      // nested box is its parent's frame — so a parent under the pointer is
      // the gesture working, not a re-target.
      const ancestors = new Set<string>();
      for (let cursor = ownNode?.parentId; cursor; ) {
        ancestors.add(cursor);
        cursor = getNodes().find((n) => n.id === cursor)?.parentId;
      }

      let last: { x: number; y: number } | null = null;
      let drop: string | null = null;

      const move = (e: PointerEvent) => {
        const point = screenToFlowPosition({ x: e.clientX, y: e.clientY });
        last = point;
        const over = nodeAt(point, ancestors);
        // Dropping on the far node makes a SELF-LOOP — dragging an edge's end
        // onto its own source is how an ordinary arrow becomes a retry loop.
        // Only this end's own node stays a pin, never a re-attachment.
        drop = over && over !== ownId ? over : null;
        setDragEnd({ which, x: point.x, y: point.y, drop });
      };
      // Unlike the bend, nothing is written until release — so a cancelled
      // gesture aborts cleanly rather than half-applying.
      const cancel = () => {
        element.releasePointerCapture(event.pointerId);
        element.removeEventListener("pointermove", move as EventListener);
        element.removeEventListener("pointerup", up);
        element.removeEventListener("pointercancel", cancel);
        setDragEnd(null);
      };
      const up = () => {
        cancel();
        if (!last) return; // never moved — a plain click changes nothing
        const point = last;
        const dropId = drop;
        if (!dropId && ownIsPoint) {
          // Reposition the dot itself. Via the delta from its absolute centre,
          // so a point that somehow lives inside a parent moves correctly in
          // its parent-relative coordinates too.
          const abs = ownNode!.internals.positionAbsolute;
          const dx = point.x - (abs.x + ownBox.width / 2);
          const dy = point.y - (abs.y + ownBox.height / 2);
          setNodes((nodes) =>
            nodes.map((n) =>
              n.id === ownId
                ? {
                    ...n,
                    position: {
                      x: Math.round(n.position.x + dx),
                      y: Math.round(n.position.y + dy),
                    },
                  }
                : n,
            ),
          );
          requestCommit();
          return;
        }
        // Re-attaching a dangling end onto a real node strands its dot: with
        // no edge left pointing at it, the dot is invisible clutter — sweep
        // it. Judged against the OTHER edges; this one is leaving.
        const orphanedPoint =
          dropId &&
          ownIsPoint &&
          !getEdges().some((e) => e.id !== id && (e.source === ownId || e.target === ownId))
            ? ownId
            : null;
        const kindAt = (nodeId: string) => (getNodes().find((n) => n.id === nodeId)?.data as DiagramNodeData | undefined)?.kind ?? "";
        /** The line with what its new end makes it: an IDEF0 arrow's side is what it means. */
        const meant = (edge: Edge): Edge => {
          const data = { ...(edge.data as DiagramEdgeData) };
          for (const [key, value] of Object.entries(sidesMeant(data, { source: kindAt(edge.source), target: kindAt(edge.target) }, registry.relationKinds))) {
            if (value === undefined) delete data[key as keyof DiagramEdgeData];
            else Object.assign(data, { [key]: value });
          }
          return { ...edge, data };
        };
        setEdges((edges) =>
          edges.map((edge) => {
            if (edge.id !== id) return edge;
            const nextData = { ...edge.data } as DiagramEdgeData;
            if (dropId) {
              if (which === "start") {
                delete nextData.start;
                delete nextData.startField;
                return meant({ ...edge, source: dropId, data: nextData });
              }
              delete nextData.end;
              delete nextData.endField;
              return meant({ ...edge, target: dropId, data: nextData });
            }
            // One that runs straight out of its group still does, by the side it was moved to.
            nextData[which] = { ...anchorFromPoint(ownBox, point), ...(nextData[which]?.through ? { through: true } : {}) };
            // A field reference re-aims the pinned fraction back at its row
            // (fieldAnchors), which would visibly undo the drag — a hand-placed
            // pin replaces the semantic row attachment, exactly as a
            // re-attachment does. The inspector can re-link the row.
            delete nextData[which === "start" ? "startField" : "endField"];
            return meant({ ...edge, data: nextData });
          }),
        );
        if (orphanedPoint) setNodes((nodes) => nodes.filter((n) => n.id !== orphanedPoint));
        requestCommit();
      };
      element.addEventListener("pointermove", move as EventListener);
      element.addEventListener("pointerup", up);
      element.addEventListener("pointercancel", cancel);
    };

  return (
    <g style={ruled.opacity !== undefined ? { ...glowStyle, opacity: ruled.opacity } : glowStyle}>
      {/* Wide invisible path so the edge is easy to click — and to grab. */}
      <path
        className="as-edge__hit"
        d={selected && out ? out.path : geo.path}
        // One that isn't drawn takes no press meant for one that is.
        style={{ pointerEvents: data?.dormant ? "none" : "stroke" }}
        onDoubleClick={onPathDoubleClick}
        onPointerDown={onPathPointerDown}
      />
      {/* One halo + one dash flow per lit path. The step variables place this
          edge in the pulse that travels its path; `--reverse` runs the dashes
          against the arrow when the walk goes target → source. Colour arrives
          twice, as on the stroke: a hex attribute and a themable class. */}
      {glows.map((glow) => (
        <g
          key={glow.pathId}
          // Only the path that moves (see PathGlow.animate) pulses and flows;
          // the rest keep a still halo and a still dash pattern.
          className={`as-edge__pathglow${glow.animate ? " as-edge__pathglow--animate" : ""}`}
          style={{ "--as-path-step": glow.step, "--as-path-steps": glow.steps } as CSSProperties}
        >
          <path
            className={`as-edge__glow as-edge--c-${glow.bright ? "route" : glow.color}`}
            d={geo.path}
            fill="none"
            stroke={glow.bright ? ROUTE_HEX : EDGE_COLOR_HEX[glow.color]}
            style={{ pointerEvents: "none" }}
          />
          <path
            className={`as-edge__flow as-edge--c-${glow.bright ? "route" : glow.color}${glow.reversed ? " as-edge__flow--reverse" : ""}`}
            d={stroked}
            fill="none"
            stroke={glow.bright ? ROUTE_HEX : EDGE_COLOR_HEX[glow.color]}
            style={{ pointerEvents: "none" }}
          />
        </g>
      ))}
      {routeKey ? (
        <g className="as-edge__routekey" style={{ pointerEvents: "none" }}>
          <rect
            className="as-edge__routekeybg"
            x={geo.label.x - routeKeyWidth / 2}
            y={geo.label.y + routeKeyTop}
            width={routeKeyWidth}
            height={14}
            rx={4}
          />
          <text className="as-edge__routekeytext" x={geo.label.x} y={geo.label.y + routeKeyTop + 10} textAnchor="middle">
            {routeKey}
          </text>
        </g>
      ) : null}
      {inView !== undefined ? (
        <path className={`as-edge__stroke ${colorClass}`} d={stroked} fill="none" stroke={color} strokeWidth={ruled.width ?? 1.8} strokeOpacity={0.3} strokeDasharray={dash} style={{ pointerEvents: "none", ...ruleStroke }} />
      ) : null}
      <path
        className={[
          "as-edge__stroke",
          colorClass,
          selected && !diffStroke ? "as-edge__stroke--selected" : "",
          ruled.animated ? "as-edge__stroke--rule-flow" : "",
          ruled.width !== undefined ? "as-edge__stroke--rule-width" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        d={inView ?? stroked}
        fill="none"
        stroke={color}
        strokeWidth={(ruled.width ?? 1.8) + (selected ? 0.8 : 0)}
        strokeDasharray={dash}
        // Selected, the line wears the selection ink — a rule's colour would
        // hide it. A rule's width is a variable the stylesheet reads, so the
        // hover and selection thickening (and marketing's own width) still
        // know where to start from.
        style={{
          pointerEvents: "none",
          ...(selected ? {} : ruleStroke),
          ...(ruled.width !== undefined ? ({ "--as-rule-width": `${ruled.width}px` } as CSSProperties) : {}),
        }}
      />
      {/* An end that states its cardinality draws the symbol INSTEAD of an
          end glyph: a relationship reads by its crow's foot, and stacking both
          at one point says two different things about the same end. Otherwise
          `direction` decides which ends carry a glyph by default and
          startHead/endHead choose which one — filled glyphs theme like the
          classic arrow, hollow ones like the (also stroked) crow's feet. */}
      {(["end", "start"] as const).map((which) => {
        const { head, marker } = marks[which];
        if (!head && !marker) return null;
        const at = glyphPlace(geo, which, marks[which]);
        const glyph = marker ? { d: crowsFootPath(marker, at.point, at.angle), filled: false } : edgeHeadPath(head!, at.point, at.angle);
        return (
          <path
            key={which}
            className={`${glyph.filled ? "as-edge__arrow" : "as-edge__crow"} ${colorClass}`}
            d={glyph.d}
            fill={glyph.filled ? color : "none"}
            stroke={glyph.filled ? undefined : color}
            strokeWidth={glyph.filled ? undefined : 1.8}
            style={{ pointerEvents: "none", ...(glyph.filled ? ruleFill : ruleStroke) }}
          />
        );
      })}
      {/* The badges stand over the line, against the box, and stay upright. */}
      {(["start", "end"] as const).map((which) => {
        const { badge } = marks[which];
        return badge ? (
          <EndBadgeMark key={which} at={placeEndBadge(badge, geo, which)} color={color} colorClass={colorClass} ruled={ruled.color} />
        ) : null;
      })}
      {selected && !readOnly && !synthetic
        ? (data?.points ?? []).map(([px, py], index) => (
            <circle
              // Index-keyed on purpose: a coordinate key would remount the
              // element every drag frame and drop its pointer capture.
              key={index}
              className="as-edge__waypoint"
              cx={px}
              cy={py}
              r={4.5}
              fill="var(--as-bg, #0b1020)"
              stroke={color}
              strokeWidth={1.6}
              onPointerDown={onWaypointPointerDown(index)}
              onDoubleClick={(event) => {
                event.stopPropagation();
                removeWaypoint(index);
              }}
            >
              <title>Drag to bend · double-click to remove</title>
            </circle>
          ))
        : null}
      {selected && !readOnly && !synthetic
        ? (["start", "end"] as const).map((which) => {
            const p = which === "start" ? origin : geo.tip;
            const active = dragEnd?.which === which;
            return (
              <circle
                key={which}
                className={[
                  "as-edge__endpoint",
                  active && dragEnd?.drop ? "as-edge__endpoint--drop" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                cx={p.x}
                cy={p.y}
                r={5}
                stroke={color}
                strokeWidth={1.6}
                onPointerDown={onEndpointPointerDown(which)}
              >
                <title>Drag to move this end · drop on a node to re-attach</title>
              </circle>
            );
          })
        : null}
      {/* Alignment guides while a waypoint drags: dashed reference lines the
          dragged point is snapped to. */}
      {guides
        ? (() => {
            const xs = [origin.x, geo.tip.x, ...(data?.points ?? []).map((p) => p[0])];
            const ys = [origin.y, geo.tip.y, ...(data?.points ?? []).map((p) => p[1])];
            const pad = 30;
            return (
              <>
                {guides.x !== undefined ? (
                  <line
                    className="as-edge__guide"
                    x1={guides.x}
                    y1={Math.min(...ys) - pad}
                    x2={guides.x}
                    y2={Math.max(...ys) + pad}
                  />
                ) : null}
                {guides.y !== undefined ? (
                  <line
                    className="as-edge__guide"
                    x1={Math.min(...xs) - pad}
                    y1={guides.y}
                    x2={Math.max(...xs) + pad}
                    y2={guides.y}
                  />
                ) : null}
              </>
            );
          })()
        : null}
      {editingLabel ? (
        <EdgeLabelRenderer>
          {/* HTML, not SVG text: a real caret, selection, and IME. Positioned
              on the label point in FLOW coordinates — the renderer's layer
              carries the viewport transform. */}
          <input
            className="as-edge__labeledit nodrag nopan"
            style={{
              position: "absolute",
              transform: `translate(${editAt.shift}, -50%) translate(${editAt.x}px, ${editAt.y}px)`,
              pointerEvents: "all",
            }}
            value={data?.label ?? ""}
            autoFocus
            onFocus={(event) => event.target.select()}
            onChange={(event) => {
              const value = event.target.value;
              setEdges((edges) =>
                edges.map((edge) =>
                  edge.id === id ? { ...edge, data: { ...edge.data, label: value } } : edge,
                ),
              );
            }}
            onBlur={() => {
              setLabelEditOpen(false);
              // Live edits went through setEdges only — record them so the
              // label is undoable and reaches a controlled host.
              requestCommit();
            }}
            onKeyDown={(event) => {
              // The editor's global shortcuts must not fire from the caret;
              // Enter and Escape both finish (blur commits).
              event.stopPropagation();
              if (event.key === "Enter" || event.key === "Escape") {
                (event.target as HTMLInputElement).blur();
              }
            }}
            onPointerDown={(event) => event.stopPropagation()}
            aria-label="Edge label"
          />
        </EdgeLabelRenderer>
      ) : null}
      {startLabelAt || endLabelAt || hasLabel || editingLabel ? (
        // Every word an edge carries goes through the viewport portal, which
        // React Flow renders AFTER the node layer: a connection's name is the
        // one thing that must never be covered, and an edge whose line
        // correctly passes under a card would otherwise take its text under
        // with it. The portal carries the same pan/zoom transform, so these
        // stay plain flow coordinates — the 0×0 `overflow: visible` svg is
        // just the SVG context they need to live in.
        //
        // `editingLabel` holds this layer OPEN for the length of an edit, even
        // while the text it carries is momentarily nothing. Portal children
        // stack in the order they were inserted and each sibling portal is its
        // own React tree, so a layer that leaves the container comes back at
        // the END of it — unmounting for the edit silently re-stacked the
        // edited label over every other one, permanently. What the edit hides
        // is the static text, one gate further in.
        <ViewportPortal>
          {/* `as-future` and `as-edge--dormant` ride the layer itself: the
              timeline's dimming and the hover mode's hiding are classes on
              the edge WRAPPER, which this text no longer lives in. So does
              the line's id: a click here is a click on the line, and what
              reads the DOM (the ⇧+click run, line-sweep.ts) needs to know
              which. */}
          <svg
            className={`as-edge__labellayer${data?.future ? " as-future" : ""}${data?.dormant ? " as-edge--dormant" : ""}`}
            data-edge-id={id}
            style={LABEL_LAYER_STYLE}
          >
            {startLabelAt ? (
              <text
                className="as-edge__endlabel"
                x={startLabelAt.x}
                y={startLabelAt.baseline}
                textAnchor="middle"
                style={{ pointerEvents: "none" }}
              >
                {marks.start.text}
              </text>
            ) : null}
            {endLabelAt ? (
              <text
                className="as-edge__endlabel"
                x={endLabelAt.x}
                y={endLabelAt.baseline}
                textAnchor="middle"
                style={{ pointerEvents: "none" }}
              >
                {marks.end.text}
              </text>
            ) : null}
            {hasLabel && !editingLabel ? (
            <g
              className="as-edge__labelgroup"
              style={{ pointerEvents: readOnly ? "none" : "all" }}
              onPointerDown={onLabelPointerDown}
              onDoubleClick={onPathDoubleClick}
            >
              {data?.seq ? (
                <>
                  <circle
                    className={`as-edge__seq as-edge--c-${data?.color ?? "slate"}`}
                    cx={words.seq.cx}
                    cy={words.seq.cy}
                    r={8}
                    fill={EDGE_COLOR_HEX[data?.color ?? "slate"]}
                  />
                  <text
                    className="as-edge__seqnum"
                    x={words.seq.cx}
                    y={words.seq.cy + 3.4}
                    textAnchor="middle"
                  >
                    {data.seq}
                  </text>
                </>
              ) : null}
              {words.lines.length ? (
                <text
                  className={`as-edge__label${selected ? " as-edge__label--selected" : ""}`}
                  textAnchor={words.anchor}
                  {...(words.lines.length === 1 ? { x: words.x, y: words.baselines[0] } : {})}
                >
                  {words.lines.length === 1
                    ? words.lines[0]
                    : words.lines.map((line, i) => (
                        <tspan key={i} x={words.x} y={words.baselines[i]}>
                          {line}
                        </tspan>
                      ))}
                </text>
              ) : null}
              {said?.tech ? (
                <text
                  className="as-edge__tech"
                  x={words.subX}
                  y={words.techY}
                  textAnchor={words.anchor}
                >
                  [{said.tech}]
                </text>
              ) : null}
              {when ? (
                <text
                  className={`as-edge__date${menace ? " as-edge__date--threat" : ""}`}
                  style={menace ? ({ "--as-threat-ink": menace.color } as CSSProperties) : undefined}
                  x={words.subX}
                  // Marketing sets it larger, which is clear of the line it is under a little further down.
                  y={words.dateY + (marketing && !words.beside ? 3 : 0)}
                  textAnchor={words.anchor}
                >
                  {when}
                </text>
              ) : null}
            </g>
            ) : null}
          </svg>
        </ViewportPortal>
      ) : null}
    </g>
  );
});


/**
 * A badge at a line's end: its shape in the line's colour, filled with it or
 * with the page's own card colour, and its word. The legend's key draws its
 * samples with this too.
 */
export function EndBadgeMark({ at, color, colorClass, ruled }: { at: PlacedBadge; color: string; colorClass: string; ruled?: string }) {
  return (
    <g className="as-edge__badge" style={{ pointerEvents: "none" }}>
      <path
        // The classes the arrowheads wear, so themes, Compare and lit paths colour it as they do them.
        className={`${at.solid ? "as-edge__arrow" : "as-edge__crow"} as-edge__badgeshape ${colorClass}`}
        d={at.d}
        stroke={at.solid ? undefined : color}
        strokeWidth={at.solid ? undefined : 1.5}
        strokeLinejoin="round"
        fill={at.solid ? color : "var(--as-surface)"}
        style={ruled ? (at.solid ? { fill: ruled } : { stroke: ruled }) : undefined}
      />
      {at.text ? (
        <text
          className={`as-edge__badgetext${at.solid ? " as-edge__badgetext--solid" : ""}`}
          x={at.text.x}
          y={at.text.y}
          textAnchor="middle"
          // The stylesheet's size is the canvas's; a legend sample's is smaller.
          style={at.text.size === END_BADGE_FONT ? undefined : { fontSize: at.text.size }}
        >
          {at.text.value}
        </text>
      ) : null}
    </g>
  );
}

export const EDGE_TYPES = { labeled: LabeledEdge };
