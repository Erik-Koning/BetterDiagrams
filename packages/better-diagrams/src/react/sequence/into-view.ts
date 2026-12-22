/**
 * into-view.ts — pan the canvas to what the keyboard is now on.
 *
 * A new participant goes in past the last column and a new message after the
 * last row, and on a long flow both are off the canvas: the field open for
 * its name would take what is typed out of sight. The same goes for stepping
 * from message to message with the arrows.
 */
import type { ReactFlowInstance } from "@xyflow/react";

/** Room kept round it, in pixels; more under it, where the inspector floats. */
const ROOM = 24;
const ROOM_UNDER = 120;

/** How far to move `from..to` along one axis so it is within `lo..hi`: nothing when it is already. */
function shiftInto(from: number, to: number, lo: number, hi: number): number {
  if (to - from > hi - lo) return (lo + hi - from - to) / 2;
  if (from < lo) return lo - from;
  return to > hi ? hi - to : 0;
}

/** Pan, as little as will do, until `el` is on the canvas and clear of its edges. Does nothing when it is. */
export function bringIntoView(
  el: Element | null | undefined,
  flow: Pick<ReactFlowInstance, "getViewport" | "setViewport">,
): void {
  const canvas = el?.closest(".react-flow")?.getBoundingClientRect();
  const box = el?.getBoundingClientRect();
  // Nothing is laid out (a hidden tab, a test without a layout engine).
  if (!canvas?.width || !box?.width) return;
  const under = Math.min(ROOM_UNDER, canvas.height / 3);
  const dx = shiftInto(box.left, box.right, canvas.left + ROOM, canvas.right - ROOM);
  const dy = shiftInto(box.top, box.bottom, canvas.top + ROOM, canvas.bottom - under);
  if (!dx && !dy) return;
  const still =
    typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const { x, y, zoom } = flow.getViewport();
  void flow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: still ? 0 : 200 });
}
