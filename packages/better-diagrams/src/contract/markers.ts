/**
 * markers.ts — the small marks along the foot of a step, as BPMN draws them:
 * done again and again, several at once, in no set order, more inside.
 *
 * One list and one set of paths, so that validation makes the room, and the
 * canvas and every picture draw the same mark in the same place.
 */

/**
 *   loop             — done again until a condition holds: a circling arrow
 *   parallel         — several at once, one for each item: three upright bars
 *   sequential       — several, one after another: three level bars
 *   ad-hoc           — its steps are done in any order, or not at all: a wave
 *   compensation     — undoes what another step did: two triangles pointing back
 *   inside           — a process of its own, closed: a plus in a square
 *   non-interrupting — of an event: what it is attached to carries on. No mark,
 *                      its rings are dashed
 */
export const NODE_MARKERS = ["loop", "parallel", "sequential", "ad-hoc", "compensation", "inside", "non-interrupting"] as const;
export type NodeMarker = (typeof NODE_MARKERS)[number];

/** Kinds that are drawn with a mark whether or not the document names it. */
export const KIND_MARKERS: Readonly<Record<string, readonly NodeMarker[]>> = { "bpmn-subprocess": ["inside"] };

/** A mark's size, the gap between two, and the room a row of them takes at the foot of a box. */
export const MARKER_SIZE = 12;
const MARKER_GAP = 6;
export const MARKER_ROOM = 16;

/** The marks drawn along a box's foot, in the order BPMN sets them. */
export function markersShown(node: { kind?: string; markers?: readonly NodeMarker[] }): NodeMarker[] {
  const own = new Set<NodeMarker>([...(node.markers ?? []), ...((node.kind && KIND_MARKERS[node.kind]) || [])]);
  own.delete("non-interrupting");
  return NODE_MARKERS.filter((m) => own.has(m));
}

/** Whether an event leaves what it is attached to running: its rings are dashed. */
export const isNonInterrupting = (node: { markers?: readonly NodeMarker[] }): boolean => !!node.markers?.includes("non-interrupting");

/** What an old or hand-written list of marks comes to: the known ones, once each, in order. */
export function validateMarkers(raw: unknown): NodeMarker[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = NODE_MARKERS.filter((m) => raw.includes(m));
  return out.length ? out : undefined;
}

export interface MarkerPath {
  marker: NodeMarker;
  d: string;
  /** Filled in the shape's ink, or stroked with it. */
  fill: boolean;
}

/** The paths of a box's marks: a row centred along its foot. */
export function markerPaths(node: { kind?: string; markers?: readonly NodeMarker[] }, box: { x: number; y: number; w: number; h: number }): MarkerPath[] {
  const shown = markersShown(node);
  const width = shown.length * MARKER_SIZE + (shown.length - 1) * MARKER_GAP;
  const y = box.y + box.h - MARKER_SIZE - 4;
  return shown.map((marker, i) => ({ marker, ...markerPath(marker, box.x + (box.w - width) / 2 + i * (MARKER_SIZE + MARKER_GAP), y) }));
}

const near = (n: number) => Math.round(n * 100) / 100;

/** One mark in a 12px square with its corner at `x`, `y`. */
export function markerPath(marker: NodeMarker, x: number, y: number): { d: string; fill: boolean } {
  const at = (dx: number, dy: number) => `${near(x + dx)} ${near(y + dy)}`;
  switch (marker) {
    case "loop":
      return { d: `M ${at(4.2, 10.4)} A 4.8 4.8 0 1 1 ${at(8.2, 10.3)} M ${at(1.4, 10.6)} L ${at(4.4, 10.6)} L ${at(4.4, 7.6)}`, fill: false };
    case "parallel":
      return { d: `M ${at(3, 1.5)} L ${at(3, 10.5)} M ${at(6, 1.5)} L ${at(6, 10.5)} M ${at(9, 1.5)} L ${at(9, 10.5)}`, fill: false };
    case "sequential":
      return { d: `M ${at(1.5, 3)} L ${at(10.5, 3)} M ${at(1.5, 6)} L ${at(10.5, 6)} M ${at(1.5, 9)} L ${at(10.5, 9)}`, fill: false };
    case "ad-hoc":
      return { d: `M ${at(1, 7.4)} C ${at(2.6, 3.4)}, ${at(4.6, 4)}, ${at(6, 6)} C ${at(7.4, 8)}, ${at(9.4, 8.6)}, ${at(11, 4.6)}`, fill: false };
    case "compensation":
      return { d: `M ${at(6, 2)} L ${at(1, 6)} L ${at(6, 10)} Z M ${at(11, 2)} L ${at(6, 6)} L ${at(11, 10)} Z`, fill: true };
    default:
      return { d: `M ${at(1, 1)} L ${at(11, 1)} L ${at(11, 11)} L ${at(1, 11)} Z M ${at(6, 3.4)} L ${at(6, 8.6)} M ${at(3.4, 6)} L ${at(8.6, 6)}`, fill: false };
  }
}
