/**
 * line-sweep.ts — ⇧+click takes in everything of one kind on the way.
 *
 * The spatial form of ⇧+click in a list, which takes in every row between the
 * last click and this one. A click on a line, a box, a frame, a note or a
 * region sets the ANCHOR: where it landed and what kind of thing it hit. A
 * ⇧+click on another element of that kind then adds every one of them that
 * the straight segment from the anchor to this click crosses, and becomes the
 * next anchor, so a run of them walks a selection across the canvas. A plain
 * click or a ⌘/Ctrl+click starts a new run, of whatever it lands on.
 *
 * A ⇧+click always takes in what it lands on and never lets anything go. On
 * an element of another kind — a frame after boxes — it adds that element
 * alone, and the next run starts from it. On bare canvas, with ⇧ or ⌘/Ctrl
 * held, nothing changes at all: not the selection, and not the run.
 *
 * A run goes on from the element last clicked only while that element is
 * still selected when the next press comes: a search jump, a host's selection
 * or an Escape in between ends it, and so does a drag.
 */
import { useCallback, useRef } from "react";
import type { Edge, Node } from "@xyflow/react";
import { DRAG_THRESHOLD, bandBox, type MarqueeFlow, type Pt, type Rect } from "./marquee";

/** Lines are one kind; nodes are a kind per React Flow type (box, frame, note, loose end, region). */
export const LINE_KIND = "line";
export const nodeKind = (node: Pick<Node, "type">): string => `node:${node.type ?? "default"}`;

export interface SweepAnchor {
  /** Where the click landed, in flow coordinates, so a pan between clicks changes nothing. */
  point: Pt;
  kind: string;
  /** The element the run goes on from; the run ends when it leaves the selection. */
  id: string;
}

/** A box the sweep can cross. `parentId` is what makes "innermost only" possible. */
export interface SweepBox extends Rect {
  id: string;
  parentId?: string;
}

/** A line as the points it passes through, in flow coordinates. */
export interface SweepLine {
  id: string;
  points: Pt[];
}

/** Whether the segment a→b touches the rectangle (its inside or its border). Liang–Barsky. */
export function segmentHitsRect(a: Pt, b: Pt, r: Rect): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const clips: Array<[number, number]> = [
    [-dx, a.x - r.x],
    [dx, r.x + r.width - a.x],
    [-dy, a.y - r.y],
    [dy, r.y + r.height - a.y],
  ];
  for (const [p, q] of clips) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return t0 <= t1;
}

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

function pointToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** The shortest distance between segments ab and cd: 0 when they cross. */
export function segmentDistance(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(pointToSegment(a, c, d), pointToSegment(b, c, d), pointToSegment(c, a, b), pointToSegment(d, a, b));
}

/**
 * The boxes the segment a→b crosses — the innermost only.
 *
 * Two clicks inside one frame are a segment wholly inside that frame, so a
 * sweep of frames would take the frame that holds the whole run along with
 * the run. A hit that contains another hit is dropped.
 */
export function boxesOnSegment(a: Pt, b: Pt, boxes: readonly SweepBox[]): string[] {
  const hits = boxes.filter((box) => segmentHitsRect(a, b, box));
  const hitIds = new Set(hits.map((box) => box.id));
  const parentOf = new Map(boxes.map((box) => [box.id, box.parentId]));
  const outer = new Set<string>();
  for (const box of hits) {
    const seen = new Set<string>();
    for (let up = box.parentId; up && !seen.has(up); up = parentOf.get(up)) {
      seen.add(up);
      if (hitIds.has(up)) outer.add(up);
    }
  }
  return hits.map((box) => box.id).filter((id) => !outer.has(id));
}

/**
 * The lines the segment a→b crosses.
 *
 * A true crossing, not "comes near": the segment's ends sit a few pixels off
 * the two lines that were clicked, and a reach wide enough to take those in
 * would also take every other line that ends at the same port. The clicked
 * line is added by the caller, which knows what was clicked.
 */
export function linesOnSegment(a: Pt, b: Pt, lines: readonly SweepLine[], reach = 0): string[] {
  const out: string[] = [];
  for (const line of lines) {
    const { points } = line;
    for (let i = 1; i < points.length; i++) {
      if (segmentDistance(a, b, points[i - 1]!, points[i]!) <= reach) {
        out.push(line.id);
        break;
      }
    }
  }
  return out;
}

/** How far apart the points read off a drawn line are, in flow units. */
const SAMPLE_STEP = 4;
const MAX_SAMPLES = 800;

/** Read a drawn path back as points — its own geometry, curves and routed bends included. */
export function samplePath(path: SVGGeometryElement): Pt[] {
  let length: number;
  try {
    length = path.getTotalLength();
  } catch {
    return [];
  }
  if (!Number.isFinite(length) || length <= 0) return [];
  const steps = Math.min(MAX_SAMPLES, Math.max(1, Math.ceil(length / SAMPLE_STEP)));
  const points: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const p = path.getPointAtLength((length * i) / steps);
    points.push({ x: p.x, y: p.y });
  }
  return points;
}

/**
 * The lines on screen, as the canvas drew them.
 *
 * Read off the DOM rather than recomputed: the router, waypoints and bundling
 * all decide where a line actually goes, and the drawn path is the one answer
 * they agree on. The edge layer carries the viewport transform, so the path's
 * own coordinates are flow coordinates. A line whose box misses the segment is
 * never sampled.
 */
export function drawnLines(surface: HTMLElement, ids: ReadonlySet<string>, a: Pt, b: Pt): SweepLine[] {
  const out: SweepLine[] = [];
  for (const el of surface.querySelectorAll<SVGGElement>(".react-flow__edge")) {
    const id = el.getAttribute("data-id");
    if (!id || !ids.has(id)) continue;
    const path = el.querySelector<SVGGeometryElement>(".as-edge__hit, .react-flow__edge-path");
    if (!path || typeof path.getTotalLength !== "function") continue;
    try {
      const box = path.getBBox();
      if (!segmentHitsRect(a, b, { x: box.x - 1, y: box.y - 1, width: box.width + 2, height: box.height + 2 })) continue;
    } catch {
      // Not laid out — sample it anyway; an empty path samples to nothing.
    }
    out.push({ id, points: samplePath(path) });
  }
  return out;
}

/** Set exactly these ids selected, returning the array itself when nothing changes. */
export function holdSelected<T extends { id: string; selected?: boolean }>(items: T[], ids: ReadonlySet<string>): T[] {
  return items.some((item) => !!item.selected !== ids.has(item.id))
    ? items.map((item) => (!!item.selected === ids.has(item.id) ? item : { ...item, selected: ids.has(item.id) }))
    : items;
}

/** Clicks that are not selecting anything: a control inside a box, the corner widgets. */
const NOT_A_PICK = [
  "button",
  "a[href]",
  "input",
  "textarea",
  "select",
  "[contenteditable='true']",
  ".react-flow__panel",
  ".react-flow__controls",
  ".react-flow__minimap",
  ".react-flow__resize-control",
].join(", ");

interface Press {
  client: Pt;
  /** The selection before this press — what a sweep adds to. */
  nodes: Set<string>;
  edges: Set<string>;
  /** React Flow's band ran, but the pointer stayed in click range: the release is the click. */
  drift?: boolean;
  /** Settled at the release; the click it ends in, if one comes, changes nothing more. */
  done?: boolean;
}

interface Hit {
  kind: string;
  id: string;
}

/**
 * React Flow's own band, as much of it as a ⇧+click needs to know about.
 *
 * Under the Cursor tool ⇧ is React Flow's band key, and its band starts on
 * the first pixel the pointer moves with the button down — from anywhere,
 * a box included. A hand on a trackpad moves a pixel or two while it clicks,
 * so a ⇧+click became a band the size of a full stop: the selection replaced
 * by whatever it touched, and the click swallowed.
 */
export interface FlowBand {
  /** Whether React Flow's band is running. */
  active: () => boolean;
  /** Put away the box React Flow draws round a band's catch — a click draws none. */
  dismiss: () => void;
}

type SweepFlow = Pick<MarqueeFlow, "getNodes" | "getEdges" | "getInternalNode" | "screenToFlowPosition">;

export function useLineSweep({
  enabled,
  surfaceRef,
  flow,
  setNodes,
  setEdges,
  onSelect,
  band,
  lines = drawnLines,
}: {
  enabled: boolean;
  /** The canvas: where the drawn lines are read from. */
  surfaceRef: { current: HTMLElement | null };
  flow: SweepFlow;
  setNodes: (updater: (nodes: Node[]) => Node[]) => void;
  setEdges: (updater: (edges: Edge[]) => Edge[]) => void;
  /** Told the selection a sweep made, in canvas order, the moment it is made. */
  onSelect?: (nodeIds: string[], edgeIds: string[]) => void;
  /** React Flow's band, so a ⇧+click it swallowed is still a click. */
  band?: FlowBand;
  /** Where the lines are — the drawn paths, unless a test says otherwise. */
  lines?: (surface: HTMLElement, ids: ReadonlySet<string>, a: Pt, b: Pt) => SweepLine[];
}): {
  /** Wire to the canvas's pointerdown, capture phase: the selection before React Flow touches it. */
  onPointerDownCapture: (event: React.PointerEvent<HTMLElement>) => void;
  /** Wire to the canvas's pointerup, capture phase: React Flow ends its band on the way back up. */
  onPointerUpCapture: (event: React.PointerEvent<HTMLElement>) => void;
  /**
   * Wire to the canvas's pointerup, BUBBLE phase: a ⇧+click React Flow's band
   * swallowed is settled here, once the band has finished with the selection;
   * and a drag of any kind ends the run, whether or not a click follows it.
   */
  onPointerUp: (event: React.PointerEvent<HTMLElement>) => void;
  /**
   * Wire to the canvas's click, BUBBLE phase. By then React Flow has made its
   * own add/remove toggle (and a pane click its reset), so the sweep's
   * selection is set after them and is the one that stands; and an element
   * that keeps its click to itself (a field row) stops it before it gets here.
   */
  onClick: (event: React.MouseEvent<HTMLElement>) => void;
} {
  const anchor = useRef<SweepAnchor | null>(null);
  const press = useRef<Press | null>(null);

  const travelled = (pressed: Press, x: number, y: number) => Math.hypot(x - pressed.client.x, y - pressed.client.y);

  const onPointerDownCapture = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (!enabled || event.button !== 0 || !event.isPrimary) return;
      const selected = <T extends { id: string; selected?: boolean }>(items: T[]) =>
        new Set(items.filter((item) => item.selected).map((item) => item.id));
      press.current = {
        client: { x: event.clientX, y: event.clientY },
        nodes: selected(flow.getNodes()),
        edges: selected(flow.getEdges()),
      };
    },
    [enabled, flow],
  );

  /** What a click on `target` picks — or null when it is no pick at all (a control in a box). */
  const pickOf = useCallback(
    (target: Element | null): { hit: Hit | null; bare: boolean } | null => {
      const pane = target?.closest(".react-flow__pane");
      if (!target || !pane || target.closest(NOT_A_PICK)) return null;
      const nodeEl = target.closest(".react-flow__node");
      // A line's words are drawn in a layer of their own, above the boxes and
      // outside the line's element (edges.tsx). React Flow takes a click on
      // them as one on the line — a portal bubbles through React's tree — and
      // so must this, or a ⇧+click there would toggle the line out.
      const edgeId = nodeEl
        ? null
        : (target.closest(".react-flow__edge")?.getAttribute("data-id") ??
          target.closest("[data-edge-id]")?.getAttribute("data-edge-id"));
      const node = nodeEl ? flow.getNodes().find((n) => n.id === nodeEl.getAttribute("data-id")) : undefined;
      const edge = edgeId ? flow.getEdges().find((e) => e.id === edgeId) : undefined;
      const hit =
        node && node.selectable !== false
          ? { kind: nodeKind(node), id: node.id }
          : edge && edge.selectable !== false
            ? { kind: LINE_KIND, id: edge.id }
            : null;
      return { hit, bare: target === pane };
    },
    [flow],
  );

  /** Exactly this selection, on the canvas and in the editor's own record of it. */
  const apply = useCallback(
    (nodeIds: ReadonlySet<string>, edgeIds: ReadonlySet<string>) => {
      setNodes((current) => holdSelected(current, nodeIds));
      setEdges((current) => holdSelected(current, edgeIds));
      onSelect?.(
        flow.getNodes().filter((n) => nodeIds.has(n.id)).map((n) => n.id),
        flow.getEdges().filter((e) => edgeIds.has(e.id)).map((e) => e.id),
      );
    },
    [flow, onSelect, setEdges, setNodes],
  );

  /**
   * A ⇧+click at `point`, on `hit`.
   *
   * It works from the selection as it stood at the press and sets exactly the
   * result, whatever React Flow made of the click in between — its add/remove
   * toggle, or a band the size of a full stop — so ⇧ only ever adds.
   */
  const extend = useCallback(
    (point: Pt, hit: Hit, pressed: Press) => {
      const nodeIds = new Set(pressed.nodes);
      const edgeIds = new Set(pressed.edges);
      const picked = hit.kind === LINE_KIND ? edgeIds : nodeIds;
      // A run goes on from the element last clicked while that is still
      // selected — asked of the selection at the press, since a band empties
      // it on its first pixel — and only into its own kind. Anything else is
      // added on its own, and the next run starts from it.
      const held = anchor.current;
      const from = held && held.kind === hit.kind && picked.has(held.id) ? held : null;
      anchor.current = { point, ...hit };

      if (from && from.kind === LINE_KIND) {
        const eligible = new Set(
          flow
            .getEdges()
            .filter((e) => e.selectable !== false && !e.hidden)
            .map((e) => e.id),
        );
        const surface = surfaceRef.current;
        if (surface) for (const id of linesOnSegment(from.point, point, lines(surface, eligible, from.point, point))) edgeIds.add(id);
      } else if (from) {
        const boxes = flow
          .getNodes()
          .filter((n) => n.selectable !== false && !n.hidden && nodeKind(n) === from.kind)
          .map((n) => ({ ...bandBox(n, flow), ...(n.parentId ? { parentId: n.parentId } : {}) }));
        for (const id of boxesOnSegment(from.point, point, boxes)) nodeIds.add(id);
      }
      // What was clicked, always: the click lands a few pixels off a thin
      // line, an unmeasured box has no area, and React Flow's toggle would
      // have taken it OUT had it been in already.
      picked.add(hit.id);
      apply(nodeIds, edgeIds);
    },
    [apply, flow, lines, surfaceRef],
  );

  const onClick = useCallback(
    (event: React.MouseEvent<HTMLElement>) => {
      const pressed = press.current;
      press.current = null;
      if (!enabled || event.button !== 0 || pressed?.done) return;
      const pick = pickOf(event.target as Element | null);
      if (!pick) return;
      // A drag ends in a click as well — a band, a moved box. The selection
      // it leaves has no point to sweep from.
      if (!pressed || travelled(pressed, event.clientX, event.clientY) > DRAG_THRESHOLD) {
        anchor.current = null;
        return;
      }

      const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const modified = event.shiftKey || event.metaKey || event.ctrlKey;
      if (!pick.hit) {
        // Bare canvas. With ⇧ or ⌘/Ctrl held it takes nothing in and lets
        // nothing go: React Flow's pane click has just emptied the selection,
        // so it goes back to what it was, and the run stays where it stood.
        // A plain click there is what empties it — nothing left to run from.
        if (pick.bare && modified) apply(pressed.nodes, pressed.edges);
        else if (pick.bare) anchor.current = null;
        return;
      }
      if (event.shiftKey && !event.metaKey && !event.ctrlKey) {
        extend(point, pick.hit, pressed);
        return;
      }
      // A plain click or a ⌘/Ctrl+click: a new run, of what it hit.
      anchor.current = { point, ...pick.hit };
    },
    [apply, enabled, extend, flow, pickOf],
  );

  const onPointerUpCapture = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const pressed = press.current;
      if (!enabled || !band || !pressed || event.button !== 0) return;
      if (!event.shiftKey || event.metaKey || event.ctrlKey) return;
      // Asked now: React Flow's own pointerup, further in, ends the band.
      if (band.active() && travelled(pressed, event.clientX, event.clientY) <= DRAG_THRESHOLD) pressed.drift = true;
    },
    [band, enabled],
  );

  const onPointerUp = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const pressed = press.current;
      if (!pressed || pressed.done) return;
      if (!pressed.drift) {
        // A band or a moved box. Neither the Select tool's band nor React
        // Flow's ends in a click this hook sees.
        if (travelled(pressed, event.clientX, event.clientY) > DRAG_THRESHOLD) anchor.current = null;
        return;
      }
      pressed.done = true;
      band?.dismiss();
      // Pointer capture sends the release to what was pressed — the target
      // the click would have had.
      const pick = pickOf(event.target as Element | null);
      if (!pick?.hit) {
        // Bare canvas, or a control in a box: neither takes anything in, so
        // the selection goes back to what it was — without the band's catch,
        // or the lines its end adds between the boxes — and the run is kept.
        apply(pressed.nodes, pressed.edges);
        return;
      }
      extend(flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }), pick.hit, pressed);
    },
    [apply, band, extend, flow, pickOf],
  );

  return { onPointerDownCapture, onPointerUpCapture, onPointerUp, onClick };
}
